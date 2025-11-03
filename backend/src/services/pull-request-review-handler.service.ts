/**
 * Pull Request Reviewイベントハンドラー
 *
 * GitHub Webhookから受信したPull Request Reviewイベントを処理し、データベースに保存する。
 */

import type { PullRequestReviewEvent } from '../types/webhook-events.js';
import { logger } from '../utils/logger.js';
import { upsertOrganization } from '../models/organization.model.js';
import { upsertRepository } from '../models/repository.model.js';
import {
  upsertPullRequest,
  findPullRequestByGithubId,
} from '../models/pull-request.model.js';
import { upsertReview } from '../models/pull-request-review.model.js';

/**
 * Pull Request Reviewイベントを処理する
 *
 * 1. Organization/Repositoryを保存（存在しない場合）
 * 2. Pull Requestを取得（存在しない場合は基本情報を保存）
 * 3. Reviewを保存
 *
 * @param event - Pull Request Reviewイベントペイロード
 */
export async function handlePullRequestReviewEvent(
  event: PullRequestReviewEvent
): Promise<void> {
  const { action, review, pull_request, repository } = event;

  logger.info(
    {
      action,
      pr_number: pull_request.number,
      reviewer: review.user.login,
      state: review.state,
      repo: repository.full_name,
    },
    'Handling pull_request_review event'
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
        author_login: pull_request.user.login,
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

    // 4. Reviewを保存
    const reviewId = await upsertReview({
      pull_request_id: existingPr.id,
      github_id: review.id,
      reviewer_login: review.user.login,
      state: review.state,
      submitted_at: new Date(review.submitted_at),
    });

    logger.info(
      {
        review_id: reviewId,
        pr_number: pull_request.number,
        reviewer: review.user.login,
        state: review.state,
        repo: repository.full_name,
        action,
      },
      'Review saved successfully'
    );
  } catch (error) {
    logger.error(
      {
        error,
        pr_number: pull_request.number,
        reviewer: review.user.login,
        repo: repository.full_name,
        action,
      },
      'Failed to handle pull_request_review event'
    );
    throw error;
  }
}
