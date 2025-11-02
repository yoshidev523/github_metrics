/**
 * Pull Requestモデル
 *
 * Pull Request情報をデータベースに保存・取得する。
 * Lead Time計算の基礎データとなる。
 */

import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../config/database.js';
import type { PullRequest, PullRequestInput } from './types.js';

/**
 * Pull Requestを作成または更新する（UPSERT）
 *
 * github_idをキーとして重複チェックし、存在する場合は更新、存在しない場合は新規作成する。
 *
 * @param data - Pull Request作成データ
 * @returns 保存されたPull RequestのID
 * @throws {Error} データベースエラー時
 */
export async function upsertPullRequest(
  data: PullRequestInput
): Promise<number> {
  const [result] = await pool.execute<ResultSetHeader>(
    `
    INSERT INTO pull_requests (
      repository_id, github_id, number, title, state, author_login,
      created_at, updated_at, merged_at, closed_at, first_commit_at,
      merge_commit_sha, additions, deletions, changed_files
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      title = VALUES(title),
      state = VALUES(state),
      author_login = VALUES(author_login),
      updated_at = VALUES(updated_at),
      merged_at = VALUES(merged_at),
      closed_at = VALUES(closed_at),
      first_commit_at = VALUES(first_commit_at),
      merge_commit_sha = VALUES(merge_commit_sha),
      additions = VALUES(additions),
      deletions = VALUES(deletions),
      changed_files = VALUES(changed_files),
      db_updated_at = CURRENT_TIMESTAMP
    `,
    [
      data.repository_id,
      data.github_id,
      data.number,
      data.title ?? null,
      data.state,
      data.author_login ?? null,
      data.created_at,
      data.updated_at ?? null,
      data.merged_at ?? null,
      data.closed_at ?? null,
      data.first_commit_at ?? null,
      data.merge_commit_sha ?? null,
      data.additions ?? 0,
      data.deletions ?? 0,
      data.changed_files ?? 0,
    ]
  );

  if (result.insertId > 0) {
    return result.insertId;
  }

  // 更新の場合は既存IDを取得
  const existing = await findPullRequestByGithubId(data.github_id);
  if (!existing) {
    throw new Error(
      `Failed to upsert pull request: ${data.repository_id}#${data.number}`
    );
  }

  return existing.id;
}

/**
 * github_idからPull Requestを取得
 *
 * @param githubId - GitHub API上のPR ID
 * @returns Pull Request情報（存在しない場合はnull）
 */
export async function findPullRequestByGithubId(
  githubId: number
): Promise<PullRequest | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM pull_requests WHERE github_id = ?',
    [githubId]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as PullRequest;
}

/**
 * リポジトリIDとPR番号からPull Requestを取得
 *
 * @param repositoryId - リポジトリID
 * @param number - PR番号
 * @returns Pull Request情報（存在しない場合はnull）
 */
export async function findPullRequestByNumber(
  repositoryId: number,
  number: number
): Promise<PullRequest | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM pull_requests WHERE repository_id = ? AND number = ?',
    [repositoryId, number]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as PullRequest;
}

/**
 * merge_commit_shaからPull Requestを取得
 *
 * リリース-PR紐付けで使用する。
 *
 * @param mergeCommitSha - マージコミットのSHA
 * @returns Pull Request情報（存在しない場合はnull）
 */
export async function findPullRequestByMergeCommitSha(
  mergeCommitSha: string
): Promise<PullRequest | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM pull_requests WHERE merge_commit_sha = ?',
    [mergeCommitSha]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as PullRequest;
}

/**
 * 内部IDからPull Requestを取得
 *
 * @param id - 内部ID
 * @returns Pull Request情報（存在しない場合はnull）
 */
export async function findPullRequestById(
  id: number
): Promise<PullRequest | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM pull_requests WHERE id = ?',
    [id]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as PullRequest;
}

/**
 * Repository IDに紐づくすべてのPull Requestを取得
 *
 * @param repositoryId - Repository ID
 * @param state - フィルタするステータス（オプション）
 * @returns Pull Request一覧
 */
export async function findPullRequestsByRepositoryId(
  repositoryId: number,
  state?: string
): Promise<PullRequest[]> {
  if (state) {
    const [rows] = await pool.execute<RowDataPacket[]>(
      'SELECT * FROM pull_requests WHERE repository_id = ? AND state = ? ORDER BY number DESC',
      [repositoryId, state]
    );
    return rows as PullRequest[];
  }

  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM pull_requests WHERE repository_id = ? ORDER BY number DESC',
    [repositoryId]
  );

  return rows as PullRequest[];
}

/**
 * マージされたPull Requestを期間で取得
 *
 * メトリクス計算で使用する。
 *
 * @param repositoryId - Repository ID
 * @param startDate - 開始日時
 * @param endDate - 終了日時
 * @returns Pull Request一覧
 */
export async function findMergedPullRequestsByPeriod(
  repositoryId: number,
  startDate: Date,
  endDate: Date
): Promise<PullRequest[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT * FROM pull_requests
    WHERE repository_id = ?
      AND state = 'merged'
      AND merged_at BETWEEN ? AND ?
    ORDER BY merged_at DESC
    `,
    [repositoryId, startDate, endDate]
  );

  return rows as PullRequest[];
}
