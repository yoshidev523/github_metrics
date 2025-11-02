/**
 * リポジトリ自動登録サービス
 *
 * GitHub APIからリポジトリ情報を取得し、データベースに自動登録する。
 * Organization情報も同時に取得・登録する。
 */

import { Octokit } from '@octokit/rest';
import { upsertOrganization, findOrganizationByLogin } from '../models/organization.model.js';
import { upsertRepository, findRepositoryByFullName } from '../models/repository.model.js';
import { logger } from '../utils/logger.js';
import { GitHubAPIError } from '../middleware/error-handler.js';

/**
 * リポジトリをGitHub APIから取得してデータベースに登録する
 *
 * リポジトリが既にDBに存在する場合は既存のIDを返す。
 * 存在しない場合は、GitHub APIから情報を取得して登録する。
 * Organizationも同様に自動登録する。
 *
 * @param owner - リポジトリオーナー名（Organization名またはユーザー名）
 * @param repoName - リポジトリ名
 * @returns 登録されたリポジトリのID
 * @throws {GitHubAPIError} GitHub API呼び出しエラー時
 * @throws {Error} データベースエラー時
 */
export async function ensureRepositoryExists(
  owner: string,
  repoName: string
): Promise<number> {
  const fullName = `${owner}/${repoName}`;

  // 既に存在する場合はそのIDを返す
  const existingRepo = await findRepositoryByFullName(fullName);
  if (existingRepo) {
    logger.info({ fullName, repoId: existingRepo.id }, 'Repository already exists in database');
    return existingRepo.id;
  }

  logger.info({ fullName }, 'Repository not found in database, fetching from GitHub API');

  try {
    // Octokitクライアントを取得
    const { getOctokitForRepository } = await import('./github-app.service.js');
    const octokit = await getOctokitForRepository(owner, repoName);

    // GitHub APIからリポジトリ情報を取得
    const { data: repoData } = await octokit.rest.repos.get({
      owner,
      repo: repoName,
    });

    logger.info(
      {
        fullName,
        githubId: repoData.id,
        isPrivate: repoData.private
      },
      'Repository fetched from GitHub API'
    );

    // Organization/Owner情報を取得・登録
    let organizationId: number;

    if (repoData.owner.type === 'Organization') {
      // Organization の場合
      organizationId = await ensureOrganizationExists(repoData.owner.login, octokit);
    } else {
      // 個人リポジトリの場合もOrganizationテーブルに登録
      // （個人ユーザーもOrganizationとして扱う設計）
      organizationId = await ensureOrganizationExists(repoData.owner.login, octokit);
    }

    // リポジトリを登録
    const repositoryId = await upsertRepository({
      organization_id: organizationId,
      github_id: repoData.id,
      name: repoData.name,
      full_name: repoData.full_name,
      default_branch: repoData.default_branch,
      is_private: repoData.private,
    });

    logger.info(
      {
        fullName,
        repositoryId,
        organizationId
      },
      'Repository registered successfully'
    );

    return repositoryId;
  } catch (error) {
    logger.error(
      {
        error,
        errorMessage: error instanceof Error ? error.message : String(error),
        errorStack: error instanceof Error ? error.stack : undefined,
        fullName
      },
      'Failed to fetch or register repository'
    );

    if (error instanceof GitHubAPIError) {
      throw error;
    }

    throw new GitHubAPIError(
      `Failed to fetch repository: ${fullName}`,
      `/repos/${owner}/${repoName}`
    );
  }
}

/**
 * Organizationを取得・登録する
 *
 * Organization情報がDBに存在しない場合、GitHub APIから取得して登録する。
 *
 * @param login - Organization名（またはユーザー名）
 * @param octokit - Octokitクライアント
 * @returns 登録されたOrganizationのID
 * @throws {GitHubAPIError} GitHub API呼び出しエラー時
 */
async function ensureOrganizationExists(login: string, octokit: Octokit): Promise<number> {
  // 既に存在する場合はそのIDを返す
  const existingOrg = await findOrganizationByLogin(login);
  if (existingOrg) {
    logger.info({ login, orgId: existingOrg.id }, 'Organization already exists in database');
    return existingOrg.id;
  }

  logger.info({ login }, 'Organization not found in database, fetching from GitHub API');

  try {
    // GitHub APIからOrganization情報を取得
    // まずOrganizationとして取得を試みる
    let orgData: any;
    try {
      const { data } = await octokit.rest.orgs.get({ org: login });
      orgData = data;
    } catch (error: any) {
      // Organization取得失敗の場合、Userとして取得
      if (error.status === 404) {
        logger.info({ login }, 'Not an organization, fetching as user');
        const { data } = await octokit.rest.users.getByUsername({ username: login });
        orgData = data;
      } else {
        throw error;
      }
    }

    // Organizationを登録
    const organizationId = await upsertOrganization({
      github_id: orgData.id,
      login: orgData.login,
      name: orgData.name ?? null,
    });

    logger.info(
      { login, organizationId, githubId: orgData.id },
      'Organization registered successfully'
    );

    return organizationId;
  } catch (error) {
    logger.error({ error, login }, 'Failed to fetch or register organization');

    if (error instanceof GitHubAPIError) {
      throw error;
    }

    throw new GitHubAPIError(
      `Failed to fetch organization: ${login}`,
      `/orgs/${login}`
    );
  }
}
