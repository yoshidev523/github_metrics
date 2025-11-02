/**
 * Releaseモデル
 *
 * リリース情報をデータベースに保存・取得する。
 * Deployment Frequency計算の基礎データとなる。
 */

import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../config/database.js';
import type { Release, ReleaseInput } from './types.js';

/**
 * Releaseを作成または更新する（UPSERT）
 *
 * github_idをキーとして重複チェックし、存在する場合は更新、存在しない場合は新規作成する。
 *
 * @param data - Release作成データ
 * @returns 保存されたReleaseのID
 * @throws {Error} データベースエラー時
 */
export async function upsertRelease(data: ReleaseInput): Promise<number> {
  const [result] = await pool.execute<ResultSetHeader>(
    `
    INSERT INTO releases (
      repository_id, github_id, tag_name, name, target_commitish,
      draft, prerelease, published_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      tag_name = VALUES(tag_name),
      name = VALUES(name),
      target_commitish = VALUES(target_commitish),
      draft = VALUES(draft),
      prerelease = VALUES(prerelease),
      published_at = VALUES(published_at)
    `,
    [
      data.repository_id,
      data.github_id,
      data.tag_name,
      data.name ?? null,
      data.target_commitish ?? null,
      data.draft ?? false,
      data.prerelease ?? false,
      data.published_at ?? null,
    ]
  );

  if (result.insertId > 0) {
    return result.insertId;
  }

  // 更新の場合は既存IDを取得
  const existing = await findReleaseByGithubId(data.github_id);
  if (!existing) {
    throw new Error(
      `Failed to upsert release: ${data.repository_id} - ${data.tag_name}`
    );
  }

  return existing.id;
}

/**
 * github_idからReleaseを取得
 *
 * @param githubId - GitHub API上のrelease ID
 * @returns Release情報（存在しない場合はnull）
 */
export async function findReleaseByGithubId(
  githubId: number
): Promise<Release | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM releases WHERE github_id = ?',
    [githubId]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as Release;
}

/**
 * リポジトリIDとタグ名からReleaseを取得
 *
 * @param repositoryId - リポジトリID
 * @param tagName - タグ名（例: v1.0.0）
 * @returns Release情報（存在しない場合はnull）
 */
export async function findReleaseByTag(
  repositoryId: number,
  tagName: string
): Promise<Release | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM releases WHERE repository_id = ? AND tag_name = ?',
    [repositoryId, tagName]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as Release;
}

/**
 * 内部IDからReleaseを取得
 *
 * @param id - 内部ID
 * @returns Release情報（存在しない場合はnull）
 */
export async function findReleaseById(id: number): Promise<Release | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM releases WHERE id = ?',
    [id]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as Release;
}

/**
 * Repository IDに紐づくすべてのReleaseを取得
 *
 * 公開日時の降順（新しい順）で返す。
 *
 * @param repositoryId - Repository ID
 * @param excludeDrafts - ドラフトを除外するか（デフォルト: true）
 * @returns Release一覧
 */
export async function findReleasesByRepositoryId(
  repositoryId: number,
  excludeDrafts = true
): Promise<Release[]> {
  if (excludeDrafts) {
    const [rows] = await pool.execute<RowDataPacket[]>(
      `
      SELECT * FROM releases
      WHERE repository_id = ? AND draft = FALSE
      ORDER BY published_at DESC
      `,
      [repositoryId]
    );
    return rows as Release[];
  }

  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM releases WHERE repository_id = ? ORDER BY published_at DESC',
    [repositoryId]
  );

  return rows as Release[];
}

/**
 * 指定期間内に公開されたReleaseを取得
 *
 * Deployment Frequency計算で使用する。
 *
 * @param repositoryId - Repository ID
 * @param startDate - 開始日時
 * @param endDate - 終了日時
 * @returns Release一覧
 */
export async function findReleasesByPeriod(
  repositoryId: number,
  startDate: Date,
  endDate: Date
): Promise<Release[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT * FROM releases
    WHERE repository_id = ?
      AND draft = FALSE
      AND published_at BETWEEN ? AND ?
    ORDER BY published_at DESC
    `,
    [repositoryId, startDate, endDate]
  );

  return rows as Release[];
}

/**
 * 指定したReleaseより前の最新Releaseを取得
 *
 * リリース差分計算で使用する（前回リリースとの比較）。
 *
 * @param repositoryId - Repository ID
 * @param publishedAt - 基準とするリリースの公開日時
 * @returns Release情報（存在しない場合はnull）
 */
export async function findPreviousRelease(
  repositoryId: number,
  publishedAt: Date
): Promise<Release | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    `
    SELECT * FROM releases
    WHERE repository_id = ?
      AND draft = FALSE
      AND published_at < ?
    ORDER BY published_at DESC
    LIMIT 1
    `,
    [repositoryId, publishedAt]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as Release;
}
