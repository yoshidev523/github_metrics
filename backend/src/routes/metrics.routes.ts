/**
 * メトリクスAPIルーティング
 *
 * DORA metricsを計算して返すエンドポイントを定義する。
 */

import { Hono } from 'hono';
import { logger } from '../utils/logger.js';
import {
  calculateDeploymentFrequency,
  calculateLeadTime,
  calculateAllMetrics,
} from '../services/metrics-calculator.service.js';
import { findRepositoryByFullName } from '../models/repository.model.js';

/**
 * メトリクスルーター
 */
export const metricsRoutes = new Hono();

/**
 * GET /metrics/deployment-frequency
 *
 * Deployment Frequency（リリース頻度）を計算する。
 *
 * クエリパラメータ:
 * - repo: リポジトリのフルネーム（例: owner/repo）
 * - start: 開始日時（ISO 8601形式）
 * - end: 終了日時（ISO 8601形式）
 */
metricsRoutes.get('/deployment-frequency', async (c) => {
  const repo = c.req.query('repo');
  const start = c.req.query('start');
  const end = c.req.query('end');

  if (!repo || !start || !end) {
    return c.json(
      {
        error: 'Missing required parameters',
        message: 'repo, start, and end are required',
      },
      400
    );
  }

  try {
    // リポジトリを取得
    const repository = await findRepositoryByFullName(repo);
    if (!repository) {
      return c.json(
        {
          error: 'Repository not found',
          message: `Repository ${repo} not found`,
        },
        404
      );
    }

    // 日時をパース
    const startDate = new Date(start);
    const endDate = new Date(end);

    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
      return c.json(
        {
          error: 'Invalid date format',
          message: 'start and end must be valid ISO 8601 dates',
        },
        400
      );
    }

    // メトリクスを計算
    const metrics = await calculateDeploymentFrequency(
      repository.id,
      startDate,
      endDate
    );

    return c.json({
      repository: repo,
      metrics,
    });
  } catch (error) {
    logger.error({ error, repo, start, end }, 'Failed to calculate deployment frequency');
    return c.json(
      {
        error: 'Failed to calculate metrics',
        message: 'An error occurred while calculating deployment frequency',
      },
      500
    );
  }
});

/**
 * GET /metrics/lead-time
 *
 * Lead Time for Changes（変更のリードタイム）を計算する。
 *
 * クエリパラメータ:
 * - repo: リポジトリのフルネーム（例: owner/repo）
 * - start: 開始日時（ISO 8601形式）
 * - end: 終了日時（ISO 8601形式）
 */
metricsRoutes.get('/lead-time', async (c) => {
  const repo = c.req.query('repo');
  const start = c.req.query('start');
  const end = c.req.query('end');

  if (!repo || !start || !end) {
    return c.json(
      {
        error: 'Missing required parameters',
        message: 'repo, start, and end are required',
      },
      400
    );
  }

  try {
    // リポジトリを取得
    const repository = await findRepositoryByFullName(repo);
    if (!repository) {
      return c.json(
        {
          error: 'Repository not found',
          message: `Repository ${repo} not found`,
        },
        404
      );
    }

    // 日時をパース
    const startDate = new Date(start);
    const endDate = new Date(end);

    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
      return c.json(
        {
          error: 'Invalid date format',
          message: 'start and end must be valid ISO 8601 dates',
        },
        400
      );
    }

    // メトリクスを計算
    const metrics = await calculateLeadTime(repository.id, startDate, endDate);

    return c.json({
      repository: repo,
      metrics,
    });
  } catch (error) {
    logger.error({ error, repo, start, end }, 'Failed to calculate lead time');
    return c.json(
      {
        error: 'Failed to calculate metrics',
        message: 'An error occurred while calculating lead time',
      },
      500
    );
  }
});

/**
 * GET /metrics/all
 *
 * すべてのメトリクス（Deployment Frequency + Lead Time）を計算する。
 *
 * クエリパラメータ:
 * - repo: リポジトリのフルネーム（例: owner/repo）
 * - start: 開始日時（ISO 8601形式）
 * - end: 終了日時（ISO 8601形式）
 */
metricsRoutes.get('/all', async (c) => {
  const repo = c.req.query('repo');
  const start = c.req.query('start');
  const end = c.req.query('end');

  if (!repo || !start || !end) {
    return c.json(
      {
        error: 'Missing required parameters',
        message: 'repo, start, and end are required',
      },
      400
    );
  }

  try {
    // リポジトリを取得
    const repository = await findRepositoryByFullName(repo);
    if (!repository) {
      return c.json(
        {
          error: 'Repository not found',
          message: `Repository ${repo} not found`,
        },
        404
      );
    }

    // 日時をパース
    const startDate = new Date(start);
    const endDate = new Date(end);

    if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
      return c.json(
        {
          error: 'Invalid date format',
          message: 'start and end must be valid ISO 8601 dates',
        },
        400
      );
    }

    // すべてのメトリクスを計算
    const metrics = await calculateAllMetrics(
      repository.id,
      startDate,
      endDate
    );

    return c.json({
      repository: repo,
      metrics,
    });
  } catch (error) {
    logger.error({ error, repo, start, end }, 'Failed to calculate all metrics');
    return c.json(
      {
        error: 'Failed to calculate metrics',
        message: 'An error occurred while calculating metrics',
      },
      500
    );
  }
});
