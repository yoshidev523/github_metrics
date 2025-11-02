/**
 * ロガーユーティリティ
 *
 * pinoを使用した構造化ログ出力。
 * 本番環境ではJSON形式、開発環境では読みやすいフォーマットで出力する。
 */

import pino from 'pino';

const isProduction = process.env.NODE_ENV === 'production';
const logLevel = process.env.LOG_LEVEL || 'info';

/**
 * アプリケーション全体で使用するロガーインスタンス
 */
export const logger = pino({
  level: logLevel,
  transport: isProduction
    ? undefined
    : {
        // 開発環境ではpino-prettyで見やすく整形
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
          ignore: 'pid,hostname',
        },
      },
});

/**
 * 子ロガーを作成する
 *
 * 特定のコンポーネントやモジュール用のロガーを作成し、
 * ログにコンテキスト情報（例: service名）を自動付与する。
 *
 * @param bindings - ロガーに付与する追加情報
 * @returns 子ロガーインスタンス
 */
export const createChildLogger = (bindings: Record<string, unknown>) => {
  return logger.child(bindings);
};
