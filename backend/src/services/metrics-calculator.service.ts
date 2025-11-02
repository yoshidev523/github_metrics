/**
 * メトリクス計算サービス
 *
 * DORA metricsを計算する。
 * - Deployment Frequency: リリース頻度
 * - Lead Time for Changes: 変更のリードタイム
 */

import { logger } from '../utils/logger.js';
import { pool } from '../config/database.js';
import type { RowDataPacket } from 'mysql2';
import {
  findReleasesByPeriod,
} from '../models/release.model.js';

/**
 * Deployment Frequencyメトリクス
 */
export interface DeploymentFrequencyMetrics {
  repository_id: number;
  period_start: Date;
  period_end: Date;
  release_count: number;
  days_in_period: number;
  releases_per_day: number;
  releases_per_week: number;
  releases_per_month: number;
}

/**
 * Lead Time for Changesメトリクス
 */
export interface LeadTimeMetrics {
  repository_id: number;
  period_start: Date;
  period_end: Date;
  pr_count: number;
  avg_lead_time_minutes: number | null;
  min_lead_time_minutes: number | null;
  max_lead_time_minutes: number | null;
  median_lead_time_minutes: number | null;
  avg_lead_time_hours: number | null;
  avg_lead_time_days: number | null;
}

/**
 * Deployment Frequencyを計算
 *
 * 指定期間内のリリース数を取得し、1日あたり・1週間あたり・1ヶ月あたりの頻度を計算する。
 *
 * @param repositoryId - リポジトリID
 * @param startDate - 開始日時
 * @param endDate - 終了日時
 * @returns Deployment Frequencyメトリクス
 */
export async function calculateDeploymentFrequency(
  repositoryId: number,
  startDate: Date,
  endDate: Date
): Promise<DeploymentFrequencyMetrics> {
  logger.debug(
    { repository_id: repositoryId, start_date: startDate, end_date: endDate },
    'Calculating deployment frequency'
  );

  // 期間内のリリースを取得
  const releases = await findReleasesByPeriod(
    repositoryId,
    startDate,
    endDate
  );

  // 期間の日数を計算
  const diffMs = endDate.getTime() - startDate.getTime();
  const daysInPeriod = diffMs / (1000 * 60 * 60 * 24);

  // リリース頻度を計算
  const releaseCount = releases.length;
  const releasesPerDay = daysInPeriod > 0 ? releaseCount / daysInPeriod : 0;
  const releasesPerWeek = releasesPerDay * 7;
  const releasesPerMonth = releasesPerDay * 30;

  logger.info(
    {
      repository_id: repositoryId,
      release_count: releaseCount,
      releases_per_day: releasesPerDay.toFixed(3),
      releases_per_week: releasesPerWeek.toFixed(2),
      releases_per_month: releasesPerMonth.toFixed(2),
    },
    'Deployment frequency calculated'
  );

  return {
    repository_id: repositoryId,
    period_start: startDate,
    period_end: endDate,
    release_count: releaseCount,
    days_in_period: daysInPeriod,
    releases_per_day: releasesPerDay,
    releases_per_week: releasesPerWeek,
    releases_per_month: releasesPerMonth,
  };
}

/**
 * Lead Time for Changesを計算
 *
 * 指定期間内のリリースに含まれるPRのリードタイムを集計する。
 *
 * @param repositoryId - リポジトリID
 * @param startDate - 開始日時
 * @param endDate - 終了日時
 * @returns Lead Timeメトリクス
 */
export async function calculateLeadTime(
  repositoryId: number,
  startDate: Date,
  endDate: Date
): Promise<LeadTimeMetrics> {
  logger.debug(
    { repository_id: repositoryId, start_date: startDate, end_date: endDate },
    'Calculating lead time for changes'
  );

  // 期間内のリリースを取得
  const releases = await findReleasesByPeriod(
    repositoryId,
    startDate,
    endDate
  );

  if (releases.length === 0) {
    logger.info(
      { repository_id: repositoryId },
      'No releases found in period'
    );

    return {
      repository_id: repositoryId,
      period_start: startDate,
      period_end: endDate,
      pr_count: 0,
      avg_lead_time_minutes: null,
      min_lead_time_minutes: null,
      max_lead_time_minutes: null,
      median_lead_time_minutes: null,
      avg_lead_time_hours: null,
      avg_lead_time_days: null,
    };
  }

  // 全リリースのリードタイムを集計
  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT
      COUNT(*) as pr_count,
      AVG(rpr.lead_time_minutes) as avg_lead_time_minutes,
      MIN(rpr.lead_time_minutes) as min_lead_time_minutes,
      MAX(rpr.lead_time_minutes) as max_lead_time_minutes
    FROM releases r
    JOIN release_pull_requests rpr ON r.id = rpr.release_id
    WHERE r.repository_id = ?
      AND r.draft = FALSE
      AND r.published_at BETWEEN ? AND ?
      AND rpr.lead_time_minutes IS NOT NULL
    `,
    [repositoryId, startDate, endDate]
  );

  const stats = rows[0] as {
    pr_count: number;
    avg_lead_time_minutes: number | null;
    min_lead_time_minutes: number | null;
    max_lead_time_minutes: number | null;
  };

  // 中央値を計算
  const [medianRows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT rpr.lead_time_minutes
    FROM releases r
    JOIN release_pull_requests rpr ON r.id = rpr.release_id
    WHERE r.repository_id = ?
      AND r.draft = FALSE
      AND r.published_at BETWEEN ? AND ?
      AND rpr.lead_time_minutes IS NOT NULL
    ORDER BY rpr.lead_time_minutes
    LIMIT 1 OFFSET ?
    `,
    [repositoryId, startDate, endDate, Math.floor(stats.pr_count / 2)]
  );

  const medianLeadTimeMinutes =
    medianRows.length > 0
      ? (medianRows[0] as { lead_time_minutes: number }).lead_time_minutes
      : null;

  // 時間・日単位に変換
  const avgLeadTimeHours = stats.avg_lead_time_minutes
    ? stats.avg_lead_time_minutes / 60
    : null;
  const avgLeadTimeDays = avgLeadTimeHours ? avgLeadTimeHours / 24 : null;

  logger.info(
    {
      repository_id: repositoryId,
      pr_count: stats.pr_count,
      avg_lead_time_hours: avgLeadTimeHours?.toFixed(2),
      avg_lead_time_days: avgLeadTimeDays?.toFixed(2),
    },
    'Lead time for changes calculated'
  );

  return {
    repository_id: repositoryId,
    period_start: startDate,
    period_end: endDate,
    pr_count: stats.pr_count,
    avg_lead_time_minutes: stats.avg_lead_time_minutes,
    min_lead_time_minutes: stats.min_lead_time_minutes,
    max_lead_time_minutes: stats.max_lead_time_minutes,
    median_lead_time_minutes: medianLeadTimeMinutes,
    avg_lead_time_hours: avgLeadTimeHours,
    avg_lead_time_days: avgLeadTimeDays,
  };
}

/**
 * すべてのメトリクスを一括で計算
 *
 * Deployment FrequencyとLead Time for Changesを一度に取得する。
 *
 * @param repositoryId - リポジトリID
 * @param startDate - 開始日時
 * @param endDate - 終了日時
 * @returns すべてのメトリクス
 */
export async function calculateAllMetrics(
  repositoryId: number,
  startDate: Date,
  endDate: Date
): Promise<{
  deployment_frequency: DeploymentFrequencyMetrics;
  lead_time: LeadTimeMetrics;
}> {
  logger.info(
    { repository_id: repositoryId, start_date: startDate, end_date: endDate },
    'Calculating all metrics'
  );

  const [deploymentFrequency, leadTime] = await Promise.all([
    calculateDeploymentFrequency(repositoryId, startDate, endDate),
    calculateLeadTime(repositoryId, startDate, endDate),
  ]);

  return {
    deployment_frequency: deploymentFrequency,
    lead_time: leadTime,
  };
}
