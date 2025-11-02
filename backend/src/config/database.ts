/**
 * データベース接続設定
 *
 * MySQL接続プールを管理し、アプリケーション全体で共有する。
 * 接続プールを使用することで、パフォーマンスを向上させる。
 */

import mysql from 'mysql2/promise';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

/**
 * MySQL接続プール設定
 */
const poolConfig: mysql.PoolOptions = {
  host: env.DATABASE_HOST,
  port: env.DATABASE_PORT,
  database: env.DATABASE_NAME,
  user: env.DATABASE_USER,
  password: env.DATABASE_PASSWORD,
  // 接続プール設定
  connectionLimit: 10, // 最大接続数
  waitForConnections: true, // 接続が空くまで待機
  queueLimit: 0, // キュー制限なし
  // タイムアウト設定
  connectTimeout: 10000, // 10秒
  // 文字エンコーディング
  charset: 'utf8mb4',
  // タイムゾーン設定（UTCを使用）
  timezone: '+00:00',
};

/**
 * MySQLコネクションプール
 * アプリケーション全体で共有するシングルトンインスタンス
 */
export const pool = mysql.createPool(poolConfig);

/**
 * データベース接続をテストする
 *
 * アプリケーション起動時に呼び出し、データベース接続が正常か確認する。
 * 接続できない場合はエラーをスローする。
 *
 * @throws {Error} データベース接続エラー
 */
export async function testDatabaseConnection(): Promise<void> {
  try {
    const connection = await pool.getConnection();
    await connection.ping();
    connection.release();
    logger.info('Database connection established successfully');
  } catch (error) {
    logger.error({ error }, 'Failed to connect to database');
    throw error;
  }
}

/**
 * データベース接続プールを閉じる
 *
 * アプリケーション終了時に呼び出し、すべての接続を適切にクローズする。
 */
export async function closeDatabaseConnection(): Promise<void> {
  try {
    await pool.end();
    logger.info('Database connection pool closed');
  } catch (error) {
    logger.error({ error }, 'Error closing database connection pool');
    throw error;
  }
}
