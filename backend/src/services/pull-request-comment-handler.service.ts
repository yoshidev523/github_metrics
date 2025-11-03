/**
 * Pull Request Review Commentイベントハンドラー
 *
 * GitHub Webhookから受信したPull Request Review Commentイベントを処理し、データベースに保存する。
 */

import type { PullRequestReviewCommentEvent } from '../types/webhook-events.js';
import { logger } from '../utils/logger.js';
import { upsertOrganization } from '../models/organization.model.js';
import { upsertRepository } from '../models/repository.model.js';
import {
  upsertPullRequest,
  findPullRequestByGithubId,
} from '../models/pull-request.model.js';
import { upsertComment } from '../models/pull-request-comment.model.js';

/**
 * Pull Request Review Commentイベントを処理する
 *
 * 1. Organization/Repositoryを保存（存在しない場合）
 * 2. Pull Requestを取得（存在しない場合は基本情報を保存）
 * 3. Commentを保存
 *
 * @param event - Pull Request Review Commentイベントペイロード
 */
export async function handlePullRequestReviewCommentEvent(
  event: PullRequestReviewCommentEvent
): Promise<void> {
  const { action, comment, pull_request, repository } = event;

  // deletedアクションの場合はスキップ（コメント削除は記録しない）
  if (action === 'deleted') {
    logger.debug(
      {
        action,
        pr_number: pull_request.number,
        comment_id: comment.id,
      },
      'Skipping deleted comment event'
    );
    return;
  }

  logger.info(
    {
      action,
      pr_number: pull_request.number,
      commenter: comment.user.login,
      repo: repository.full_name,
    },
    'Handling pull_request_review_comment event'
  );

  try {
    // 1. Organizationを保存
    const orgId = await upsertOrganization({
      github_id: repository.owner.id,
      login: repository.owner.login,
      name: repository.owner.login,
    });

    logger.debug(
      { org_id: orgId, login: repository.owner.login },
      'Organization saved'
    );

    // 2. Repositoryを保存
    const repoId = await upsertRepository({
      organization_id: orgId,
      github_id: repository.id,
      name: repository.name,
      full_name: repository.full_name,
      default_branch: repository.default_branch,
      is_private: repository.private,
    });

    logger.debug(
      { repo_id: repoId, full_name: repository.full_name },
      'Repository saved'
    );

    // 3. Pull Requestを取得（存在しない場合は基本情報を保存）
    let existingPr = await findPullRequestByGithubId(pull_request.id);

    if (!existingPr) {
      logger.warn(
        { pr_id: pull_request.id, pr_number: pull_request.number },
        'Pull Request not found, creating minimal record'
      );

      const prId = await upsertPullRequest({
        repository_id: repoId,
        github_id: pull_request.id,
        number: pull_request.number,
        title: pull_request.title,
        state: pull_request.state,
        author_login: '', // Commentイベントには作成者情報がない
        created_at: new Date(), // WebhookにはPR作成日時がないため現在時刻
      });

      existingPr = await findPullRequestByGithubId(pull_request.id);
      if (!existingPr) {
        throw new Error(
          `Failed to create Pull Request: ${pull_request.number}`
        );
      }

      logger.debug(
        { pr_id: prId, pr_number: pull_request.number },
        'Pull Request created'
      );
    }

    // 4. Commentを保存
    const commentId = await upsertComment({
      pull_request_id: existingPr.id,
      github_id: comment.id,
      author_login: comment.user.login,
      created_at_gh: new Date(comment.created_at),
    });

    logger.info(
      {
        comment_id: commentId,
        pr_number: pull_request.number,
        commenter: comment.user.login,
        repo: repository.full_name,
        action,
      },
      'Comment saved successfully'
    );
  } catch (error) {
    logger.error(
      {
        error,
        pr_number: pull_request.number,
        commenter: comment.user.login,
        repo: repository.full_name,
        action,
      },
      'Failed to handle pull_request_review_comment event'
    );
    throw error;
  }
}
