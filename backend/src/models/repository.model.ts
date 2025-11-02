/**
 * Repositoryモデル
 *
 * リポジトリ情報をデータベースに保存・取得する。
 * UPSERT操作により冪等性を保証する。
 */

import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../config/database.js';
import type { Repository, RepositoryInput } from './types.js';

/**
 * Repositoryを作成または更新する（UPSERT）
 *
 * github_idをキーとして重複チェックし、存在する場合は更新、存在しない場合は新規作成する。
 *
 * @param data - Repository作成データ
 * @returns 保存されたRepositoryのID
 * @throws {Error} データベースエラー時
 */
export async function upsertRepository(data: RepositoryInput): Promise<number> {
  const [result] = await pool.execute<ResultSetHeader>(
    `
    INSERT INTO repositories (
      organization_id, github_id, name, full_name, default_branch, is_private
    )
    VALUES (?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      organization_id = VALUES(organization_id),
      name = VALUES(name),
      full_name = VALUES(full_name),
      default_branch = VALUES(default_branch),
      is_private = VALUES(is_private),
      updated_at = CURRENT_TIMESTAMP
    `,
    [
      data.organization_id,
      data.github_id,
      data.name,
      data.full_name,
      data.default_branch ?? 'main',
      data.is_private ?? false,
    ]
  );

  if (result.insertId > 0) {
    return result.insertId;
  }

  // 更新の場合は既存IDを取得
  const existing = await findRepositoryByGithubId(data.github_id);
  if (!existing) {
    throw new Error(`Failed to upsert repository: ${data.full_name}`);
  }

  return existing.id;
}

/**
 * github_idからRepositoryを取得
 *
 * @param githubId - GitHub API上のrepository ID
 * @returns Repository情報（存在しない場合はnull）
 */
export async function findRepositoryByGithubId(
  githubId: number
): Promise<Repository | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM repositories WHERE github_id = ?',
    [githubId]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as Repository;
}

/**
 * full_nameからRepositoryを取得
 *
 * @param fullName - フルネーム（例: microsoft/vscode）
 * @returns Repository情報（存在しない場合はnull）
 */
export async function findRepositoryByFullName(
  fullName: string
): Promise<Repository | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM repositories WHERE full_name = ?',
    [fullName]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as Repository;
}

/**
 * 内部IDからRepositoryを取得
 *
 * @param id - 内部ID
 * @returns Repository情報（存在しない場合はnull）
 */
export async function findRepositoryById(
  id: number
): Promise<Repository | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM repositories WHERE id = ?',
    [id]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as Repository;
}

/**
 * Organization IDに紐づくすべてのRepositoryを取得
 *
 * @param organizationId - Organization ID
 * @returns Repository一覧
 */
export async function findRepositoriesByOrganizationId(
  organizationId: number
): Promise<Repository[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM repositories WHERE organization_id = ? ORDER BY name ASC',
    [organizationId]
  );

  return rows as Repository[];
}
