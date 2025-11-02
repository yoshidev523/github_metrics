/**
 * 同期APIルート
 *
 * GitHub APIからの過去データ同期を手動でトリガーするエンドポイント。
 * ジョブのステータス確認、履歴確認も提供する。
 */

import { Hono } from 'hono';
import { syncQueue, JOB_NAMES } from '../config/queue.js';
import { findRepositoryByFullName } from '../models/repository.model.js';
import {
  findSyncJobsByRepositoryId,
  findRunningSyncJob,
} from '../models/sync-job.model.js';
import { ensureRepositoryExists } from '../services/repository-registrar.service.js';
import { logger } from '../utils/logger.js';

export const syncRoutes = new Hono();

/**
 * POST /sync/pull-requests
 *
 * Pull Requests同期ジョブをキューに追加する。
 *
 * クエリパラメータ:
 * - repo: リポジトリのフルネーム（例: microsoft/vscode）
 * - since: 増分同期用の開始日時（ISO 8601形式、オプション）
 *
 * レスポンス:
 * - jobId: BullMQジョブID
 * - message: メッセージ
 */
syncRoutes.post('/pull-requests', async (c) => {
  try {
    const repo = c.req.query('repo');
    const since = c.req.query('since');

    if (!repo) {
      return c.json({ error: 'Missing repo parameter' }, 400);
    }

    // リポジトリを取得または登録
    const [owner, repoName] = repo.split('/');
    if (!owner || !repoName) {
      return c.json({ error: 'Invalid repo format. Expected: owner/repo' }, 400);
    }

    let repositoryId: number;
    const repository = await findRepositoryByFullName(repo);
    if (!repository) {
      logger.info({ repo }, 'Repository not found, registering from GitHub API');
      repositoryId = await ensureRepositoryExists(owner, repoName);
    } else {
      repositoryId = repository.id;
    }

    // 既に実行中のジョブがあるかチェック
    const runningJob = await findRunningSyncJob(
      repositoryId,
      'pull_requests'
    );
    if (runningJob) {
      return c.json(
        {
          error: 'Sync job already running',
          jobId: runningJob.id,
          status: runningJob.status,
        },
        409
      );
    }

    // ジョブをキューに追加
    const job = await syncQueue.add(JOB_NAMES.SYNC_PULL_REQUESTS, {
      repositoryId,
      since,
    });

    logger.info(
      { jobId: job.id, repositoryId, repo, since },
      'Pull Requests sync job added to queue'
    );

    return c.json({
      message: 'Pull Requests sync job started',
      jobId: job.id,
      repository: repo,
      since: since ?? null,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to start Pull Requests sync job');
    return c.json(
      { error: 'Failed to start sync job' },
      500
    );
  }
});

/**
 * POST /sync/releases
 *
 * Releases同期ジョブをキューに追加する。
 *
 * クエリパラメータ:
 * - repo: リポジトリのフルネーム（例: microsoft/vscode）
 *
 * レスポンス:
 * - jobId: BullMQジョブID
 * - message: メッセージ
 */
syncRoutes.post('/releases', async (c) => {
  try {
    const repo = c.req.query('repo');

    if (!repo) {
      return c.json({ error: 'Missing repo parameter' }, 400);
    }

    // リポジトリを取得または登録
    const [owner, repoName] = repo.split('/');
    if (!owner || !repoName) {
      return c.json({ error: 'Invalid repo format. Expected: owner/repo' }, 400);
    }

    let repositoryId: number;
    const repository = await findRepositoryByFullName(repo);
    if (!repository) {
      logger.info({ repo }, 'Repository not found, registering from GitHub API');
      repositoryId = await ensureRepositoryExists(owner, repoName);
    } else {
      repositoryId = repository.id;
    }

    // 既に実行中のジョブがあるかチェック
    const runningJob = await findRunningSyncJob(repositoryId, 'releases');
    if (runningJob) {
      return c.json(
        {
          error: 'Sync job already running',
          jobId: runningJob.id,
          status: runningJob.status,
        },
        409
      );
    }

    // ジョブをキューに追加
    const job = await syncQueue.add(JOB_NAMES.SYNC_RELEASES, {
      repositoryId,
    });

    logger.info(
      { jobId: job.id, repositoryId, repo },
      'Releases sync job added to queue'
    );

    return c.json({
      message: 'Releases sync job started',
      jobId: job.id,
      repository: repo,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to start Releases sync job');
    return c.json(
      { error: 'Failed to start sync job' },
      500
    );
  }
});

/**
 * POST /sync/all
 *
 * Pull RequestsとReleasesの両方の同期ジョブをキューに追加する。
 *
 * クエリパラメータ:
 * - repo: リポジトリのフルネーム（例: microsoft/vscode）
 *
 * レスポンス:
 * - jobIds: BullMQジョブIDの配列
 * - message: メッセージ
 */
syncRoutes.post('/all', async (c) => {
  try {
    const repo = c.req.query('repo');

    if (!repo) {
      return c.json({ error: 'Missing repo parameter' }, 400);
    }

    // リポジトリを取得または登録
    const [owner, repoName] = repo.split('/');
    if (!owner || !repoName) {
      return c.json({ error: 'Invalid repo format. Expected: owner/repo' }, 400);
    }

    let repositoryId: number;
    const repository = await findRepositoryByFullName(repo);
    if (!repository) {
      logger.info({ repo }, 'Repository not found, registering from GitHub API');
      repositoryId = await ensureRepositoryExists(owner, repoName);
    } else {
      repositoryId = repository.id;
    }

    const jobIds: string[] = [];

    // Pull Requestsジョブを追加
    const runningPRJob = await findRunningSyncJob(
      repositoryId,
      'pull_requests'
    );
    if (!runningPRJob) {
      const prJob = await syncQueue.add(JOB_NAMES.SYNC_PULL_REQUESTS, {
        repositoryId,
      });
      jobIds.push(prJob.id!);
    }

    // Releasesジョブを追加
    const runningReleaseJob = await findRunningSyncJob(
      repositoryId,
      'releases'
    );
    if (!runningReleaseJob) {
      const releaseJob = await syncQueue.add(JOB_NAMES.SYNC_RELEASES, {
        repositoryId,
      });
      jobIds.push(releaseJob.id!);
    }

    logger.info(
      { jobIds, repositoryId, repo },
      'Full sync jobs added to queue'
    );

    return c.json({
      message: 'Full sync jobs started',
      jobIds,
      repository: repo,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to start full sync jobs');
    return c.json(
      { error: 'Failed to start sync jobs' },
      500
    );
  }
});

/**
 * GET /sync/status/:jobId
 *
 * BullMQジョブのステータスを取得する。
 *
 * パスパラメータ:
 * - jobId: BullMQジョブID
 *
 * レスポンス:
 * - jobId: ジョブID
 * - state: ジョブ状態（waiting/active/completed/failed）
 * - progress: 進捗情報
 * - data: ジョブデータ
 */
syncRoutes.get('/status/:jobId', async (c) => {
  try {
    const jobId = c.req.param('jobId');
    const job = await syncQueue.getJob(jobId);

    if (!job) {
      return c.json({ error: 'Job not found' }, 404);
    }

    const state = await job.getState();

    return c.json({
      jobId: job.id,
      state,
      progress: job.progress,
      data: job.data,
      failedReason: job.failedReason ?? null,
      finishedOn: job.finishedOn ?? null,
      processedOn: job.processedOn ?? null,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get job status');
    return c.json(
      { error: 'Failed to get job status' },
      500
    );
  }
});

/**
 * GET /sync/jobs/:repositoryId
 *
 * リポジトリの同期ジョブ履歴を取得する。
 *
 * パスパラメータ:
 * - repositoryId: リポジトリID（内部ID）
 *
 * クエリパラメータ:
 * - type: ジョブタイプ（pull_requests/releases、オプション）
 * - limit: 取得件数（デフォルト: 20）
 *
 * レスポンス:
 * - jobs: 同期ジョブの配列
 */
syncRoutes.get('/jobs/:repositoryId', async (c) => {
  try {
    const repositoryId = parseInt(c.req.param('repositoryId'), 10);
    const type = c.req.query('type') as
      | 'pull_requests'
      | 'releases'
      | undefined;
    const limit = parseInt(c.req.query('limit') || '20', 10);

    if (isNaN(repositoryId)) {
      return c.json({ error: 'Invalid repository ID' }, 400);
    }

    const jobs = await findSyncJobsByRepositoryId(repositoryId, type, limit);

    return c.json({
      repositoryId,
      jobs,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to get sync jobs');
    return c.json(
      { error: 'Failed to get sync jobs' },
      500
    );
  }
});
