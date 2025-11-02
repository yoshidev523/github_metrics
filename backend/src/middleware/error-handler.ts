/**
 * エラーハンドリングミドルウェア
 *
 * アプリケーション全体の例外を捕捉し、適切なHTTPレスポンスに変換する。
 * ログ出力とクライアントへのエラーレスポンスを統一的に処理する。
 */

import { Context } from 'hono';
import { logger } from '../utils/logger.js';

/**
 * カスタムエラーの基底クラス
 */
export class AppError extends Error {
  constructor(
    message: string,
    public statusCode: number = 500,
    public code?: string
  ) {
    super(message);
    this.name = this.constructor.name;
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * GitHub API呼び出しエラー
 */
export class GitHubAPIError extends AppError {
  constructor(
    message: string,
    public endpoint: string,
    statusCode: number = 502
  ) {
    super(message, statusCode, 'GITHUB_API_ERROR');
  }
}

/**
 * データベースエラー
 */
export class DatabaseError extends AppError {
  constructor(message: string) {
    super(message, 500, 'DATABASE_ERROR');
  }
}

/**
 * Webhook検証エラー
 */
export class WebhookVerificationError extends AppError {
  constructor(message: string = 'Webhook signature verification failed') {
    super(message, 401, 'WEBHOOK_VERIFICATION_ERROR');
  }
}

/**
 * エラーハンドラー関数
 *
 * HonoのonErrorハンドラーとして登録し、すべての例外を統一的に処理する。
 * エラーの種類に応じて適切なステータスコードとメッセージを返す。
 *
 * @param err - 発生したエラー
 * @param c - Honoコンテキスト
 * @returns エラーレスポンス
 */
export const errorHandler = (err: Error, c: Context) => {
  // エラーログを出力（本番環境ではスタックトレースを含める）
  if (err instanceof AppError) {
    logger.error(
      {
        error: err.name,
        message: err.message,
        statusCode: err.statusCode,
        code: err.code,
        path: c.req.path,
        method: c.req.method,
      },
      'Application error occurred'
    );

    return c.json(
      {
        error: err.code || 'INTERNAL_ERROR',
        message: err.message,
      },
      err.statusCode as any
    );
  }

  // 予期しないエラー（本番環境では詳細を隠す）
  logger.error(
    {
      error: err.name,
      message: err.message,
      stack: err.stack,
      path: c.req.path,
      method: c.req.method,
    },
    'Unexpected error occurred'
  );

  const isDevelopment = process.env.NODE_ENV === 'development';

  return c.json(
    {
      error: 'INTERNAL_ERROR',
      message: isDevelopment ? err.message : 'An unexpected error occurred',
      ...(isDevelopment && { stack: err.stack }),
    },
    500
  );
};
