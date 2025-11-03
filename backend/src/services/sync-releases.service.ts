/**
 * Releases同期サービス
 *
 * GitHub APIから過去のReleasesを取得してデータベースに保存する。
 * リリース-PR紐付けも自動的に実行する。
 */

import { getOctokitForRepository } from './github-app.service.js';
import { findRepositoryById } from '../models/repository.model.js';
import { upsertRelease } from '../models/release.model.js';
import { linkReleaseToPullRequests } from './release-pr-linker.service.js';
import {
  createSyncJob,
  updateSyncJobStatus,
  updateSyncJobMetadata,
} from '../models/sync-job.model.js';
import { logger } from '../utils/logger.js';

/**
 * Releasesを同期する
 *
 * GitHub APIから全てのReleasesを取得し、データベースに保存する。
 * 各リリースに対してPR紐付けとリードタイム計算を実行する。
 *
 * デフォルトでは過去1年分のみ取得し、API使用量を最適化する。
 *
 * @param repositoryId - リポジトリID
 * @param fetchAll - true の場合、全期間のデータを取得。デフォルトは false（過去1年分のみ）
 * @throws {Error} 同期処理エラー時
 */
export async function syncReleases(
  repositoryId: number,
  fetchAll: boolean = false
): Promise<void> {
  // fetchAll=falseの場合は1年前の日時を計算
  let oneYearAgo: Date | null = null;
  if (!fetchAll) {
    oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    logger.info(
      { oneYearAgo: oneYearAgo.toISOString() },
      'fetchAll=false, defaulting to 1 year ago for releases'
    );
  }
  const jobId = await createSyncJob({
    repository_id: repositoryId,
    job_type: 'releases',
    status: 'running',
  });

  try {
    logger.info(
      { repositoryId, jobId, fetchAll, oneYearAgo: oneYearAgo?.toISOString() },
      'Starting Releases sync'
    );

    await updateSyncJobStatus(jobId, 'running');

    // リポジトリ情報を取得
    const repository = await findRepositoryById(repositoryId);
    if (!repository) {
      throw new Error(`Repository not found: ${repositoryId}`);
    }

    logger.info({ fullName: repository.full_name }, 'Repository found');

    // owner/repoを分割
    const [owner, repo] = repository.full_name.split('/');
    if (!owner || !repo) {
      throw new Error(`Invalid repository full_name: ${repository.full_name}`);
    }

    // Octokitクライアントを取得
    const octokit = await getOctokitForRepository(owner, repo);

    // Releasesを取得（ページネーション）
    let page = 1;
    let totalProcessed = 0;
    const perPage = 100; // GitHub APIの最大値

    while (true) {
      logger.info({ page, perPage }, 'Fetching Releases page');

      // Releasesリストを取得
      const { data: releases } = await octokit.rest.repos.listReleases({
        owner,
        repo,
        per_page: perPage,
        page,
      });

      if (releases.length === 0) {
        logger.info('No more Releases to fetch');
        break;
      }

      logger.info({ count: releases.length, page }, 'Fetched Releases');

      // 各Releaseを処理
      for (const release of releases) {
        try {
          // 1年制限チェック（fetchAll=falseの場合）
          if (oneYearAgo && release.published_at) {
            const publishedDate = new Date(release.published_at);
            if (publishedDate < oneYearAgo) {
              logger.info(
                { tagName: release.tag_name, publishedAt: release.published_at, oneYearAgo: oneYearAgo.toISOString() },
                'Release is older than 1 year, skipping remaining'
              );
              // published_at順で降順なので、ここで終了
              await updateSyncJobMetadata(jobId, {
                totalProcessed,
                lastPage: page,
                stoppedByOneYearLimit: true,
              });
              await updateSyncJobStatus(jobId, 'completed');
              logger.info(
                { repositoryId, totalProcessed, jobId },
                'Releases sync completed (stopped by 1 year limit)'
              );
              return;
            }
          }

          // ReleaseをDBに保存
          const releaseId = await upsertRelease({
            repository_id: repositoryId,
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
            { releaseId, tagName: release.tag_name, draft: release.draft },
            'Release saved'
          );

          // ドラフトでないリリースの場合、PR紐付けを実行
          if (!release.draft && release.published_at) {
            try {
              await linkReleaseToPullRequests(
                releaseId,
                owner,
                repo,
                release.tag_name
              );

              logger.info(
                { releaseId, tagName: release.tag_name },
                'Release-PR linking completed'
              );
            } catch (error) {
              logger.error(
                { error, releaseId, tagName: release.tag_name },
                'Failed to link release to PRs, continuing...'
              );
              // リンクエラーが発生しても次のリリースに進む
            }
          }

          totalProcessed++;

          if (totalProcessed % 10 === 0) {
            logger.info({ totalProcessed, page }, 'Progress update');
          }
        } catch (error) {
          logger.error(
            { error, tagName: release.tag_name },
            'Failed to process release, continuing...'
          );
        }
      }

      // 次のページへ
      page++;

      // レート制限チェック（後で実装）
      // await checkRateLimit(octokit);
    }

    // ジョブメタデータを更新
    await updateSyncJobMetadata(jobId, {
      totalProcessed,
      lastPage: page - 1,
    });

    // ジョブ完了
    await updateSyncJobStatus(jobId, 'completed');

    logger.info(
      { repositoryId, totalProcessed, jobId },
      'Releases sync completed'
    );
  } catch (error) {
    logger.error({ error, repositoryId, jobId }, 'Releases sync failed');

    await updateSyncJobStatus(
      jobId,
      'failed',
      error instanceof Error ? error.message : String(error)
    );

    throw error;
  }
}
