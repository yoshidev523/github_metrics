/**
 * GitHub Appサービス
 *
 * GitHub Appとしての認証を行い、
 * 複数organizationのインストレーションIDからOctokitクライアントを取得する。
 * Installation Access Tokenを使用してAPIコールを行う。
 */

import { App } from '@octokit/app';
import { Octokit } from '@octokit/rest';
import { getGitHubAppConfig } from '../config/github-app.js';
import { logger } from '../utils/logger.js';
import { GitHubAPIError } from '../middleware/error-handler.js';

/**
 * GitHub Appインスタンス
 * シングルトンとして管理
 */
let appInstance: App | null = null;

/**
 * GitHub Appインスタンスを取得する
 *
 * 初回呼び出し時にAppインスタンスを作成し、
 * 以降はキャッシュされたインスタンスを返す。
 *
 * @returns GitHub Appインスタンス
 */
export function getApp(): App {
  if (!appInstance) {
    const config = getGitHubAppConfig();
    appInstance = new App({
      appId: config.appId,
      privateKey: config.privateKey,
    });
    logger.info('GitHub App instance created');
  }
  return appInstance;
}

/**
 * Installation Access Tokenを取得する
 *
 * @param installationId - GitHub AppのインストレーションID
 * @returns Octokitクライアント（@octokit/rest）
 * @throws {GitHubAPIError} トークン取得エラー
 */
export async function getInstallationAccessToken(installationId: number): Promise<Octokit> {
  try {
    const app = getApp();
    const appOctokit = await app.getInstallationOctokit(installationId);

    // Installation tokenを取得
    const authResult: any = await appOctokit.auth({ type: 'installation' });

    // @octokit/restを使用してOctokitインスタンスを作成
    const octokit = new Octokit({
      auth: authResult.token,
    });

    logger.info({ installationId }, 'Installation Octokit obtained');
    return octokit;
  } catch (error) {
    logger.error({ error, installationId }, 'Failed to get installation octokit');
    throw new GitHubAPIError(
      'Failed to get installation octokit',
      '/app/installations/:id/access_tokens'
    );
  }
}

/**
 * Octokitクライアントを取得する
 *
 * Installation IDに対応するOctokitクライアントを取得する。
 *
 * @param installationId - GitHub AppのインストレーションID
 * @returns Octokitクライアントインスタンス（@octokit/rest）
 */
export async function getOctokitForInstallation(installationId: number): Promise<Octokit> {
  return await getInstallationAccessToken(installationId);
}

/**
 * リポジトリ用のOctokitクライアントを取得する
 *
 * リポジトリのオーナーとリポジトリ名からOctokitクライアントを取得する。
 *
 * @param owner - リポジトリオーナー名
 * @param repo - リポジトリ名
 * @returns Octokitクライアントインスタンス（@octokit/rest）
 */
export async function getOctokitForRepository(
  owner: string,
  repo: string
): Promise<Octokit> {
  const installationId = await getInstallationIdForRepo(owner, repo);
  return await getOctokitForInstallation(installationId);
}

/**
 * リポジトリからInstallation IDを取得する
 *
 * リポジトリのオーナー（Organization/User）からInstallation IDを取得する。
 * GitHub AppはOrganization/User単位でインストールされるため、
 * オーナー名からInstallation IDを取得すれば十分。
 *
 * @param owner - リポジトリオーナー名
 * @param repo - リポジトリ名（互換性のために残すが使用しない）
 * @returns Installation ID
 * @throws {GitHubAPIError} Installation情報取得エラー
 */
export async function getInstallationIdForRepo(
  owner: string,
  repo: string
): Promise<number> {
  try {
    return await getInstallationIdByOwner(owner);
  } catch (error) {
    logger.error({ error, owner, repo }, 'Failed to get installation ID for repository');
    throw new GitHubAPIError(
      `Failed to get installation ID for ${owner}/${repo}`,
      '/repos/:owner/:repo/installation'
    );
  }
}

/**
 * Owner（Organization）からInstallation IDを取得する
 *
 * GitHub AppがインストールされているOrganizationのInstallation IDを取得する。
 * 複数のインストレーションがある場合は最初のものを返す。
 *
 * @param owner - Organization名
 * @returns Installation ID
 * @throws {GitHubAPIError} Installation情報取得エラー
 */
async function getInstallationIdByOwner(owner: string): Promise<number> {
  try {
    const app = getApp();
    const installations: any[] = [];

    // eachInstallationを使用してインストレーションを収集
    for await (const { installation } of app.eachInstallation.iterator()) {
      installations.push(installation);
    }

    const targetInstallation = installations.find(
      (installation: any) => installation.account?.login === owner
    );

    if (!targetInstallation) {
      throw new Error(`No installation found for owner: ${owner}`);
    }

    return targetInstallation.id;
  } catch (error) {
    logger.error({ error, owner }, 'Failed to get installation ID by owner');
    throw new GitHubAPIError(
      `Failed to get installation ID for owner: ${owner}`,
      '/app/installations'
    );
  }
}
