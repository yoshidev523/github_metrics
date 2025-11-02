/**
 * Webhookルーティング
 *
 * GitHub Webhookを受信するエンドポイントを定義する。
 * Webhook署名検証ミドルウェアを適用。
 */

import { Hono } from 'hono';
import { webhookVerifyMiddleware } from '../middleware/webhook-verify.js';
import { handleWebhookEvent } from '../services/webhook-handler.service.js';

/**
 * Webhookルーター
 */
export const webhookRoutes = new Hono();

/**
 * POST /webhooks
 *
 * GitHub Webhookを受信する。
 * 署名検証後、イベントハンドラーに処理を委譲する。
 */
webhookRoutes.post('/', webhookVerifyMiddleware, async (c) => {
  return handleWebhookEvent(c);
});
