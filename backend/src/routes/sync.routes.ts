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
 * - all: 全期間のデータを取得する場合は true（デフォルト: false、過去1年分のみ）
 *
 * レスポンス:
 * - jobId: BullMQジョブID
 * - message: メッセージ
 */
syncRoutes.post('/pull-requests', async (c) => {
  try {
    const repo = c.req.query('repo');
    const since = c.req.query('since');
    const all = c.req.query('all') === 'true';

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
      fetchAll: all,
    });

    logger.info(
      { jobId: job.id, repositoryId, repo, since, fetchAll: all },
      'Pull Requests sync job added to queue'
    );

    return c.json({
      message: 'Pull Requests sync job started',
      jobId: job.id,
      repository: repo,
      since: since ?? null,
      fetchAll: all,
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
 * - all: 全期間のデータを取得する場合は true（デフォルト: false、過去1年分のみ）
 *
 * レスポンス:
 * - jobId: BullMQジョブID
 * - message: メッセージ
 */
syncRoutes.post('/releases', async (c) => {
  try {
    const repo = c.req.query('repo');
    const all = c.req.query('all') === 'true';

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
      fetchAll: all,
    });

    logger.info(
      { jobId: job.id, repositoryId, repo, fetchAll: all },
      'Releases sync job added to queue'
    );

    return c.json({
      message: 'Releases sync job started',
      jobId: job.id,
      repository: repo,
      fetchAll: all,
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
 * POST /sync/reviews
 *
 * Pull Request Reviews同期ジョブをキューに追加する。
 *
 * クエリパラメータ:
 * - repo: リポジトリのフルネーム（例: microsoft/vscode）
 * - since: 増分同期用の開始日時（ISO 8601形式、オプション）
 * - all: 全期間のデータを取得する場合は true（デフォルト: false、過去1年分のみ）
 *
 * レスポンス:
 * - jobId: BullMQジョブID
 * - message: メッセージ
 */
syncRoutes.post('/reviews', async (c) => {
  try {
    const repo = c.req.query('repo');
    const since = c.req.query('since');
    const all = c.req.query('all') === 'true';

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
      'pull_requests' // reviews専用のjob_typeがないため pull_requests で検索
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
    const job = await syncQueue.add(JOB_NAMES.SYNC_REVIEWS, {
      repositoryId,
      since,
      fetchAll: all,
    });

    logger.info(
      { jobId: job.id, repositoryId, repo, since, fetchAll: all },
      'Reviews sync job added to queue'
    );

    return c.json({
      message: 'Reviews sync job started',
      jobId: job.id,
      repository: repo,
      since: since ?? null,
      fetchAll: all,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to start Reviews sync job');
    return c.json(
      { error: 'Failed to start sync job' },
      500
    );
  }
});

/**
 * POST /sync/comments
 *
 * Pull Request Comments同期ジョブをキューに追加する。
 *
 * クエリパラメータ:
 * - repo: リポジトリのフルネーム（例: microsoft/vscode）
 * - since: 増分同期用の開始日時（ISO 8601形式、オプション）
 * - all: 全期間のデータを取得する場合は true（デフォルト: false、過去1年分のみ）
 *
 * レスポンス:
 * - jobId: BullMQジョブID
 * - message: メッセージ
 */
syncRoutes.post('/comments', async (c) => {
  try {
    const repo = c.req.query('repo');
    const since = c.req.query('since');
    const all = c.req.query('all') === 'true';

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
      'pull_requests' // comments専用のjob_typeがないため pull_requests で検索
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
    const job = await syncQueue.add(JOB_NAMES.SYNC_COMMENTS, {
      repositoryId,
      since,
      fetchAll: all,
    });

    logger.info(
      { jobId: job.id, repositoryId, repo, since, fetchAll: all },
      'Comments sync job added to queue'
    );

    return c.json({
      message: 'Comments sync job started',
      jobId: job.id,
      repository: repo,
      since: since ?? null,
      fetchAll: all,
    });
  } catch (error) {
    logger.error({ error }, 'Failed to start Comments sync job');
    return c.json(
      { error: 'Failed to start sync job' },
      500
    );
  }
});

/**
 * POST /sync/all
 *
 * すべてのデータ（Pull Requests, Releases, Reviews, Comments）の同期ジョブをキューに追加する。
 *
 * クエリパラメータ:
 * - repo: リポジトリのフルネーム（例: microsoft/vscode）
 * - all: 全期間のデータを取得する場合は true（デフォルト: false、過去1年分のみ）
 *
 * レスポンス:
 * - jobIds: BullMQジョブIDの配列
 * - message: メッセージ
 */
syncRoutes.post('/all', async (c) => {
  try {
    const repo = c.req.query('repo');
    const all = c.req.query('all') === 'true';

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
        fetchAll: all,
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
        fetchAll: all,
      });
      jobIds.push(releaseJob.id!);
    }

    // Reviewsジョブを追加
    const reviewsJob = await syncQueue.add(JOB_NAMES.SYNC_REVIEWS, {
      repositoryId,
      fetchAll: all,
    });
    jobIds.push(reviewsJob.id!);

    // Commentsジョブを追加
    const commentsJob = await syncQueue.add(JOB_NAMES.SYNC_COMMENTS, {
      repositoryId,
      fetchAll: all,
    });
    jobIds.push(commentsJob.id!);

    logger.info(
      { jobIds, repositoryId, repo, fetchAll: all },
      'Full sync jobs added to queue'
    );

    return c.json({
      message: 'Full sync jobs started (PRs, Releases, Reviews, Comments)',
      jobIds,
      repository: repo,
      fetchAll: all,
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
