/**
 * GitHub App設定
 *
 * GitHub Appの認証情報を管理する。
 * Private Keyのデコードやバリデーションを行う。
 */

import { env } from './env.js';

/**
 * GitHub App設定オブジェクト
 */
export interface GitHubAppConfig {
  /** GitHub App ID */
  appId: string;
  /** GitHub App Private Key（PEM形式） */
  privateKey: string;
  /** Webhook Secret */
  webhookSecret: string;
}

/**
 * Private KeyをデコードPする
 *
 * 環境変数では改行を含む文字列を扱いにくいため、
 * Base64エンコードされた文字列を想定し、デコードする。
 * デコードできない場合はそのまま返す（既にPEM形式の場合）。
 *
 * @param key - Private Key（Base64またはPEM形式）
 * @returns デコードされたPrivate Key（PEM形式）
 */
function decodePrivateKey(key: string): string {
  // 既にPEM形式の場合（"-----BEGIN"で始まる場合）はそのまま返す
  if (key.startsWith('-----BEGIN')) {
    return key;
  }

  // Base64デコードを試みる
  try {
    return Buffer.from(key, 'base64').toString('utf-8');
  } catch (error) {
    // デコードに失敗した場合はそのまま返す
    return key;
  }
}

/**
 * GitHub App設定を取得する
 *
 * 環境変数からGitHub Appの設定を読み込み、
 * Private Keyのデコードを行って返す。
 *
 * @returns GitHub App設定オブジェクト
 */
export function getGitHubAppConfig(): GitHubAppConfig {
  return {
    appId: env.GITHUB_APP_ID,
    privateKey: decodePrivateKey(env.GITHUB_APP_PRIVATE_KEY),
    webhookSecret: env.GITHUB_WEBHOOK_SECRET,
  };
}
