/**
 * ロギングミドルウェア
 *
 * すべてのHTTPリクエスト/レスポンスをログに記録する。
 * リクエストの開始時と終了時にログを出力し、処理時間も記録する。
 */

import { Context, Next } from 'hono';
import { logger } from '../utils/logger.js';

/**
 * リクエストログミドルウェア
 *
 * 各HTTPリクエストの開始時と終了時にログを出力する。
 * レスポンス時間、ステータスコード、エラーの有無を記録する。
 *
 * @param c - Honoコンテキスト
 * @param next - 次のミドルウェア
 */
export const loggerMiddleware = async (c: Context, next: Next) => {
  const start = Date.now();
  const { method, path } = c.req;

  // リクエスト開始ログ
  logger.info({ method, path }, 'Request started');

  try {
    await next();
  } finally {
    // レスポンス完了ログ（エラーがあっても必ず実行）
    const duration = Date.now() - start;
    const status = c.res.status;

    logger.info(
      {
        method,
        path,
        status,
        duration,
      },
      'Request completed'
    );
  }
};
