/**
 * Organizationモデル
 *
 * GitHub Organizationの情報をデータベースに保存・取得する。
 * UPSERT操作により冪等性を保証する。
 */

import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../config/database.js';
import type { Organization, OrganizationInput } from './types.js';

/**
 * Organizationを作成または更新する（UPSERT）
 *
 * github_idをキーとして重複チェックし、存在する場合は更新、存在しない場合は新規作成する。
 * これにより同じWebhookイベントを複数回受信しても冪等性が保証される。
 *
 * @param data - Organization作成データ
 * @returns 保存されたOrganizationのID
 * @throws {Error} データベースエラー時
 */
export async function upsertOrganization(
  data: OrganizationInput
): Promise<number> {
  const [result] = await pool.execute<ResultSetHeader>(
    `
    INSERT INTO organizations (github_id, login, name)
    VALUES (?, ?, ?)
    ON DUPLICATE KEY UPDATE
      login = VALUES(login),
      name = VALUES(name),
      updated_at = CURRENT_TIMESTAMP
    `,
    [data.github_id, data.login, data.name ?? null]
  );

  // 新規作成の場合はinsertId、更新の場合は既存IDを返す
  if (result.insertId > 0) {
    return result.insertId;
  }

  // 更新の場合は、github_idから既存のIDを取得
  const existing = await findOrganizationByGithubId(data.github_id);
  if (!existing) {
    throw new Error(`Failed to upsert organization: ${data.login}`);
  }

  return existing.id;
}

/**
 * github_idからOrganizationを取得
 *
 * @param githubId - GitHub API上のorganization ID
 * @returns Organization情報（存在しない場合はnull）
 */
export async function findOrganizationByGithubId(
  githubId: number
): Promise<Organization | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM organizations WHERE github_id = ?',
    [githubId]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as Organization;
}

/**
 * loginからOrganizationを取得
 *
 * @param login - Organization名（例: microsoft）
 * @returns Organization情報（存在しない場合はnull）
 */
export async function findOrganizationByLogin(
  login: string
): Promise<Organization | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM organizations WHERE login = ?',
    [login]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as Organization;
}

/**
 * 内部IDからOrganizationを取得
 *
 * @param id - 内部ID
 * @returns Organization情報（存在しない場合はnull）
 */
export async function findOrganizationById(
  id: number
): Promise<Organization | null> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM organizations WHERE id = ?',
    [id]
  );

  if (rows.length === 0) {
    return null;
  }

  return rows[0] as Organization;
}

/**
 * すべてのOrganizationを取得
 *
 * @returns Organization一覧
 */
export async function findAllOrganizations(): Promise<Organization[]> {
  const [rows] = await pool.execute<RowDataPacket[]>(
    'SELECT * FROM organizations ORDER BY login ASC'
  );

  return rows as Organization[];
}
