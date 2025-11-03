/**
 * Pull Request Comments同期サービス
 *
 * GitHub APIから過去のPull Request Review Commentsを取得してデータベースに保存する。
 * ページネーション、レート制限対応、エラーハンドリングを実装する。
 */

import { getOctokitForRepository } from './github-app.service.js';
import { findRepositoryById } from '../models/repository.model.js';
import { findPullRequestsByRepositoryId } from '../models/pull-request.model.js';
import { upsertComment } from '../models/pull-request-comment.model.js';
import {
  createSyncJob,
  updateSyncJobStatus,
  updateSyncJobMetadata,
} from '../models/sync-job.model.js';
import { logger } from '../utils/logger.js';

/**
 * Pull Request Review Commentsを同期する
 *
 * リポジトリ内のすべてのPull RequestsからReview Commentsを取得し、
 * データベースに保存する。
 *
 * デフォルトでは過去1年分のみ取得し、API使用量を最適化する。
 *
 * @param repositoryId - リポジトリID
 * @param since - 増分同期用の開始日時（ISO 8601形式）。指定された場合はこちらが優先される
 * @param fetchAll - true の場合、全期間のデータを取得。デフォルトは false（過去1年分のみ）
 * @throws {Error} 同期処理エラー時
 */
export async function syncComments(
  repositoryId: number,
  since?: string,
  fetchAll: boolean = false
): Promise<void> {
  // sinceが指定されていない、かつfetchAll=falseの場合は1年前から取得
  let effectiveSince = since;
  if (!since && !fetchAll) {
    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    effectiveSince = oneYearAgo.toISOString();
    logger.info(
      { effectiveSince },
      'No since parameter provided and fetchAll=false, defaulting to 1 year ago'
    );
  }
  const jobId = await createSyncJob({
    repository_id: repositoryId,
    job_type: 'pull_requests', // comments専用のjob_typeは未定義のため、pull_requestsを流用
    status: 'running',
  });

  try {
    logger.info(
      { repositoryId, jobId, since, fetchAll, effectiveSince },
      'Starting Pull Request Comments sync'
    );

    await updateSyncJobStatus(jobId, 'running');

    // リポジトリ情報を取得
    const repository = await findRepositoryById(repositoryId);
    if (!repository) {
      throw new Error(`Repository not found: ${repositoryId}`);
    }

    logger.info({ fullName: repository.full_name }, 'Repository found');

    // owner/repoを分割
    const [owner, repo] = repository.full_name.split('/');
    if (!owner || !repo) {
      throw new Error(`Invalid repository full_name: ${repository.full_name}`);
    }

    // Octokitクライアントを取得
    const octokit = await getOctokitForRepository(owner, repo);

    // Pull Requestsを取得
    const pullRequests = await findPullRequestsByRepositoryId(repositoryId);

    logger.info(
      { prCount: pullRequests.length },
      'Found Pull Requests to sync comments'
    );

    let totalProcessed = 0;
    let totalComments = 0;

    // 各PRのコメントを取得
    for (const pr of pullRequests) {
      try {
        // 増分同期の場合、effectiveSince以前のPRはスキップ
        if (effectiveSince && pr.updated_at && pr.updated_at < new Date(effectiveSince)) {
          logger.debug(
            { prNumber: pr.number, updatedAt: pr.updated_at, effectiveSince },
            'PR is older than effectiveSince parameter, skipping'
          );
          continue;
        }

        logger.debug({ prNumber: pr.number }, 'Fetching comments for PR');

        // PR のレビューコメントを取得（ページネーション）
        let page = 1;
        const perPage = 100;

        while (true) {
          const { data: comments } = await octokit.rest.pulls.listReviewComments(
            {
              owner,
              repo,
              pull_number: pr.number,
              per_page: perPage,
              page,
            }
          );

          if (comments.length === 0) {
            break;
          }

          logger.debug(
            { prNumber: pr.number, commentCount: comments.length, page },
            'Fetched comments'
          );

          // 各コメントを保存
          for (const comment of comments) {
            try {
              await upsertComment({
                pull_request_id: pr.id,
                github_id: comment.id,
                author_login: comment.user?.login ?? 'unknown',
                created_at_gh: new Date(comment.created_at),
              });

              totalComments++;
            } catch (error) {
              logger.error(
                { error, commentId: comment.id, prNumber: pr.number },
                'Failed to save comment, continuing...'
              );
            }
          }

          // 100件未満なら最後のページ
          if (comments.length < perPage) {
            break;
          }

          page++;
        }

        totalProcessed++;

        if (totalProcessed % 10 === 0) {
          logger.info(
            { totalProcessed, totalComments },
            'Progress update'
          );
        }
      } catch (error) {
        logger.error(
          { error, prNumber: pr.number },
          'Failed to sync comments for PR, continuing...'
        );
      }
    }

    // ジョブメタデータを更新
    await updateSyncJobMetadata(jobId, {
      totalPRsProcessed: totalProcessed,
      totalComments,
    });

    // ジョブ完了
    await updateSyncJobStatus(jobId, 'completed');

    logger.info(
      { repositoryId, totalProcessed, totalComments, jobId },
      'Pull Request Comments sync completed'
    );
  } catch (error) {
    logger.error(
      { error, repositoryId, jobId },
      'Pull Request Comments sync failed'
    );

    await updateSyncJobStatus(
      jobId,
      'failed',
      error instanceof Error ? error.message : String(error)
    );

    throw error;
  }
}
