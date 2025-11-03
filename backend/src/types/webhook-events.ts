/**
 * GitHub Webhookイベントの型定義
 *
 * GitHub APIから送信されるWebhookペイロードの構造を定義する。
 * 必要な情報のみを抽出した簡略版。
 */

/**
 * 共通のリポジトリ情報
 */
export interface WebhookRepository {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  owner: {
    login: string;
    id: number;
    type: string;
  };
  default_branch: string;
}

/**
 * Pull Requestイベントペイロード
 */
export interface PullRequestEvent {
  action:
    | 'opened'
    | 'closed'
    | 'reopened'
    | 'edited'
    | 'synchronize'
    | 'assigned'
    | 'unassigned'
    | 'labeled'
    | 'unlabeled';
  number: number;
  pull_request: {
    id: number;
    number: number;
    state: 'open' | 'closed';
    title: string;
    user: {
      login: string;
      id: number;
    };
    created_at: string;
    updated_at: string;
    merged_at: string | null;
    closed_at: string | null;
    merge_commit_sha: string | null;
    draft: boolean;
    merged: boolean;
    additions: number;
    deletions: number;
    changed_files: number;
  };
  repository: WebhookRepository;
}

/**
 * Releaseイベントペイロード
 */
export interface ReleaseEvent {
  action:
    | 'published'
    | 'unpublished'
    | 'created'
    | 'edited'
    | 'deleted'
    | 'prereleased'
    | 'released';
  release: {
    id: number;
    tag_name: string;
    name: string | null;
    target_commitish: string;
    draft: boolean;
    prerelease: boolean;
    created_at: string;
    published_at: string | null;
  };
  repository: WebhookRepository;
}

/**
 * Pull Request Reviewイベントペイロード
 */
export interface PullRequestReviewEvent {
  action: 'submitted' | 'edited' | 'dismissed';
  review: {
    id: number;
    user: {
      login: string;
      id: number;
    };
    state: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED';
    submitted_at: string;
  };
  pull_request: {
    id: number;
    number: number;
    state: 'open' | 'closed';
    title: string;
    user: {
      login: string;
      id: number;
    };
  };
  repository: WebhookRepository;
}

/**
 * Pull Request Review Commentイベントペイロード
 */
export interface PullRequestReviewCommentEvent {
  action: 'created' | 'edited' | 'deleted';
  comment: {
    id: number;
    user: {
      login: string;
      id: number;
    };
    created_at: string;
    updated_at: string;
  };
  pull_request: {
    id: number;
    number: number;
    state: 'open' | 'closed';
    title: string;
  };
  repository: WebhookRepository;
}

/**
 * Webhookイベントの共通構造
 */
export interface WebhookPayload {
  action?: string;
  repository?: WebhookRepository;
  sender?: {
    login: string;
    id: number;
  };
  [key: string]: unknown;
}
