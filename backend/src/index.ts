/**
 * アプリケーションエントリポイント
 *
 * サーバーを起動し、環境変数のバリデーションを行う。
 */

import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { errorHandler } from './middleware/error-handler.js';
import { loggerMiddleware } from './middleware/logger-middleware.js';
import { webhookRoutes } from './routes/webhook.routes.js';
import { metricsRoutes } from './routes/metrics.routes.js';
import { syncRoutes } from './routes/sync.routes.js';
import { logger } from './utils/logger.js';

// Sync workerをインポート（インポート時にワーカーが起動する）
import './workers/sync.worker.js';

// ==============================================================================
// 環境変数のバリデーション
// ==============================================================================

/**
 * 必須環境変数のリスト
 * これらが設定されていない場合はアプリケーションを起動しない
 */
const requiredEnvVars = [
  'DATABASE_HOST',
  'DATABASE_NAME',
  'DATABASE_USER',
  'DATABASE_PASSWORD',
  'GITHUB_APP_ID',
  'GITHUB_APP_PRIVATE_KEY',
  'GITHUB_WEBHOOK_SECRET',
] as const;

/**
 * 環境変数の存在確認
 *
 * 必須環境変数が設定されているかチェックし、
 * 不足している場合はエラーを投げる。
 */
function validateEnv(): void {
  const missing: string[] = [];

  for (const envVar of requiredEnvVars) {
    if (!process.env[envVar]) {
      missing.push(envVar);
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}\n` +
        'Please check your .env file and ensure all required variables are set.'
    );
  }
}

// 環境変数のバリデーション
validateEnv();

// ==============================================================================
// Honoアプリケーション設定
// ==============================================================================

/**
 * Honoアプリケーションインスタンスを作成
 */
const app = new Hono();

// グローバルミドルウェア
app.use('*', cors());
app.use('*', loggerMiddleware);

// ==============================================================================
// ルーティング
// ==============================================================================

/**
 * ヘルスチェックエンドポイント
 * コンテナの生存確認やロードバランサーからの監視に使用
 */
app.get('/health', (c) => {
  return c.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});

/**
 * ルートエンドポイント
 * APIの基本情報を返す
 */
app.get('/', (c) => {
  return c.json({
    name: 'GitHub Metrics API',
    version: '1.0.0',
    endpoints: {
      health: '/health',
      webhooks: '/webhooks',
      metrics: '/metrics',
      sync: '/sync',
    },
  });
});

/**
 * Webhookルート
 */
app.route('/webhooks', webhookRoutes);

/**
 * メトリクスルート
 */
app.route('/metrics', metricsRoutes);

/**
 * 同期ルート
 */
app.route('/sync', syncRoutes);

// ==============================================================================
// エラーハンドリング
// ==============================================================================

/**
 * グローバルエラーハンドラー
 * すべての例外を捕捉し、適切なレスポンスに変換
 */
app.onError(errorHandler);

/**
 * 404ハンドラー
 * 存在しないエンドポイントへのアクセスに対応
 */
app.notFound((c) => {
  return c.json(
    {
      error: 'NOT_FOUND',
      message: `Endpoint ${c.req.path} not found`,
    },
    404
  );
});

// ==============================================================================
// サーバー起動
// ==============================================================================

const port = Number(process.env.PORT) || 3000;

const server = serve(
  {
    fetch: app.fetch,
    port,
    hostname: '0.0.0.0', // Docker環境で外部からアクセス可能にする
  },
  (info) => {
    logger.info(
      {
        port: info.port,
        address: info.address,
        family: info.family,
        env: process.env.NODE_ENV || 'development',
      },
      'Server started successfully and listening'
    );

    logger.info('Sync worker is running in the background');
  }
);

// ==============================================================================
// グレースフルシャットダウン
// ==============================================================================

process.on('SIGINT', () => {
  logger.info('Shutting down server...');
  server.close();
  process.exit(0);
});

process.on('SIGTERM', () => {
  logger.info('Shutting down server...');
  server.close((err) => {
    if (err) {
      logger.error({ err }, 'Error during server shutdown');
      process.exit(1);
    }
    process.exit(0);
  });
});
