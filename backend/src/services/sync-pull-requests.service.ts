/**
 * Pull Requests同期サービス
 *
 * GitHub APIから過去のPull Requestsを取得してデータベースに保存する。
 * ページネーション、レート制限対応、エラーハンドリングを実装する。
 */

import { getOctokitForRepository } from './github-app.service.js';
import { findRepositoryById } from '../models/repository.model.js';
import { upsertPullRequest } from '../models/pull-request.model.js';
import {
  createSyncJob,
  updateSyncJobStatus,
  updateSyncJobMetadata,
} from '../models/sync-job.model.js';
import { logger } from '../utils/logger.js';

/**
 * Pull Requestsを同期する
 *
 * GitHub APIから全てのPull Requests（open/closed/merged）を取得し、
 * データベースに保存する。大量のPRがある場合はページネーションで処理する。
 *
 * デフォルトでは過去1年分のみ取得し、API使用量を最適化する。
 *
 * @param repositoryId - リポジトリID
 * @param since - 増分同期用の開始日時（ISO 8601形式）。指定された場合はこちらが優先される
 * @param fetchAll - true の場合、全期間のデータを取得。デフォルトは false（過去1年分のみ）
 * @throws {Error} 同期処理エラー時
 */
export async function syncPullRequests(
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
    job_type: 'pull_requests',
    status: 'running',
  });

  try {
    logger.info(
      { repositoryId, jobId, since, fetchAll, effectiveSince },
      'Starting Pull Requests sync'
    );

    await updateSyncJobStatus(jobId, 'running');

    // リポジトリ情報を取得
    const repository = await findRepositoryById(repositoryId);
    if (!repository) {
      throw new Error(`Repository not found: ${repositoryId}`);
    }

    logger.info(
      { fullName: repository.full_name },
      'Repository found'
    );

    // owner/repoを分割
    const [owner, repo] = repository.full_name.split('/');
    if (!owner || !repo) {
      throw new Error(`Invalid repository full_name: ${repository.full_name}`);
    }

    // Octokitクライアントを取得
    const octokit = await getOctokitForRepository(owner, repo);

    // Pull Requestsを取得（ページネーション）
    let page = 1;
    let totalProcessed = 0;
    const perPage = 100; // GitHub APIの最大値

    while (true) {
      logger.info(
        { page, perPage },
        'Fetching Pull Requests page'
      );

      // Pull Requestsリストを取得
      const { data: pullRequests } = await octokit.rest.pulls.list({
        owner,
        repo,
        state: 'all', // open, closed, mergedすべて取得
        sort: 'updated',
        direction: 'desc',
        per_page: perPage,
        page,
      });

      if (pullRequests.length === 0) {
        logger.info('No more Pull Requests to fetch');
        break;
      }

      logger.info(
        { count: pullRequests.length, page },
        'Fetched Pull Requests'
      );

      // 各PRを処理
      for (const pr of pullRequests) {
        try {
          // 増分同期の場合、effectiveSince以前のPRはスキップ
          if (effectiveSince && new Date(pr.updated_at) < new Date(effectiveSince)) {
            logger.info(
              { prNumber: pr.number, updatedAt: pr.updated_at, effectiveSince },
              'PR is older than effectiveSince parameter, skipping remaining'
            );
            // effectiveSince以降がソート順で降順なので、ここで終了
            await updateSyncJobMetadata(jobId, {
              totalProcessed,
              lastPage: page,
              stoppedBySince: true,
              effectiveSince,
            });
            await updateSyncJobStatus(jobId, 'completed');
            logger.info(
              { repositoryId, totalProcessed, jobId },
              'Pull Requests sync completed (stopped by effectiveSince)'
            );
            return;
          }

          // first_commit_atを取得（最初のコミット時刻）
          let firstCommitAt: Date | null = null;
          if (pr.merged_at) {
            try {
              const { data: commits } = await octokit.rest.pulls.listCommits({
                owner,
                repo,
                pull_number: pr.number,
                per_page: 1, // 最初の1件のみ取得
                page: 1,
              });

              if (commits.length > 0) {
                const firstCommit = commits[0];
                if (firstCommit?.commit?.author?.date) {
                  firstCommitAt = new Date(firstCommit.commit.author.date);
                }
              }
            } catch (error) {
              logger.warn(
                { prNumber: pr.number, error },
                'Failed to fetch first commit for PR'
              );
            }
          }

          // PRをDBに保存
          // 型アサーションを使用（listでは一部のプロパティが含まれない場合があるため）
          const prData: any = pr;
          await upsertPullRequest({
            repository_id: repositoryId,
            github_id: pr.id,
            number: pr.number,
            title: pr.title,
            state: pr.merged_at ? 'merged' : pr.state,
            author_login: pr.user?.login ?? null,
            created_at: new Date(pr.created_at),
            updated_at: pr.updated_at ? new Date(pr.updated_at) : null,
            merged_at: pr.merged_at ? new Date(pr.merged_at) : null,
            closed_at: pr.closed_at ? new Date(pr.closed_at) : null,
            first_commit_at: firstCommitAt,
            merge_commit_sha: pr.merge_commit_sha ?? null,
            additions: prData.additions ?? 0,
            deletions: prData.deletions ?? 0,
            changed_files: prData.changed_files ?? 0,
          });

          totalProcessed++;

          if (totalProcessed % 10 === 0) {
            logger.info(
              { totalProcessed, page },
              'Progress update'
            );
          }
        } catch (error) {
          logger.error(
            { error, prNumber: pr.number },
            'Failed to process PR, continuing...'
          );
        }
      }

      // 次のページへ
      page++;

      // レート制限チェック（後で実装）
      // await checkRateLimit(octokit);
    }

    // ジョブメタデータを更新
    await updateSyncJobMetadata(jobId, {
      totalProcessed,
      lastPage: page - 1,
    });

    // ジョブ完了
    await updateSyncJobStatus(jobId, 'completed');

    logger.info(
      { repositoryId, totalProcessed, jobId },
      'Pull Requests sync completed'
    );
  } catch (error) {
    logger.error(
      { error, repositoryId, jobId },
      'Pull Requests sync failed'
    );

    await updateSyncJobStatus(
      jobId,
      'failed',
      error instanceof Error ? error.message : String(error)
    );

    throw error;
  }
}
