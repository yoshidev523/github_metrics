/**
 * Pull Request Reviewモデル
 *
 * PRレビュー情報をデータベースに保存・取得する。
 * コードレビューメトリクス計算の基礎データとなる。
 */

import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../config/database.js';
import type { PullRequestReview, PullRequestReviewInput } from './types.js';

/**
 * Pull Request Reviewを作成または更新する（UPSERT）
 *
 * github_idをキーとして重複チェックし、存在する場合は更新、存在しない場合は新規作成する。
 * Webhookの重複受信に対する冪等性を保証する。
 *
 * @param data - Pull Request Review作成データ
 * @returns 保存されたReviewのID
 * @throws {Error} データベースエラー時
 */
export async function upsertReview(
  data: PullRequestReviewInput
): Promise<number> {
  const [result] = await pool.execute<ResultSetHeader>(
    `
    INSERT INTO pull_request_reviews (
      pull_request_id, github_id, reviewer_login, state, submitted_at
    )
    VALUES (?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      pull_request_id = VALUES(pull_request_id),
      reviewer_login = VALUES(reviewer_login),
      state = VALUES(state),
      submitted_at = VALUES(submitted_at)
    `,
    [
      data.pull_request_id,
      data.github_id,
      data.reviewer_login,
      data.state,
      data.submitted_at,
    ]
  );

  if (result.insertId > 0) {
    return result.insertId;
  }

  // 更新の場合は既存IDを取得
  const existing = await findReviewByGithubId(data.github_id);
  if (!existing) {
    throw new Error(
      `Failed to upsert review: github_id=${data.github_id}`
    );
  }

  return existing.id;
}

/**
 * github_idからReviewを取得
 *
 * @param githubId - GitHub API上のreview ID
 * @returns Review情報（存在しない場合はnull）
 */
export async function findReviewByGithubId(
  githubId: number
): Promise<PullRequestReview | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM pull_request_reviews WHERE github_id = ?',
    [githubId]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as PullRequestReview;
}

/**
 * 内部IDからReviewを取得
 *
 * @param id - 内部ID
 * @returns Review情報（存在しない場合はnull）
 */
export async function findReviewById(
  id: number
): Promise<PullRequestReview | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM pull_request_reviews WHERE id = ?',
    [id]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as PullRequestReview;
}

/**
 * Pull Request IDに紐づくすべてのReviewを取得
 *
 * @param pullRequestId - Pull Request ID
 * @returns Review一覧
 */
export async function findReviewsByPullRequestId(
  pullRequestId: number
): Promise<PullRequestReview[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM pull_request_reviews WHERE pull_request_id = ? ORDER BY submitted_at ASC',
    [pullRequestId]
  );

  return rows as PullRequestReview[];
}

/**
 * リポジトリIDと期間でReviewを取得
 *
 * メトリクス計算で使用する。
 *
 * @param repositoryId - Repository ID
 * @param startDate - 開始日時
 * @param endDate - 終了日時
 * @returns Review一覧
 */
export async function findReviewsByRepositoryAndPeriod(
  repositoryId: number,
  startDate: Date,
  endDate: Date
): Promise<PullRequestReview[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT prr.*
    FROM pull_request_reviews prr
    JOIN pull_requests pr ON prr.pull_request_id = pr.id
    WHERE pr.repository_id = ?
      AND prr.submitted_at BETWEEN ? AND ?
    ORDER BY prr.submitted_at DESC
    `,
    [repositoryId, startDate, endDate]
  );

  return rows as PullRequestReview[];
}

/**
 * Pull Request IDの最初のReview時刻を取得
 *
 * レビュー応答時間計算で使用する。
 *
 * @param pullRequestId - Pull Request ID
 * @returns 最初のReview時刻（レビューがない場合はnull）
 */
export async function findFirstReviewTimeByPullRequest(
  pullRequestId: number
): Promise<Date | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT MIN(submitted_at) as first_review_time
    FROM pull_request_reviews
    WHERE pull_request_id = ?
    `,
    [pullRequestId]
  );

  if (rows.length === 0) {
    return null;
  }

  const firstRow = rows[0] as { first_review_time: Date | null };
  if (!firstRow || !firstRow.first_review_time) {
    return null;
  }

  return firstRow.first_review_time;
}

/**
 * レビュアーごとのレビュー数を取得
 *
 * コラボレーションメトリクス計算で使用する。
 *
 * @param repositoryId - Repository ID
 * @param startDate - 開始日時
 * @param endDate - 終了日時
 * @param limit - 上位何件取得するか（デフォルト: 10）
 * @returns レビュアーごとのレビュー数一覧
 */
export async function findTopReviewers(
  repositoryId: number,
  startDate: Date,
  endDate: Date,
  limit: number = 10
): Promise<Array<{ login: string; review_count: number }>> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT prr.reviewer_login as login, COUNT(*) as review_count
    FROM pull_request_reviews prr
    JOIN pull_requests pr ON prr.pull_request_id = pr.id
    WHERE pr.repository_id = ?
      AND prr.submitted_at BETWEEN ? AND ?
    GROUP BY prr.reviewer_login
    ORDER BY review_count DESC
    LIMIT ?
    `,
    [repositoryId, startDate, endDate, limit]
  );

  return rows as Array<{ login: string; review_count: number }>;
}
