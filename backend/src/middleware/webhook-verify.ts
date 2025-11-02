/**
 * Webhook署名検証ミドルウェア
 *
 * GitHubから送信されるWebhookの署名を検証し、
 * 不正なリクエストを拒否する。HMAC SHA-256を使用。
 */

import { createHmac, timingSafeEqual } from 'crypto';
import { Context, Next } from 'hono';
import { getGitHubAppConfig } from '../config/github-app.js';
import { WebhookVerificationError } from '../middleware/error-handler.js';
import { logger } from '../utils/logger.js';

/**
 * Webhook署名を検証する
 *
 * GitHubがWebhookペイロードに付与する署名（X-Hub-Signature-256）を検証する。
 * 署名はペイロード全体のHMAC SHA-256ハッシュ値。
 * タイミング攻撃を防ぐため、timingSafeEqualを使用して比較する。
 *
 * @param payload - Webhookペイロード（文字列）
 * @param signature - GitHubから送信された署名
 * @param secret - Webhook Secret
 * @returns 署名が正しければtrue
 */
function verifySignature(payload: string, signature: string, secret: string): boolean {
  if (!signature) {
    return false;
  }

  // 署名は "sha256=" のプレフィックス付きで送られてくる
  const signatureBuffer = Buffer.from(signature.replace('sha256=', ''), 'hex');

  // ペイロードからHMAC SHA-256を計算
  const hmac = createHmac('sha256', secret);
  hmac.update(payload, 'utf-8');
  const calculatedSignature = hmac.digest();

  // タイミング攻撃を防ぐため、timingSafeEqualを使用
  // 長さが異なる場合は比較できないため、長さチェックを先に行う
  if (signatureBuffer.length !== calculatedSignature.length) {
    return false;
  }

  return timingSafeEqual(signatureBuffer, calculatedSignature);
}

/**
 * Webhook署名検証ミドルウェア
 *
 * Webhookエンドポイントに適用し、GitHubからの正当なリクエストのみを許可する。
 * 署名検証に失敗した場合は401エラーを返す。
 *
 * @param c - Honoコンテキスト
 * @param next - 次のミドルウェア
 * @throws {WebhookVerificationError} 署名検証エラー
 */
export const webhookVerifyMiddleware = async (c: Context, next: Next) => {
  const signature = c.req.header('X-Hub-Signature-256');

  if (!signature) {
    logger.warn('Webhook request missing signature header');
    throw new WebhookVerificationError('Missing X-Hub-Signature-256 header');
  }

  // リクエストボディを取得（文字列として）
  const payload = await c.req.text();

  // 署名検証
  const config = getGitHubAppConfig();
  const isValid = verifySignature(payload, signature, config.webhookSecret);

  if (!isValid) {
    logger.warn(
      {
        signature,
        path: c.req.path,
      },
      'Webhook signature verification failed'
    );
    throw new WebhookVerificationError();
  }

  // 検証成功 - ペイロードをJSONとしてパースしてコンテキストに保存
  try {
    const jsonPayload = JSON.parse(payload);
    // HonoのコンテキストにペイロードをMセット（後続のハンドラーで使用）
    c.set('webhookPayload', jsonPayload);
    c.set('webhookEvent', c.req.header('X-GitHub-Event') || 'unknown');
  } catch (error) {
    logger.error({ error }, 'Failed to parse webhook payload');
    throw new WebhookVerificationError('Invalid JSON payload');
  }

  await next();
};
