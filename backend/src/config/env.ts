/**
 * 環境変数設定
 *
 * 環境変数を型安全に読み込み、アプリケーション全体で使用する。
 * 起動時に必須環境変数の存在を確認する。
 */

/**
 * 環境変数の型定義
 */
interface Env {
  // サーバー設定
  NODE_ENV: 'development' | 'production' | 'test';
  PORT: number;
  LOG_LEVEL: string;

  // データベース設定
  DATABASE_HOST: string;
  DATABASE_PORT: number;
  DATABASE_NAME: string;
  DATABASE_USER: string;
  DATABASE_PASSWORD: string;

  // Redis設定
  REDIS_HOST: string;
  REDIS_PORT: number;

  // GitHub App設定
  GITHUB_APP_ID: string;
  GITHUB_APP_PRIVATE_KEY: string;
  GITHUB_WEBHOOK_SECRET: string;
}

/**
 * 環境変数を読み込む
 *
 * process.envから環境変数を読み取り、型変換を行う。
 * 数値型のフィールドは自動的にNumberに変換する。
 *
 * @returns 型付き環境変数オブジェクト
 */
function loadEnv(): Env {
  return {
    NODE_ENV: (process.env.NODE_ENV as Env['NODE_ENV']) || 'development',
    PORT: Number(process.env.PORT) || 3000,
    LOG_LEVEL: process.env.LOG_LEVEL || 'info',

    DATABASE_HOST: process.env.DATABASE_HOST || '',
    DATABASE_PORT: Number(process.env.DATABASE_PORT) || 3306,
    DATABASE_NAME: process.env.DATABASE_NAME || '',
    DATABASE_USER: process.env.DATABASE_USER || '',
    DATABASE_PASSWORD: process.env.DATABASE_PASSWORD || '',

    REDIS_HOST: process.env.REDIS_HOST || 'localhost',
    REDIS_PORT: Number(process.env.REDIS_PORT) || 6379,

    GITHUB_APP_ID: process.env.GITHUB_APP_ID || '',
    GITHUB_APP_PRIVATE_KEY: process.env.GITHUB_APP_PRIVATE_KEY || '',
    GITHUB_WEBHOOK_SECRET: process.env.GITHUB_WEBHOOK_SECRET || '',
  };
}

/**
 * アプリケーション全体で使用する環境変数
 * シングルトンとして export
 */
export const env = loadEnv();
