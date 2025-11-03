/**
 * Pull Request Commentモデル
 *
 * PRコメント情報をデータベースに保存・取得する。
 * コラボレーションメトリクス計算の基礎データとなる。
 */

import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../config/database.js';
import type { PullRequestComment, PullRequestCommentInput } from './types.js';

/**
 * Pull Request Commentを作成または更新する（UPSERT）
 *
 * github_idをキーとして重複チェックし、存在する場合は更新、存在しない場合は新規作成する。
 * Webhookの重複受信に対する冪等性を保証する。
 *
 * @param data - Pull Request Comment作成データ
 * @returns 保存されたCommentのID
 * @throws {Error} データベースエラー時
 */
export async function upsertComment(
  data: PullRequestCommentInput
): Promise<number> {
  const [result] = await pool.execute<ResultSetHeader>(
    `
    INSERT INTO pull_request_comments (
      pull_request_id, github_id, author_login, created_at_gh
    )
    VALUES (?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      pull_request_id = VALUES(pull_request_id),
      author_login = VALUES(author_login),
      created_at_gh = VALUES(created_at_gh)
    `,
    [
      data.pull_request_id,
      data.github_id,
      data.author_login,
      data.created_at_gh,
    ]
  );

  if (result.insertId > 0) {
    return result.insertId;
  }

  // 更新の場合は既存IDを取得
  const existing = await findCommentByGithubId(data.github_id);
  if (!existing) {
    throw new Error(
      `Failed to upsert comment: github_id=${data.github_id}`
    );
  }

  return existing.id;
}

/**
 * github_idからCommentを取得
 *
 * @param githubId - GitHub API上のcomment ID
 * @returns Comment情報（存在しない場合はnull）
 */
export async function findCommentByGithubId(
  githubId: number
): Promise<PullRequestComment | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM pull_request_comments WHERE github_id = ?',
    [githubId]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as PullRequestComment;
}

/**
 * 内部IDからCommentを取得
 *
 * @param id - 内部ID
 * @returns Comment情報（存在しない場合はnull）
 */
export async function findCommentById(
  id: number
): Promise<PullRequestComment | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM pull_request_comments WHERE id = ?',
    [id]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as PullRequestComment;
}

/**
 * Pull Request IDに紐づくすべてのCommentを取得
 *
 * @param pullRequestId - Pull Request ID
 * @returns Comment一覧
 */
export async function findCommentsByPullRequestId(
  pullRequestId: number
): Promise<PullRequestComment[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM pull_request_comments WHERE pull_request_id = ? ORDER BY created_at_gh ASC',
    [pullRequestId]
  );

  return rows as PullRequestComment[];
}

/**
 * リポジトリIDと期間でCommentを取得
 *
 * メトリクス計算で使用する。
 *
 * @param repositoryId - Repository ID
 * @param startDate - 開始日時
 * @param endDate - 終了日時
 * @returns Comment一覧
 */
export async function findCommentsByRepositoryAndPeriod(
  repositoryId: number,
  startDate: Date,
  endDate: Date
): Promise<PullRequestComment[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT prc.*
    FROM pull_request_comments prc
    JOIN pull_requests pr ON prc.pull_request_id = pr.id
    WHERE pr.repository_id = ?
      AND prc.created_at_gh BETWEEN ? AND ?
    ORDER BY prc.created_at_gh DESC
    `,
    [repositoryId, startDate, endDate]
  );

  return rows as PullRequestComment[];
}

/**
 * Pull Request IDごとのコメント数をカウント
 *
 * メトリクス計算で使用する。
 *
 * @param pullRequestIds - Pull Request IDの配列
 * @returns PR IDとコメント数のマップ
 */
export async function countCommentsByPullRequests(
  pullRequestIds: number[]
): Promise<Map<number, number>> {
  if (pullRequestIds.length === 0) {
    return new Map();
  }

  const placeholders = pullRequestIds.map(() => '?').join(',');
  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT pull_request_id, COUNT(*) as comment_count
    FROM pull_request_comments
    WHERE pull_request_id IN (${placeholders})
    GROUP BY pull_request_id
    `,
    pullRequestIds
  );

  const result = new Map<number, number>();
  for (const row of rows) {
    result.set(
      (row as { pull_request_id: number }).pull_request_id,
      (row as { comment_count: number }).comment_count
    );
  }

  return result;
}

/**
 * コメント投稿者ごとのコメント数を取得
 *
 * コラボレーションメトリクス計算で使用する。
 *
 * @param repositoryId - Repository ID
 * @param startDate - 開始日時
 * @param endDate - 終了日時
 * @param limit - 上位何件取得するか（デフォルト: 10）
 * @returns コメント投稿者ごとのコメント数一覧
 */
export async function findTopCommenters(
  repositoryId: number,
  startDate: Date,
  endDate: Date,
  limit: number = 10
): Promise<Array<{ login: string; comment_count: number }>> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT prc.author_login as login, COUNT(*) as comment_count
    FROM pull_request_comments prc
    JOIN pull_requests pr ON prc.pull_request_id = pr.id
    WHERE pr.repository_id = ?
      AND prc.created_at_gh BETWEEN ? AND ?
    GROUP BY prc.author_login
    ORDER BY comment_count DESC
    LIMIT ?
    `,
    [repositoryId, startDate, endDate, limit]
  );

  return rows as Array<{ login: string; comment_count: number }>;
}
