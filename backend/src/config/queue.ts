/**
 * BullMQキュー設定
 *
 * GitHub APIからの過去データ同期ジョブを管理するためのキュー設定。
 * Redisをバックエンドとして使用し、ジョブのリトライ・遅延実行・進捗管理を行う。
 */

import { Queue, QueueOptions } from 'bullmq';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

/**
 * Redis接続設定
 *
 * BullMQが使用するRedis接続オプション。
 * maxRetriesPerRequestをnullにすることでBullMQの推奨設定に従う。
 */
export const redisConnection = {
  host: env.REDIS_HOST,
  port: env.REDIS_PORT,
  maxRetriesPerRequest: null, // BullMQ推奨設定
};

/**
 * デフォルトキューオプション
 *
 * すべてのキューに共通する設定。
 */
const defaultQueueOptions: QueueOptions = {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3, // 失敗時に最大3回リトライ
    backoff: {
      type: 'exponential', // 指数バックオフ
      delay: 2000, // 初回は2秒後、次は4秒後、その次は8秒後
    },
    removeOnComplete: {
      age: 86400, // 完了後24時間保持（デバッグ用）
      count: 100, // 最新100件を保持
    },
    removeOnFail: {
      age: 604800, // 失敗後7日間保持（調査用）
    },
  },
};

/**
 * GitHub同期ジョブキュー
 *
 * Pull Requests、Releases、Issuesなどの同期ジョブを管理する。
 */
export const syncQueue = new Queue('github-sync', defaultQueueOptions);

/**
 * キューイベントハンドラーを設定
 */
syncQueue.on('error', (error) => {
  logger.error({ error }, 'Queue error occurred');
});

logger.info(
  { redis: { host: env.REDIS_HOST, port: env.REDIS_PORT } },
  'BullMQ queue initialized'
);

/**
 * 同期ジョブのデータ型定義
 */
export interface SyncPullRequestsJobData {
  repositoryId: number;
  since?: string; // ISO 8601形式の日時（増分同期用）
  fetchAll?: boolean; // true の場合、全期間のデータを取得。デフォルトは false（過去1年分のみ）
}

export interface SyncReleasesJobData {
  repositoryId: number;
  fetchAll?: boolean; // true の場合、全期間のデータを取得。デフォルトは false（過去1年分のみ）
}

export interface SyncReviewsJobData {
  repositoryId: number;
  since?: string; // ISO 8601形式の日時（増分同期用）
  fetchAll?: boolean; // true の場合、全期間のデータを取得。デフォルトは false（過去1年分のみ）
}

export interface SyncCommentsJobData {
  repositoryId: number;
  since?: string; // ISO 8601形式の日時（増分同期用）
  fetchAll?: boolean; // true の場合、全期間のデータを取得。デフォルトは false（過去1年分のみ）
}

/**
 * ジョブ名の定数定義
 */
export const JOB_NAMES = {
  SYNC_PULL_REQUESTS: 'sync-pull-requests',
  SYNC_RELEASES: 'sync-releases',
  SYNC_REVIEWS: 'sync-reviews',
  SYNC_COMMENTS: 'sync-comments',
} as const;
