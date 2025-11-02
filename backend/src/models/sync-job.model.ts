/**
 * Sync Jobモデル
 *
 * GitHub API同期ジョブの管理を行う。
 * ジョブのステータス追跡、エラーログ、メタデータ保存などを実装する。
 */

import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../config/database.js';
import type { SyncJob, SyncJobInput } from './types.js';

/**
 * 同期ジョブを作成する
 *
 * 新しい同期ジョブレコードをデータベースに挿入する。
 * BullMQジョブと連携してステータスを管理するために使用する。
 *
 * @param data - 同期ジョブ作成データ
 * @returns 作成された同期ジョブのID
 * @throws {Error} データベースエラー時
 */
export async function createSyncJob(data: SyncJobInput): Promise<number> {
  const [result] = await pool.execute<ResultSetHeader>(
    `
    INSERT INTO sync_jobs (
      repository_id, job_type, status, started_at, completed_at,
      error_message, metadata
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
    [
      data.repository_id,
      data.job_type,
      data.status,
      data.started_at ?? null,
      data.completed_at ?? null,
      data.error_message ?? null,
      data.metadata ? JSON.stringify(data.metadata) : null,
    ]
  );

  return result.insertId;
}

/**
 * 同期ジョブのステータスを更新する
 *
 * ジョブの進捗に応じてステータスを更新する。
 * running → completed または failed への遷移を管理する。
 *
 * @param id - 同期ジョブID
 * @param status - 更新後のステータス
 * @param errorMessage - エラーメッセージ（失敗時）
 * @throws {Error} データベースエラー時
 */
export async function updateSyncJobStatus(
  id: number,
  status: 'pending' | 'running' | 'completed' | 'failed',
  errorMessage?: string
): Promise<void> {
  const now = new Date();

  if (status === 'running') {
    await pool.execute(
      `
      UPDATE sync_jobs
      SET status = ?, started_at = ?
      WHERE id = ?
      `,
      [status, now, id]
    );
  } else if (status === 'completed' || status === 'failed') {
    await pool.execute(
      `
      UPDATE sync_jobs
      SET status = ?, completed_at = ?, error_message = ?
      WHERE id = ?
      `,
      [status, now, errorMessage ?? null, id]
    );
  } else {
    await pool.execute(
      `
      UPDATE sync_jobs
      SET status = ?
      WHERE id = ?
      `,
      [status, id]
    );
  }
}

/**
 * 同期ジョブのメタデータを更新する
 *
 * ページネーション情報や進捗データなどを保存する。
 *
 * @param id - 同期ジョブID
 * @param metadata - メタデータオブジェクト
 * @throws {Error} データベースエラー時
 */
export async function updateSyncJobMetadata(
  id: number,
  metadata: Record<string, any>
): Promise<void> {
  await pool.execute(
    `
    UPDATE sync_jobs
    SET metadata = ?
    WHERE id = ?
    `,
    [JSON.stringify(metadata), id]
  );
}

/**
 * IDから同期ジョブを取得
 *
 * @param id - 同期ジョブID
 * @returns 同期ジョブ情報（存在しない場合はnull）
 */
export async function findSyncJobById(id: number): Promise<SyncJob | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM sync_jobs WHERE id = ?',
    [id]
  );

  if (rows.length === 0) {
    return null;
  }

  const row: any = rows[0];
  if (!row) {
    return null;
  }

  return {
    ...row,
    metadata: row.metadata ? JSON.parse(row.metadata) : null,
  } as SyncJob;
}

/**
 * リポジトリIDとジョブタイプで最後の成功した同期ジョブを取得
 *
 * 増分同期で使用する。最後の同期完了時刻を基準に、それ以降のデータのみを取得する。
 *
 * @param repositoryId - リポジトリID
 * @param jobType - ジョブタイプ
 * @returns 同期ジョブ情報（存在しない場合はnull）
 */
export async function findLastSuccessfulSyncJob(
  repositoryId: number,
  jobType: 'pull_requests' | 'releases' | 'issues'
): Promise<SyncJob | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT * FROM sync_jobs
    WHERE repository_id = ?
      AND job_type = ?
      AND status = 'completed'
    ORDER BY completed_at DESC
    LIMIT 1
    `,
    [repositoryId, jobType]
  );

  if (rows.length === 0) {
    return null;
  }

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    ...row,
    metadata: row.metadata ? JSON.parse(row.metadata) : null,
  } as SyncJob;
}

/**
 * リポジトリIDで同期ジョブ一覧を取得
 *
 * ジョブ履歴を確認するために使用する。
 *
 * @param repositoryId - リポジトリID
 * @param jobType - ジョブタイプ（オプション）
 * @param limit - 取得件数制限（デフォルト: 20）
 * @returns 同期ジョブ一覧
 */
export async function findSyncJobsByRepositoryId(
  repositoryId: number,
  jobType?: 'pull_requests' | 'releases' | 'issues',
  limit = 20
): Promise<SyncJob[]> {
  if (jobType) {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `
      SELECT * FROM sync_jobs
      WHERE repository_id = ? AND job_type = ?
      ORDER BY created_at DESC
      LIMIT ?
      `,
      [repositoryId, jobType, limit]
    );

    return rows.map((row: any) => ({
      ...row,
      metadata: row.metadata ? JSON.parse(row.metadata) : null,
    })) as SyncJob[];
  }

  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT * FROM sync_jobs
    WHERE repository_id = ?
    ORDER BY created_at DESC
    LIMIT ?
    `,
    [repositoryId, limit]
  );

  return rows.map((row: any) => ({
    ...row,
    metadata: row.metadata ? JSON.parse(row.metadata) : null,
  })) as SyncJob[];
}

/**
 * 実行中の同期ジョブを取得
 *
 * 同じリポジトリ・同じジョブタイプのジョブが既に実行中かをチェックする。
 * 重複実行を防ぐために使用する。
 *
 * @param repositoryId - リポジトリID
 * @param jobType - ジョブタイプ
 * @returns 実行中の同期ジョブ（存在しない場合はnull）
 */
export async function findRunningSyncJob(
  repositoryId: number,
  jobType: 'pull_requests' | 'releases' | 'issues'
): Promise<SyncJob | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT * FROM sync_jobs
    WHERE repository_id = ?
      AND job_type = ?
      AND status IN ('pending', 'running')
    ORDER BY created_at DESC
    LIMIT 1
    `,
    [repositoryId, jobType]
  );

  if (rows.length === 0) {
    return null;
  }

  const row = rows[0];
  if (!row) {
    return null;
  }

  return {
    ...row,
    metadata: row.metadata ? JSON.parse(row.metadata) : null,
  } as SyncJob;
}
