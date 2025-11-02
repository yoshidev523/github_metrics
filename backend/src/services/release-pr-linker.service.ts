/**
 * Release-PR紐付けサービス
 *
 * リリースに含まれるPull Requestを特定し、紐付けを行う。
 * Lead Time計算も実行する。
 */

import { logger } from '../utils/logger.js';
import { getOctokitForRepository } from './github-app.service.js';
import { findReleaseById, findPreviousRelease } from '../models/release.model.js';
import {
  findRepositoryById,
} from '../models/repository.model.js';
import {
  findPullRequestById,
  upsertPullRequest,
} from '../models/pull-request.model.js';
import {
  upsertReleasePullRequest,
} from '../models/release-pull-request.model.js';

/**
 * リリースとPull Requestを紐付ける
 *
 * 1. 前回リリースを特定
 * 2. 差分コミットを取得（GitHub API: compare）
 * 3. 各コミットのmerge_commit_shaからPRを逆引き
 * 4. リードタイムを計算して保存
 *
 * @param releaseId - 対象のRelease ID（内部ID）
 * @param owner - リポジトリオーナー名
 * @param repo - リポジトリ名
 * @param tagName - リリースのタグ名
 */
export async function linkReleaseToPullRequests(
  releaseId: number,
  owner: string,
  repo: string,
  tagName: string
): Promise<void> {
  logger.info(
    { release_id: releaseId, tag_name: tagName, repo: `${owner}/${repo}` },
    'Starting release-PR linking'
  );

  try {
    // 1. リリース情報を取得
    const release = await findReleaseById(releaseId);
    if (!release) {
      throw new Error(`Release not found: ${releaseId}`);
    }

    // 2. リポジトリ情報を取得
    const repository = await findRepositoryById(release.repository_id);
    if (!repository) {
      throw new Error(`Repository not found: ${release.repository_id}`);
    }

    // 3. 前回リリースを取得
    const previousRelease = release.published_at
      ? await findPreviousRelease(
          release.repository_id,
          release.published_at
        )
      : null;

    if (!previousRelease) {
      logger.info(
        { release_id: releaseId, tag_name: tagName },
        'No previous release found, skipping comparison'
      );
      // 初回リリースの場合はスキップ（全コミットを比較するのは現実的でない）
      return;
    }

    logger.debug(
      {
        current_tag: tagName,
        previous_tag: previousRelease.tag_name,
      },
      'Comparing releases'
    );

    // 4. GitHub APIで差分コミットを取得
    const octokit = await getOctokitForRepository(owner, repo);
    const { data: comparison } = await octokit.rest.repos.compareCommits({
      owner,
      repo,
      base: previousRelease.tag_name,
      head: tagName,
    });

    logger.info(
      {
        release_id: releaseId,
        commit_count: comparison.commits.length,
      },
      'Retrieved commit comparison'
    );

    // 5. 各コミットからPRを逆引き
    const prIds: number[] = [];
    for (const commit of comparison.commits) {
      try {
        // マージコミットの場合、PR番号がコミットメッセージに含まれることがある
        const prNumber = extractPRNumberFromCommitMessage(commit.commit.message);

        if (prNumber) {
          // PR番号からPRを検索
          const { data: pullRequests } = await octokit.rest.pulls.get({
            owner,
            repo,
            pull_number: prNumber,
          });

          if (pullRequests) {
            // PR情報をDBに保存（存在しない場合）
            const prId = await savePullRequestFromAPI(
              repository.id,
              pullRequests
            );
            prIds.push(prId);

            logger.debug(
              { pr_number: prNumber, pr_id: prId },
              'Found PR from commit message'
            );
          }
        } else {
          // コミットSHAからPRを検索（GitHub API）
          const { data: associatedPRs } =
            await octokit.rest.repos.listPullRequestsAssociatedWithCommit({
              owner,
              repo,
              commit_sha: commit.sha,
            });

          for (const pr of associatedPRs) {
            if (pr.merge_commit_sha === commit.sha || pr.merged_at) {
              // PR情報をDBに保存
              const prId = await savePullRequestFromAPI(repository.id, pr);
              prIds.push(prId);

              logger.debug(
                { pr_number: pr.number, pr_id: prId, commit_sha: commit.sha },
                'Found PR associated with commit'
              );
            }
          }
        }
      } catch (error) {
        logger.warn(
          { error, commit_sha: commit.sha },
          'Failed to find PR for commit'
        );
        // 個別のコミットでエラーが発生しても処理を継続
      }
    }

    // 6. 重複を除去
    const uniquePrIds = [...new Set(prIds)];

    logger.info(
      { release_id: releaseId, pr_count: uniquePrIds.length },
      'Found unique PRs'
    );

    // 7. リリース-PR紐付けとリードタイム計算
    for (const prId of uniquePrIds) {
      try {
        // リードタイムを計算
        const leadTimeMinutes = await calculateLeadTime(prId, releaseId);

        // 紐付けを保存
        await upsertReleasePullRequest({
          release_id: releaseId,
          pull_request_id: prId,
          lead_time_minutes: leadTimeMinutes,
        });

        logger.debug(
          { pr_id: prId, lead_time_minutes: leadTimeMinutes },
          'Saved release-PR link with lead time'
        );
      } catch (error) {
        logger.error(
          { error, pr_id: prId, release_id: releaseId },
          'Failed to save release-PR link'
        );
        // 個別のPRでエラーが発生しても処理を継続
      }
    }

    logger.info(
      {
        release_id: releaseId,
        tag_name: tagName,
        pr_count: uniquePrIds.length,
      },
      'Release-PR linking completed'
    );
  } catch (error) {
    logger.error(
      { error, release_id: releaseId, tag_name: tagName },
      'Failed to link release to pull requests'
    );
    throw error;
  }
}

/**
 * コミットメッセージからPR番号を抽出
 *
 * GitHubのマージコミットは "Merge pull request #123 from ..." の形式
 *
 * @param message - コミットメッセージ
 * @returns PR番号（見つからない場合はnull）
 */
function extractPRNumberFromCommitMessage(message: string): number | null {
  const match = message.match(/Merge pull request #(\d+)/i);
  if (match && match[1]) {
    return parseInt(match[1], 10);
  }

  // スカッシュマージの場合は末尾に (#123) の形式
  const squashMatch = message.match(/\(#(\d+)\)$/);
  if (squashMatch && squashMatch[1]) {
    return parseInt(squashMatch[1], 10);
  }

  return null;
}

/**
 * GitHub APIから取得したPR情報をDBに保存
 *
 * @param repositoryId - リポジトリID
 * @param pr - GitHub APIから取得したPR情報
 * @returns 保存されたPR ID
 */
async function savePullRequestFromAPI(
  repositoryId: number,
  pr: {
    id: number;
    number: number;
    title: string;
    state: string;
    user: { login: string } | null;
    created_at: string;
    updated_at: string;
    merged_at: string | null;
    closed_at: string | null;
    merge_commit_sha: string | null;
    additions?: number;
    deletions?: number;
    changed_files?: number;
  }
): Promise<number> {
  return await upsertPullRequest({
    repository_id: repositoryId,
    github_id: pr.id,
    number: pr.number,
    title: pr.title,
    state: pr.merged_at ? 'merged' : pr.state,
    author_login: pr.user?.login ?? null,
    created_at: new Date(pr.created_at),
    updated_at: new Date(pr.updated_at),
    merged_at: pr.merged_at ? new Date(pr.merged_at) : null,
    closed_at: pr.closed_at ? new Date(pr.closed_at) : null,
    merge_commit_sha: pr.merge_commit_sha,
    additions: pr.additions,
    deletions: pr.deletions,
    changed_files: pr.changed_files,
  });
}

/**
 * リードタイムを計算（分単位）
 *
 * PR作成日時からリリース公開日時までの時間を計算。
 * first_commit_atが存在する場合はそれを使用。
 *
 * @param prId - Pull Request ID
 * @param releaseId - Release ID
 * @returns リードタイム（分）
 */
async function calculateLeadTime(
  prId: number,
  releaseId: number
): Promise<number | null> {
  // PR情報を取得
  const pr = await findPullRequestById(prId);
  if (!pr) {
    logger.warn({ pr_id: prId }, 'PR not found for lead time calculation');
    return null;
  }

  // リリース情報を取得
  const release = await findReleaseById(releaseId);
  if (!release || !release.published_at) {
    logger.warn(
      { release_id: releaseId },
      'Release not found or not published'
    );
    return null;
  }

  // 開始時刻を決定（first_commit_at > created_at）
  const startTime = pr.first_commit_at ?? pr.created_at;
  const endTime = release.published_at;

  // 時間差を分で計算
  const diffMs = endTime.getTime() - startTime.getTime();
  const diffMinutes = Math.floor(diffMs / (1000 * 60));

  return diffMinutes;
}
