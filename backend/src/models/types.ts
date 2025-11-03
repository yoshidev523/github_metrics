/**
 * データベースモデルの型定義
 *
 * MySQLのテーブル構造に対応する型を定義する。
 * GitHub APIから取得したデータをこれらの型に変換して保存する。
 */

/**
 * Organization - GitHub組織情報
 */
export interface Organization {
  id: number;
  github_id: number;
  login: string;
  name: string | null;
  created_at: Date;
  updated_at: Date;
}

/**
 * Organization作成時の入力データ
 */
export interface OrganizationInput {
  github_id: number;
  login: string;
  name?: string | null;
}

/**
 * Repository - リポジトリ情報
 */
export interface Repository {
  id: number;
  organization_id: number;
  github_id: number;
  name: string;
  full_name: string;
  default_branch: string;
  is_private: boolean;
  created_at: Date;
  updated_at: Date;
}

/**
 * Repository作成時の入力データ
 */
export interface RepositoryInput {
  organization_id: number;
  github_id: number;
  name: string;
  full_name: string;
  default_branch?: string;
  is_private?: boolean;
}

/**
 * Pull Request - PR情報
 */
export interface PullRequest {
  id: number;
  repository_id: number;
  github_id: number;
  number: number;
  title: string | null;
  state: string;
  author_login: string | null;
  created_at: Date;
  updated_at: Date | null;
  merged_at: Date | null;
  closed_at: Date | null;
  first_commit_at: Date | null;
  merge_commit_sha: string | null;
  additions: number;
  deletions: number;
  changed_files: number;
  db_created_at: Date;
  db_updated_at: Date;
}

/**
 * Pull Request作成時の入力データ
 */
export interface PullRequestInput {
  repository_id: number;
  github_id: number;
  number: number;
  title?: string | null;
  state: string;
  author_login?: string | null;
  created_at: Date;
  updated_at?: Date | null;
  merged_at?: Date | null;
  closed_at?: Date | null;
  first_commit_at?: Date | null;
  merge_commit_sha?: string | null;
  additions?: number;
  deletions?: number;
  changed_files?: number;
}

/**
 * Release - リリース情報
 */
export interface Release {
  id: number;
  repository_id: number;
  github_id: number;
  tag_name: string;
  name: string | null;
  target_commitish: string | null;
  draft: boolean;
  prerelease: boolean;
  published_at: Date | null;
  created_at: Date;
}

/**
 * Release作成時の入力データ
 */
export interface ReleaseInput {
  repository_id: number;
  github_id: number;
  tag_name: string;
  name?: string | null;
  target_commitish?: string | null;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: Date | null;
}

/**
 * Release Pull Request - リリースとPRの紐付け
 */
export interface ReleasePullRequest {
  id: number;
  release_id: number;
  pull_request_id: number;
  lead_time_minutes: number | null;
  created_at: Date;
}

/**
 * Release Pull Request作成時の入力データ
 */
export interface ReleasePullRequestInput {
  release_id: number;
  pull_request_id: number;
  lead_time_minutes?: number | null;
}

/**
 * Sync Job - 同期ジョブ管理
 */
export interface SyncJob {
  id: number;
  repository_id: number;
  job_type: 'pull_requests' | 'releases' | 'issues';
  status: 'pending' | 'running' | 'completed' | 'failed';
  started_at: Date | null;
  completed_at: Date | null;
  error_message: string | null;
  metadata: Record<string, any> | null;
  created_at: Date;
}

/**
 * Sync Job作成時の入力データ
 */
export interface SyncJobInput {
  repository_id: number;
  job_type: 'pull_requests' | 'releases' | 'issues';
  status: 'pending' | 'running' | 'completed' | 'failed';
  started_at?: Date | null;
  completed_at?: Date | null;
  error_message?: string | null;
  metadata?: Record<string, any> | null;
}

/**
 * Pull Request Review - PRレビュー情報
 */
export interface PullRequestReview {
  id: number;
  pull_request_id: number;
  github_id: number;
  reviewer_login: string;
  state: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED';
  submitted_at: Date;
  created_at: Date;
}

/**
 * Pull Request Review作成時の入力データ
 */
export interface PullRequestReviewInput {
  pull_request_id: number;
  github_id: number;
  reviewer_login: string;
  state: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED';
  submitted_at: Date;
}

/**
 * Pull Request Comment - PRコメント情報
 */
export interface PullRequestComment {
  id: number;
  pull_request_id: number;
  github_id: number;
  author_login: string;
  created_at_gh: Date;
  created_at: Date;
}

/**
 * Pull Request Comment作成時の入力データ
 */
export interface PullRequestCommentInput {
  pull_request_id: number;
  github_id: number;
  author_login: string;
  created_at_gh: Date;
}
