/**
 * 同期ワーカー
 *
 * BullMQキューからジョブを取得し、GitHub API同期処理を実行する。
 * Pull Requests同期とReleases同期を処理する。
 */

import { Worker, Job } from 'bullmq';
import {
  redisConnection,
  JOB_NAMES,
  SyncPullRequestsJobData,
  SyncReleasesJobData,
  SyncReviewsJobData,
  SyncCommentsJobData,
} from '../config/queue.js';
import { syncPullRequests } from '../services/sync-pull-requests.service.js';
import { syncReleases } from '../services/sync-releases.service.js';
import { syncReviews } from '../services/sync-reviews.service.js';
import { syncComments } from '../services/sync-comments.service.js';
import { logger } from '../utils/logger.js';

/**
 * ジョブ処理関数
 *
 * ジョブ名に応じて適切な同期処理を実行する。
 *
 * @param job - BullMQジョブ
 * @throws {Error} 処理エラー時
 */
async function processJob(
  job: Job<
    | SyncPullRequestsJobData
    | SyncReleasesJobData
    | SyncReviewsJobData
    | SyncCommentsJobData
  >
): Promise<void> {
  logger.info(
    { jobId: job.id, jobName: job.name, data: job.data },
    'Processing sync job'
  );

  try {
    switch (job.name) {
      case JOB_NAMES.SYNC_PULL_REQUESTS: {
        const data = job.data as SyncPullRequestsJobData;
        await syncPullRequests(data.repositoryId, data.since, data.fetchAll);
        break;
      }

      case JOB_NAMES.SYNC_RELEASES: {
        const data = job.data as SyncReleasesJobData;
        await syncReleases(data.repositoryId, data.fetchAll);
        break;
      }

      case JOB_NAMES.SYNC_REVIEWS: {
        const data = job.data as SyncReviewsJobData;
        await syncReviews(data.repositoryId, data.since, data.fetchAll);
        break;
      }

      case JOB_NAMES.SYNC_COMMENTS: {
        const data = job.data as SyncCommentsJobData;
        await syncComments(data.repositoryId, data.since, data.fetchAll);
        break;
      }

      default:
        logger.warn({ jobName: job.name }, 'Unknown job type');
        throw new Error(`Unknown job type: ${job.name}`);
    }

    logger.info(
      { jobId: job.id, jobName: job.name },
      'Sync job completed successfully'
    );
  } catch (error) {
    logger.error(
      { error, jobId: job.id, jobName: job.name },
      'Sync job failed'
    );
    throw error; // BullMQに失敗を伝える（リトライ対象になる）
  }
}

/**
 * 同期ワーカーインスタンス
 *
 * github-syncキューからジョブを取得して処理する。
 * 並列実行数は5に制限（GitHub APIレート制限対策）。
 */
export const syncWorker = new Worker('github-sync', processJob, {
  connection: redisConnection,
  concurrency: 5, // 最大5ジョブ同時実行
  limiter: {
    max: 10, // 10ジョブまで
    duration: 60000, // 1分間あたり
  },
});

/**
 * ワーカーイベントハンドラー
 */
syncWorker.on('completed', (job) => {
  logger.info({ jobId: job.id, jobName: job.name }, 'Job completed');
});

syncWorker.on('failed', (job, error) => {
  logger.error(
    { jobId: job?.id, jobName: job?.name, error },
    'Job failed'
  );
});

syncWorker.on('error', (error) => {
  logger.error({ error }, 'Worker error occurred');
});

logger.info('Sync worker started');
