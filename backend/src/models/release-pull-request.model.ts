/**
 * Release Pull Requestモデル
 *
 * リリースとPull Requestの紐付け情報を管理する。
 * リードタイム（Lead Time for Changes）計算の基礎データとなる。
 */

import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../config/database.js';
import type {
  ReleasePullRequest,
  ReleasePullRequestInput,
} from './types.js';

/**
 * Release-PR紐付けを作成または更新する（UPSERT）
 *
 * release_idとpull_request_idの組み合わせをキーとして重複チェックする。
 *
 * @param data - Release-PR紐付けデータ
 * @returns 保存されたレコードのID
 * @throws {Error} データベースエラー時
 */
export async function upsertReleasePullRequest(
  data: ReleasePullRequestInput
): Promise<number> {
  const [result] = await pool.execute<ResultSetHeader>(
    `
    INSERT INTO release_pull_requests (
      release_id, pull_request_id, lead_time_minutes
    )
    VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE
      lead_time_minutes = VALUES(lead_time_minutes)
    `,
    [data.release_id, data.pull_request_id, data.lead_time_minutes ?? null]
  );

  if (result.insertId > 0) {
    return result.insertId;
  }

  // 更新の場合は既存IDを取得
  const existing = await findReleasePullRequest(
    data.release_id,
    data.pull_request_id
  );
  if (!existing) {
    throw new Error(
      `Failed to upsert release_pull_request: release_id=${data.release_id}, pull_request_id=${data.pull_request_id}`
    );
  }

  return existing.id;
}

/**
 * Release IDとPR IDから紐付け情報を取得
 *
 * @param releaseId - Release ID
 * @param pullRequestId - Pull Request ID
 * @returns Release-PR紐付け情報（存在しない場合はnull）
 */
export async function findReleasePullRequest(
  releaseId: number,
  pullRequestId: number
): Promise<ReleasePullRequest | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM release_pull_requests WHERE release_id = ? AND pull_request_id = ?',
    [releaseId, pullRequestId]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as ReleasePullRequest;
}

/**
 * Release IDに紐づくすべてのPull Requestを取得
 *
 * リリースに含まれるPR一覧を取得する。
 *
 * @param releaseId - Release ID
 * @returns Release-PR紐付け情報一覧
 */
export async function findPullRequestsByReleaseId(
  releaseId: number
): Promise<ReleasePullRequest[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM release_pull_requests WHERE release_id = ? ORDER BY id ASC',
    [releaseId]
  );

  return rows as ReleasePullRequest[];
}

/**
 * Pull Request IDに紐づくすべてのReleaseを取得
 *
 * 1つのPRが複数のリリースに含まれる場合がある（例: cherry-pick）。
 *
 * @param pullRequestId - Pull Request ID
 * @returns Release-PR紐付け情報一覧
 */
export async function findReleasesByPullRequestId(
  pullRequestId: number
): Promise<ReleasePullRequest[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM release_pull_requests WHERE pull_request_id = ? ORDER BY id ASC',
    [pullRequestId]
  );

  return rows as ReleasePullRequest[];
}

/**
 * Release IDに紐づくPull RequestのLead Time統計を取得
 *
 * メトリクス計算で使用する。平均、最小、最大、中央値を計算。
 *
 * @param releaseId - Release ID
 * @returns Lead Time統計情報
 */
export async function getLeadTimeStatsByReleaseId(releaseId: number): Promise<{
  avg_lead_time_minutes: number | null;
  min_lead_time_minutes: number | null;
  max_lead_time_minutes: number | null;
  median_lead_time_minutes: number | null;
  pr_count: number;
}> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT
      AVG(lead_time_minutes) as avg_lead_time_minutes,
      MIN(lead_time_minutes) as min_lead_time_minutes,
      MAX(lead_time_minutes) as max_lead_time_minutes,
      COUNT(*) as pr_count
    FROM release_pull_requests
    WHERE release_id = ? AND lead_time_minutes IS NOT NULL
    `,
    [releaseId]
  );

  if (rows.length === 0) {
    return {
      avg_lead_time_minutes: null,
      min_lead_time_minutes: null,
      max_lead_time_minutes: null,
      median_lead_time_minutes: null,
      pr_count: 0,
    };
  }

  // 中央値を別クエリで取得
  const [medianRows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT lead_time_minutes
    FROM release_pull_requests
    WHERE release_id = ? AND lead_time_minutes IS NOT NULL
    ORDER BY lead_time_minutes
    LIMIT 1 OFFSET ?
    `,
    [releaseId, Math.floor((rows[0]?.pr_count || 0) / 2)]
  );

  return {
    avg_lead_time_minutes: rows[0]?.avg_lead_time_minutes || null,
    min_lead_time_minutes: rows[0]?.min_lead_time_minutes || null,
    max_lead_time_minutes: rows[0]?.max_lead_time_minutes || null,
    median_lead_time_minutes: medianRows[0]?.lead_time_minutes || null,
    pr_count: rows[0]?.pr_count || 0,
  };
}

/**
 * 複数のRelease-PR紐付けを一括で作成
 *
 * リリース作成時に複数のPRをまとめて紐付ける。
 * トランザクション内で実行することを推奨。
 *
 * @param data - Release-PR紐付けデータの配列
 * @returns 作成された件数
 */
export async function bulkInsertReleasePullRequests(
  data: ReleasePullRequestInput[]
): Promise<number> {
  if (data.length === 0) {
    return 0;
  }

  const values = data
    .map(
      (item) =>
        `(${item.release_id}, ${item.pull_request_id}, ${item.lead_time_minutes ?? 'NULL'})`
    )
    .join(', ');

  const [result] = await pool.execute<ResultSetHeader>(
    `
    INSERT IGNORE INTO release_pull_requests (
      release_id, pull_request_id, lead_time_minutes
    )
    VALUES ${values}
    `
  );

  return result.affectedRows;
}
