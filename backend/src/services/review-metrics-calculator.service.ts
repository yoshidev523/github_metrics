/**
 * レビューメトリクス計算サービス
 *
 * コードレビューに関するメトリクスを計算する。
 * - レビュー応答時間: PR作成→最初のレビュー提出
 * - レビュー品質: APPROVED/CHANGES_REQUESTED/COMMENTED の比率
 * - レビュー参加率: レビューされたPRの割合、平均レビュアー数
 * - コラボレーション: トップレビュアー、コメント数/PR
 */

import { logger } from '../utils/logger.js';
import { pool } from '../config/database.js';
import type { RowDataPacket } from 'mysql2';
import { findTopReviewers } from '../models/pull-request-review.model.js';
import { findTopCommenters } from '../models/pull-request-comment.model.js';

/**
 * レビュー応答時間メトリクス
 */
export interface ReviewResponseTimeMetrics {
  repository_id: number;
  period_start: Date;
  period_end: Date;
  pr_count: number;
  avg_response_time_hours: number | null;
  min_response_time_hours: number | null;
  max_response_time_hours: number | null;
  median_response_time_hours: number | null;
}

/**
 * レビュー品質メトリクス
 */
export interface ReviewQualityMetrics {
  repository_id: number;
  period_start: Date;
  period_end: Date;
  total_reviews: number;
  approved_count: number;
  changes_requested_count: number;
  commented_count: number;
  dismissed_count: number;
  approval_ratio: number; // APPROVED / total
  changes_ratio: number; // CHANGES_REQUESTED / total
}

/**
 * レビュー参加率メトリクス
 */
export interface ReviewParticipationMetrics {
  repository_id: number;
  period_start: Date;
  period_end: Date;
  total_prs: number;
  prs_with_reviews: number;
  review_participation_ratio: number;
  unique_reviewers: number;
  avg_reviewers_per_pr: number;
  total_comments: number;
  avg_comments_per_pr: number;
}

/**
 * コラボレーションメトリクス
 */
export interface CollaborationMetrics {
  repository_id: number;
  period_start: Date;
  period_end: Date;
  top_reviewers: Array<{ login: string; review_count: number }>;
  top_commenters: Array<{ login: string; comment_count: number }>;
  review_distribution: {
    APPROVED: number;
    CHANGES_REQUESTED: number;
    COMMENTED: number;
    DISMISSED: number;
  };
}

/**
 * レビュー応答時間を計算
 *
 * PR作成時刻から最初のレビュー提出時刻までの時間を計算する。
 *
 * @param repositoryId - リポジトリID
 * @param startDate - 開始日時
 * @param endDate - 終了日時
 * @returns レビュー応答時間メトリクス
 */
export async function calculateReviewResponseTime(
  repositoryId: number,
  startDate: Date,
  endDate: Date
): Promise<ReviewResponseTimeMetrics> {
  logger.debug(
    { repository_id: repositoryId, start_date: startDate, end_date: endDate },
    'Calculating review response time'
  );

  // PR作成時刻と最初のレビュー時刻を取得
  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT
      pr.id,
      pr.created_at,
      MIN(prr.submitted_at) as first_review_at,
      TIMESTAMPDIFF(MINUTE, pr.created_at, MIN(prr.submitted_at)) as response_time_minutes
    FROM pull_requests pr
    LEFT JOIN pull_request_reviews prr ON pr.id = prr.pull_request_id
    WHERE pr.repository_id = ?
      AND pr.created_at BETWEEN ? AND ?
    GROUP BY pr.id, pr.created_at
    HAVING first_review_at IS NOT NULL
    `,
    [repositoryId, startDate, endDate]
  );

  if (rows.length === 0) {
    logger.info(
      { repository_id: repositoryId },
      'No PRs with reviews found in period'
    );

    return {
      repository_id: repositoryId,
      period_start: startDate,
      period_end: endDate,
      pr_count: 0,
      avg_response_time_hours: null,
      min_response_time_hours: null,
      max_response_time_hours: null,
      median_response_time_hours: null,
    };
  }

  // 統計を計算
  const responseTimes = rows.map(
    (row) => (row as { response_time_minutes: number }).response_time_minutes
  );
  const avgMinutes =
    responseTimes.reduce((sum, val) => sum + val, 0) / responseTimes.length;
  const minMinutes = Math.min(...responseTimes);
  const maxMinutes = Math.max(...responseTimes);

  // 中央値を計算
  const sortedTimes = [...responseTimes].sort((a, b) => a - b);
  const medianMinutes =
    sortedTimes.length % 2 === 0
      ? ((sortedTimes[sortedTimes.length / 2 - 1] ?? 0) +
          (sortedTimes[sortedTimes.length / 2] ?? 0)) /
        2
      : (sortedTimes[Math.floor(sortedTimes.length / 2)] ?? 0);

  logger.info(
    {
      repository_id: repositoryId,
      pr_count: rows.length,
      avg_hours: (avgMinutes / 60).toFixed(2),
    },
    'Review response time calculated'
  );

  return {
    repository_id: repositoryId,
    period_start: startDate,
    period_end: endDate,
    pr_count: rows.length,
    avg_response_time_hours: avgMinutes / 60,
    min_response_time_hours: minMinutes / 60,
    max_response_time_hours: maxMinutes / 60,
    median_response_time_hours: medianMinutes / 60,
  };
}

/**
 * レビュー品質を計算
 *
 * レビュー状態の分布を計算する。
 *
 * @param repositoryId - リポジトリID
 * @param startDate - 開始日時
 * @param endDate - 終了日時
 * @returns レビュー品質メトリクス
 */
export async function calculateReviewQuality(
  repositoryId: number,
  startDate: Date,
  endDate: Date
): Promise<ReviewQualityMetrics> {
  logger.debug(
    { repository_id: repositoryId, start_date: startDate, end_date: endDate },
    'Calculating review quality'
  );

  // レビュー状態ごとの件数を取得
  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT
      prr.state,
      COUNT(*) as count
    FROM pull_request_reviews prr
    JOIN pull_requests pr ON prr.pull_request_id = pr.id
    WHERE pr.repository_id = ?
      AND prr.submitted_at BETWEEN ? AND ?
    GROUP BY prr.state
    `,
    [repositoryId, startDate, endDate]
  );

  const counts = {
    APPROVED: 0,
    CHANGES_REQUESTED: 0,
    COMMENTED: 0,
    DISMISSED: 0,
  };

  for (const row of rows) {
    const state = (row as { state: string; count: number }).state;
    const count = (row as { state: string; count: number }).count;
    if (state in counts) {
      counts[state as keyof typeof counts] = count;
    }
  }

  const totalReviews =
    counts.APPROVED +
    counts.CHANGES_REQUESTED +
    counts.COMMENTED +
    counts.DISMISSED;

  const approvalRatio =
    totalReviews > 0 ? counts.APPROVED / totalReviews : 0;
  const changesRatio =
    totalReviews > 0 ? counts.CHANGES_REQUESTED / totalReviews : 0;

  logger.info(
    {
      repository_id: repositoryId,
      total_reviews: totalReviews,
      approval_ratio: approvalRatio.toFixed(2),
    },
    'Review quality calculated'
  );

  return {
    repository_id: repositoryId,
    period_start: startDate,
    period_end: endDate,
    total_reviews: totalReviews,
    approved_count: counts.APPROVED,
    changes_requested_count: counts.CHANGES_REQUESTED,
    commented_count: counts.COMMENTED,
    dismissed_count: counts.DISMISSED,
    approval_ratio: approvalRatio,
    changes_ratio: changesRatio,
  };
}

/**
 * レビュー参加率を計算
 *
 * レビューされたPRの割合と平均レビュアー数を計算する。
 *
 * @param repositoryId - リポジトリID
 * @param startDate - 開始日時
 * @param endDate - 終了日時
 * @returns レビュー参加率メトリクス
 */
export async function calculateReviewParticipation(
  repositoryId: number,
  startDate: Date,
  endDate: Date
): Promise<ReviewParticipationMetrics> {
  logger.debug(
    { repository_id: repositoryId, start_date: startDate, end_date: endDate },
    'Calculating review participation'
  );

  // 期間内の全PR数
  const [totalPRsRows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT COUNT(*) as total_prs
    FROM pull_requests
    WHERE repository_id = ?
      AND created_at BETWEEN ? AND ?
    `,
    [repositoryId, startDate, endDate]
  );

  const totalPRs = (totalPRsRows[0] as { total_prs: number }).total_prs;

  if (totalPRs === 0) {
    logger.info(
      { repository_id: repositoryId },
      'No PRs found in period'
    );

    return {
      repository_id: repositoryId,
      period_start: startDate,
      period_end: endDate,
      total_prs: 0,
      prs_with_reviews: 0,
      review_participation_ratio: 0,
      unique_reviewers: 0,
      avg_reviewers_per_pr: 0,
      total_comments: 0,
      avg_comments_per_pr: 0,
    };
  }

  // レビューがあるPR数
  const [prsWithReviewsRows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT COUNT(DISTINCT pr.id) as prs_with_reviews
    FROM pull_requests pr
    JOIN pull_request_reviews prr ON pr.id = prr.pull_request_id
    WHERE pr.repository_id = ?
      AND pr.created_at BETWEEN ? AND ?
    `,
    [repositoryId, startDate, endDate]
  );

  const prsWithReviews = (
    prsWithReviewsRows[0] as { prs_with_reviews: number }
  ).prs_with_reviews;

  // ユニークなレビュアー数
  const [uniqueReviewersRows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT COUNT(DISTINCT prr.reviewer_login) as unique_reviewers
    FROM pull_request_reviews prr
    JOIN pull_requests pr ON prr.pull_request_id = pr.id
    WHERE pr.repository_id = ?
      AND pr.created_at BETWEEN ? AND ?
    `,
    [repositoryId, startDate, endDate]
  );

  const uniqueReviewers = (
    uniqueReviewersRows[0] as { unique_reviewers: number }
  ).unique_reviewers;

  // PR あたりの平均レビュアー数
  const [avgReviewersRows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT AVG(reviewer_count) as avg_reviewers
    FROM (
      SELECT pr.id, COUNT(DISTINCT prr.reviewer_login) as reviewer_count
      FROM pull_requests pr
      LEFT JOIN pull_request_reviews prr ON pr.id = prr.pull_request_id
      WHERE pr.repository_id = ?
        AND pr.created_at BETWEEN ? AND ?
      GROUP BY pr.id
    ) as pr_reviewers
    `,
    [repositoryId, startDate, endDate]
  );

  const avgReviewers =
    (avgReviewersRows[0] as { avg_reviewers: number | null }).avg_reviewers ?? 0;

  // コメント数統計
  const [commentsRows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT COUNT(*) as total_comments
    FROM pull_request_comments prc
    JOIN pull_requests pr ON prc.pull_request_id = pr.id
    WHERE pr.repository_id = ?
      AND pr.created_at BETWEEN ? AND ?
    `,
    [repositoryId, startDate, endDate]
  );

  const totalComments = (commentsRows[0] as { total_comments: number })
    .total_comments;

  const participationRatio = totalPRs > 0 ? prsWithReviews / totalPRs : 0;
  const avgComments = totalPRs > 0 ? totalComments / totalPRs : 0;

  logger.info(
    {
      repository_id: repositoryId,
      total_prs: totalPRs,
      participation_ratio: participationRatio.toFixed(2),
      unique_reviewers: uniqueReviewers,
    },
    'Review participation calculated'
  );

  return {
    repository_id: repositoryId,
    period_start: startDate,
    period_end: endDate,
    total_prs: totalPRs,
    prs_with_reviews: prsWithReviews,
    review_participation_ratio: participationRatio,
    unique_reviewers: uniqueReviewers,
    avg_reviewers_per_pr: avgReviewers,
    total_comments: totalComments,
    avg_comments_per_pr: avgComments,
  };
}

/**
 * コラボレーションメトリクスを計算
 *
 * トップレビュアー、トップコメント投稿者、レビュー状態の分布を取得する。
 *
 * @param repositoryId - リポジトリID
 * @param startDate - 開始日時
 * @param endDate - 終了日時
 * @param topN - 上位何件取得するか（デフォルト: 10）
 * @returns コラボレーションメトリクス
 */
export async function calculateCollaborationMetrics(
  repositoryId: number,
  startDate: Date,
  endDate: Date,
  topN: number = 10
): Promise<CollaborationMetrics> {
  logger.debug(
    { repository_id: repositoryId, start_date: startDate, end_date: endDate },
    'Calculating collaboration metrics'
  );

  // トップレビュアーを取得
  const topReviewers = await findTopReviewers(
    repositoryId,
    startDate,
    endDate,
    topN
  );

  // トップコメント投稿者を取得
  const topCommenters = await findTopCommenters(
    repositoryId,
    startDate,
    endDate,
    topN
  );

  // レビュー状態の分布
  const [distributionRows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT
      prr.state,
      COUNT(*) as count
    FROM pull_request_reviews prr
    JOIN pull_requests pr ON prr.pull_request_id = pr.id
    WHERE pr.repository_id = ?
      AND prr.submitted_at BETWEEN ? AND ?
    GROUP BY prr.state
    `,
    [repositoryId, startDate, endDate]
  );

  const distribution = {
    APPROVED: 0,
    CHANGES_REQUESTED: 0,
    COMMENTED: 0,
    DISMISSED: 0,
  };

  for (const row of distributionRows) {
    const state = (row as { state: string; count: number }).state;
    const count = (row as { state: string; count: number }).count;
    if (state in distribution) {
      distribution[state as keyof typeof distribution] = count;
    }
  }

  logger.info(
    {
      repository_id: repositoryId,
      top_reviewers: topReviewers.length,
      top_commenters: topCommenters.length,
    },
    'Collaboration metrics calculated'
  );

  return {
    repository_id: repositoryId,
    period_start: startDate,
    period_end: endDate,
    top_reviewers: topReviewers,
    top_commenters: topCommenters,
    review_distribution: distribution,
  };
}

/**
 * すべてのレビューメトリクスを一括で計算
 *
 * @param repositoryId - リポジトリID
 * @param startDate - 開始日時
 * @param endDate - 終了日時
 * @returns すべてのレビューメトリクス
 */
export async function calculateAllReviewMetrics(
  repositoryId: number,
  startDate: Date,
  endDate: Date
): Promise<{
  response_time: ReviewResponseTimeMetrics;
  quality: ReviewQualityMetrics;
  participation: ReviewParticipationMetrics;
  collaboration: CollaborationMetrics;
}> {
  logger.info(
    { repository_id: repositoryId, start_date: startDate, end_date: endDate },
    'Calculating all review metrics'
  );

  const [responseTime, quality, participation, collaboration] =
    await Promise.all([
      calculateReviewResponseTime(repositoryId, startDate, endDate),
      calculateReviewQuality(repositoryId, startDate, endDate),
      calculateReviewParticipation(repositoryId, startDate, endDate),
      calculateCollaborationMetrics(repositoryId, startDate, endDate),
    ]);

  return {
    response_time: responseTime,
    quality,
    participation,
    collaboration,
  };
}
