/**
 * Pull Requestイベントハンドラー
 *
 * GitHub Webhookから受信したPull Requestイベントを処理し、データベースに保存する。
 * first_commit_atの取得も行う。
 */

import type { PullRequestEvent } from '../types/webhook-events.js';
import { logger } from '../utils/logger.js';
import {
  upsertOrganization,
} from '../models/organization.model.js';
import {
  upsertRepository,
} from '../models/repository.model.js';
import { upsertPullRequest } from '../models/pull-request.model.js';
import { getOctokitForRepository } from './github-app.service.js';

/**
 * Pull Requestイベントを処理する
 *
 * 1. Organization/Repositoryを保存（存在しない場合）
 * 2. Pull Request情報を保存
 * 3. first_commit_atを取得（GitHub API呼び出し）
 *
 * @param event - Pull Requestイベントペイロード
 */
export async function handlePullRequestEvent(
  event: PullRequestEvent
): Promise<void> {
  const { action, pull_request, repository } = event;

  logger.info(
    {
      action,
      pr_number: pull_request.number,
      repo: repository.full_name,
    },
    'Handling pull_request event'
  );

  try {
    // 1. Organizationを保存
    const orgId = await upsertOrganization({
      github_id: repository.owner.id,
      login: repository.owner.login,
      name: repository.owner.login,
    });

    logger.debug({ org_id: orgId, login: repository.owner.login }, 'Organization saved');

    // 2. Repositoryを保存
    const repoId = await upsertRepository({
      organization_id: orgId,
      github_id: repository.id,
      name: repository.name,
      full_name: repository.full_name,
      default_branch: repository.default_branch,
      is_private: repository.private,
    });

    logger.debug({ repo_id: repoId, full_name: repository.full_name }, 'Repository saved');

    // 3. first_commit_atを取得
    let firstCommitAt: Date | null = null;
    try {
      const octokit = await getOctokitForRepository(
        repository.owner.login,
        repository.name
      );

      // PRの最初のコミットを取得（古い順にソート、最初の1件）
      const { data: commits } = await octokit.rest.pulls.listCommits({
        owner: repository.owner.login,
        repo: repository.name,
        pull_number: pull_request.number,
        per_page: 1,
        page: 1,
      });

      if (commits.length > 0 && commits[0]?.commit?.author?.date) {
        firstCommitAt = new Date(commits[0].commit.author.date!);
        logger.debug(
          { pr_number: pull_request.number, first_commit_at: firstCommitAt },
          'First commit date retrieved'
        );
      }
    } catch (error) {
      logger.warn(
        { error, pr_number: pull_request.number },
        'Failed to retrieve first commit date'
      );
      // first_commit_atの取得に失敗してもPR自体は保存する
    }

    // 4. Pull Requestを保存
    const prId = await upsertPullRequest({
      repository_id: repoId,
      github_id: pull_request.id,
      number: pull_request.number,
      title: pull_request.title,
      state: pull_request.merged ? 'merged' : pull_request.state,
      author_login: pull_request.user.login,
      created_at: new Date(pull_request.created_at),
      updated_at: pull_request.updated_at
        ? new Date(pull_request.updated_at)
        : null,
      merged_at: pull_request.merged_at
        ? new Date(pull_request.merged_at)
        : null,
      closed_at: pull_request.closed_at
        ? new Date(pull_request.closed_at)
        : null,
      first_commit_at: firstCommitAt,
      merge_commit_sha: pull_request.merge_commit_sha,
      additions: pull_request.additions,
      deletions: pull_request.deletions,
      changed_files: pull_request.changed_files,
    });

    logger.info(
      {
        pr_id: prId,
        pr_number: pull_request.number,
        repo: repository.full_name,
        action,
      },
      'Pull request saved successfully'
    );
  } catch (error) {
    logger.error(
      {
        error,
        pr_number: pull_request.number,
        repo: repository.full_name,
        action,
      },
      'Failed to handle pull_request event'
    );
    throw error;
  }
}
