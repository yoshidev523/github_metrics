/**
 * Releaseイベントハンドラー
 *
 * GitHub Webhookから受信したReleaseイベントを処理し、データベースに保存する。
 * publishedイベントの場合は、リリース-PR紐付けも行う。
 */

import type { ReleaseEvent } from '../types/webhook-events.js';
import { logger } from '../utils/logger.js';
import {
  upsertOrganization,
} from '../models/organization.model.js';
import {
  upsertRepository,
} from '../models/repository.model.js';
import { upsertRelease } from '../models/release.model.js';
import { linkReleaseToPullRequests } from './release-pr-linker.service.js';

/**
 * Releaseイベントを処理する
 *
 * 1. Organization/Repositoryを保存（存在しない場合）
 * 2. Release情報を保存
 * 3. publishedイベントの場合、リリース-PR紐付けを実行
 *
 * @param event - Releaseイベントペイロード
 */
export async function handleReleaseEvent(event: ReleaseEvent): Promise<void> {
  const { action, release, repository } = event;

  logger.info(
    {
      action,
      tag_name: release.tag_name,
      repo: repository.full_name,
    },
    'Handling release event'
  );

  try {
    // 1. Organizationを保存
    const orgId = await upsertOrganization({
      github_id: repository.owner.id,
      login: repository.owner.login,
      name: repository.owner.login,
    });

    logger.debug({ org_id: orgId, login: repository.owner.login }, 'Organization saved');

    // 2. Repositoryを保存
    const repoId = await upsertRepository({
      organization_id: orgId,
      github_id: repository.id,
      name: repository.name,
      full_name: repository.full_name,
      default_branch: repository.default_branch,
      is_private: repository.private,
    });

    logger.debug({ repo_id: repoId, full_name: repository.full_name }, 'Repository saved');

    // 3. Releaseを保存
    const releaseId = await upsertRelease({
      repository_id: repoId,
      github_id: release.id,
      tag_name: release.tag_name,
      name: release.name,
      target_commitish: release.target_commitish,
      draft: release.draft,
      prerelease: release.prerelease,
      published_at: release.published_at
        ? new Date(release.published_at)
        : null,
    });

    logger.info(
      {
        release_id: releaseId,
        tag_name: release.tag_name,
        repo: repository.full_name,
        action,
      },
      'Release saved successfully'
    );

    // 4. publishedイベントかつドラフトでない場合、リリース-PR紐付けを実行
    if (action === 'published' && !release.draft) {
      logger.info(
        { release_id: releaseId, tag_name: release.tag_name },
        'Starting release-PR linking'
      );

      try {
        await linkReleaseToPullRequests(
          releaseId,
          repository.owner.login,
          repository.name,
          release.tag_name
        );

        logger.info(
          { release_id: releaseId, tag_name: release.tag_name },
          'Release-PR linking completed'
        );
      } catch (error) {
        logger.error(
          {
            error,
            release_id: releaseId,
            tag_name: release.tag_name,
          },
          'Failed to link release to pull requests'
        );
        // リリース-PR紐付けに失敗してもリリース自体は保存されている
      }
    }
  } catch (error) {
    logger.error(
      {
        error,
        tag_name: release.tag_name,
        repo: repository.full_name,
        action,
      },
      'Failed to handle release event'
    );
    throw error;
  }
}
