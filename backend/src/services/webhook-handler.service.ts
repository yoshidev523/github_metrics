/**
 * Webhookイベント振り分けサービス
 *
 * GitHub Webhookイベントを受信し、イベントタイプに応じて
 * 適切なハンドラーに振り分ける。
 */

import type { Context } from 'hono';
import { logger } from '../utils/logger.js';
import type {
  WebhookPayload,
  PullRequestEvent,
  ReleaseEvent,
  PullRequestReviewEvent,
  PullRequestReviewCommentEvent,
} from '../types/webhook-events.js';
import { handlePullRequestEvent } from './pull-request-handler.service.js';
import { handleReleaseEvent } from './release-handler.service.js';
import { handlePullRequestReviewEvent } from './pull-request-review-handler.service.js';
import { handlePullRequestReviewCommentEvent } from './pull-request-comment-handler.service.js';

/**
 * Webhookイベントを振り分けて処理する
 *
 * X-GitHub-Eventヘッダーからイベントタイプを判定し、
 * 対応するハンドラーを呼び出す。
 *
 * @param c - Honoコンテキスト
 * @returns 処理結果
 */
export async function handleWebhookEvent(c: Context): Promise<Response> {
  const eventType = c.req.header('x-github-event');
  const payload = c.get('webhookPayload') as WebhookPayload;

  if (!eventType) {
    logger.warn('Missing X-GitHub-Event header');
    return c.json({ error: 'Missing event type' }, 400);
  }

  if (!payload) {
    logger.warn('Missing webhook payload');
    return c.json({ error: 'Missing payload' }, 400);
  }

  logger.info(
    {
      event_type: eventType,
      action: payload.action,
      repo: payload.repository?.full_name,
    },
    'Received webhook event'
  );

  try {
    switch (eventType) {
      case 'pull_request':
        await handlePullRequestEvent(payload as unknown as PullRequestEvent);
        return c.json({ message: 'Pull request event processed' }, 200);

      case 'pull_request_review':
        await handlePullRequestReviewEvent(
          payload as unknown as PullRequestReviewEvent
        );
        return c.json({ message: 'Pull request review event processed' }, 200);

      case 'pull_request_review_comment':
        await handlePullRequestReviewCommentEvent(
          payload as unknown as PullRequestReviewCommentEvent
        );
        return c.json(
          { message: 'Pull request review comment event processed' },
          200
        );

      case 'release':
        await handleReleaseEvent(payload as unknown as ReleaseEvent);
        return c.json({ message: 'Release event processed' }, 200);

      case 'ping':
        logger.info('Received ping event');
        return c.json({ message: 'pong' }, 200);

      default:
        logger.info({ event_type: eventType }, 'Unsupported event type, ignoring');
        return c.json(
          { message: `Event type ${eventType} is not supported` },
          200
        );
    }
  } catch (error) {
    logger.error(
      {
        error,
        event_type: eventType,
        action: payload.action,
      },
      'Failed to process webhook event'
    );

    // エラーが発生してもGitHubに500を返さない（リトライされると重複する）
    // 代わりに202 Acceptedを返して、後でエラーログから調査
    return c.json(
      { message: 'Event received but processing failed' },
      202
    );
  }
}
