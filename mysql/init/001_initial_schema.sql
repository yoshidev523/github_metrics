-- GitHub Metrics Database Schema
-- このスキーマは、GitHub Appから取得したデータを保存し、DORA metricsなどを計算するための構造を定義する

SET NAMES utf8mb4;
SET CHARACTER SET utf8mb4;

-- ==============================================================================
-- Organizations テーブル
-- GitHub Organizationの情報を保存
-- ==============================================================================
CREATE TABLE IF NOT EXISTS organizations (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT 'サロゲートキー（内部ID）',
  github_id BIGINT UNIQUE NOT NULL COMMENT 'GitHub API上のorganization ID（一意）',
  login VARCHAR(255) NOT NULL COMMENT 'Organization名（例: microsoft）',
  name VARCHAR(255) COMMENT '表示名',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'レコード作成日時',
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'レコード更新日時',
  INDEX idx_login (login)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
COMMENT='GitHub Organizationマスターテーブル';

-- ==============================================================================
-- Repositories テーブル
-- リポジトリ情報を保存
-- ==============================================================================
CREATE TABLE IF NOT EXISTS repositories (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT 'サロゲートキー（内部ID）',
  organization_id BIGINT NOT NULL COMMENT '所属するorganization ID',
  github_id BIGINT UNIQUE NOT NULL COMMENT 'GitHub API上のrepository ID（一意）',
  name VARCHAR(255) NOT NULL COMMENT 'リポジトリ名（例: vscode）',
  full_name VARCHAR(255) NOT NULL COMMENT 'フルネーム（例: microsoft/vscode）',
  default_branch VARCHAR(255) DEFAULT 'main' COMMENT 'デフォルトブランチ名',
  is_private BOOLEAN DEFAULT FALSE COMMENT 'プライベートリポジトリかどうか',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'レコード作成日時',
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'レコード更新日時',
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  INDEX idx_org_id (organization_id),
  INDEX idx_full_name (full_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
COMMENT='リポジトリマスターテーブル';

-- ==============================================================================
-- Pull Requests テーブル
-- Pull Request情報を保存（DORA metricsのLead Time計算に使用）
-- ==============================================================================
CREATE TABLE IF NOT EXISTS pull_requests (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT 'サロゲートキー（内部ID）',
  repository_id BIGINT NOT NULL COMMENT '所属するリポジトリID',
  github_id BIGINT UNIQUE NOT NULL COMMENT 'GitHub API上のPR ID（一意）',
  number INT NOT NULL COMMENT 'PRナンバー（リポジトリ内で一意）',
  title TEXT COMMENT 'PRタイトル',
  state VARCHAR(50) NOT NULL COMMENT 'ステータス（open/closed/merged）',
  author_login VARCHAR(255) COMMENT 'PR作成者のGitHubユーザー名',
  created_at TIMESTAMP NOT NULL COMMENT 'PR作成日時（GitHub上の作成日時）',
  updated_at TIMESTAMP COMMENT 'PR更新日時',
  merged_at TIMESTAMP COMMENT 'マージ日時（マージされた場合のみ）',
  closed_at TIMESTAMP COMMENT 'クローズ日時',
  first_commit_at TIMESTAMP COMMENT '最初のコミット日時（Lead Time計算用）',
  merge_commit_sha VARCHAR(255) COMMENT 'マージコミットのSHA（リリース-PR紐付けに使用）',
  additions INT DEFAULT 0 COMMENT '追加行数',
  deletions INT DEFAULT 0 COMMENT '削除行数',
  changed_files INT DEFAULT 0 COMMENT '変更ファイル数',
  db_created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'レコード作成日時',
  db_updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'レコード更新日時',
  FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE,
  INDEX idx_repo_id (repository_id),
  INDEX idx_state (state),
  INDEX idx_merged_at (merged_at),
  INDEX idx_author (author_login),
  INDEX idx_merge_commit_sha (merge_commit_sha),
  UNIQUE KEY unique_repo_pr (repository_id, number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
COMMENT='Pull Requestテーブル。Lead Time計算の基礎データ';

-- ==============================================================================
-- Pull Request Reviews テーブル
-- PRレビュー情報を保存（コードレビューメトリクス計算に使用）
-- ==============================================================================
CREATE TABLE IF NOT EXISTS pull_request_reviews (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT 'サロゲートキー（内部ID）',
  pull_request_id BIGINT NOT NULL COMMENT '対象のPR ID',
  github_id BIGINT UNIQUE NOT NULL COMMENT 'GitHub API上のreview ID（一意）',
  reviewer_login VARCHAR(255) NOT NULL COMMENT 'レビュアーのGitHubユーザー名',
  state VARCHAR(50) NOT NULL COMMENT 'レビュー状態（APPROVED/CHANGES_REQUESTED/COMMENTED）',
  submitted_at TIMESTAMP NOT NULL COMMENT 'レビュー提出日時',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'レコード作成日時',
  FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id) ON DELETE CASCADE,
  INDEX idx_pr_id (pull_request_id),
  INDEX idx_reviewer (reviewer_login),
  INDEX idx_state (state)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
COMMENT='PRレビューテーブル。レビュー応答時間や品質メトリクス計算に使用';

-- ==============================================================================
-- Pull Request Comments テーブル
-- PRコメント情報を保存（コラボレーションメトリクス計算に使用）
-- ==============================================================================
CREATE TABLE IF NOT EXISTS pull_request_comments (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT 'サロゲートキー（内部ID）',
  pull_request_id BIGINT NOT NULL COMMENT '対象のPR ID',
  github_id BIGINT UNIQUE NOT NULL COMMENT 'GitHub API上のcomment ID（一意）',
  author_login VARCHAR(255) NOT NULL COMMENT 'コメント投稿者のGitHubユーザー名',
  created_at_gh TIMESTAMP NOT NULL COMMENT 'コメント投稿日時（GitHub上）',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'レコード作成日時',
  FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id) ON DELETE CASCADE,
  INDEX idx_pr_id (pull_request_id),
  INDEX idx_author (author_login)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
COMMENT='PRコメントテーブル。コラボレーション活発度の指標として使用';

-- ==============================================================================
-- Releases テーブル
-- リリース情報を保存（Deployment Frequency計算に使用）
-- ==============================================================================
CREATE TABLE IF NOT EXISTS releases (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT 'サロゲートキー（内部ID）',
  repository_id BIGINT NOT NULL COMMENT '所属するリポジトリID',
  github_id BIGINT UNIQUE NOT NULL COMMENT 'GitHub API上のrelease ID（一意）',
  tag_name VARCHAR(255) NOT NULL COMMENT 'タグ名（例: v1.2.0）',
  name VARCHAR(255) COMMENT 'リリース名',
  target_commitish VARCHAR(255) COMMENT 'リリース対象のブランチまたはコミットSHA',
  draft BOOLEAN DEFAULT FALSE COMMENT 'ドラフトかどうか',
  prerelease BOOLEAN DEFAULT FALSE COMMENT 'プレリリースかどうか',
  published_at TIMESTAMP COMMENT 'リリース公開日時（Deployment Frequency計算に使用）',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'レコード作成日時',
  FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE,
  INDEX idx_repo_id (repository_id),
  INDEX idx_published_at (published_at),
  INDEX idx_tag_name (tag_name),
  UNIQUE KEY unique_repo_tag (repository_id, tag_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
COMMENT='リリーステーブル。Deployment Frequency計算に使用';

-- ==============================================================================
-- Release Pull Requests テーブル
-- リリースとPRの紐付けを管理（複数PR→1リリースに対応）
-- リリース作成時に前回リリースとの差分コミットから含まれるPRを特定して保存
-- ==============================================================================
CREATE TABLE IF NOT EXISTS release_pull_requests (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT 'サロゲートキー（内部ID）',
  release_id BIGINT NOT NULL COMMENT '対象のリリースID',
  pull_request_id BIGINT NOT NULL COMMENT '対象のPR ID',
  lead_time_minutes INT COMMENT 'リードタイム（分）: 最初のコミット→リリース公開',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'レコード作成日時',
  FOREIGN KEY (release_id) REFERENCES releases(id) ON DELETE CASCADE,
  FOREIGN KEY (pull_request_id) REFERENCES pull_requests(id) ON DELETE CASCADE,
  UNIQUE KEY unique_release_pr (release_id, pull_request_id),
  INDEX idx_release (release_id),
  INDEX idx_pr (pull_request_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
COMMENT='リリース-PR紐付けテーブル。Lead Time for Changes計算に使用';

-- ==============================================================================
-- Issues テーブル
-- Issue情報を保存（将来的なChange Failure Rate計算に使用予定）
-- ==============================================================================
CREATE TABLE IF NOT EXISTS issues (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT 'サロゲートキー（内部ID）',
  repository_id BIGINT NOT NULL COMMENT '所属するリポジトリID',
  github_id BIGINT UNIQUE NOT NULL COMMENT 'GitHub API上のissue ID（一意）',
  number INT NOT NULL COMMENT 'Issueナンバー（リポジトリ内で一意）',
  title TEXT COMMENT 'Issueタイトル',
  state VARCHAR(50) NOT NULL COMMENT 'ステータス（open/closed）',
  author_login VARCHAR(255) COMMENT 'Issue作成者のGitHubユーザー名',
  labels JSON COMMENT 'ラベル情報（JSON配列）',
  created_at_gh TIMESTAMP NOT NULL COMMENT 'Issue作成日時（GitHub上）',
  closed_at TIMESTAMP COMMENT 'クローズ日時',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'レコード作成日時',
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'レコード更新日時',
  FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE,
  INDEX idx_repo_id (repository_id),
  INDEX idx_state (state),
  INDEX idx_author (author_login),
  UNIQUE KEY unique_repo_issue (repository_id, number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
COMMENT='Issueテーブル。将来的なインシデント追跡に使用予定';

-- ==============================================================================
-- Webhook Events テーブル
-- 受信したWebhookイベントを記録（監査ログ、デバッグ用）
-- 処理済みフラグで冪等性を保証
-- ==============================================================================
CREATE TABLE IF NOT EXISTS webhook_events (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT 'サロゲートキー（内部ID）',
  event_type VARCHAR(100) NOT NULL COMMENT 'イベントタイプ（pull_request/release/issuesなど）',
  action VARCHAR(100) COMMENT 'アクション（opened/closed/publishedなど）',
  repository_id BIGINT COMMENT '対象リポジトリID（判明している場合）',
  delivery_id VARCHAR(255) COMMENT 'GitHub Webhook配信ID（重複検知用）',
  payload JSON COMMENT 'Webhookペイロード全体（デバッグ用）',
  processed BOOLEAN DEFAULT FALSE COMMENT '処理済みフラグ（冪等性保証用）',
  received_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'Webhook受信日時',
  processed_at TIMESTAMP COMMENT '処理完了日時',
  INDEX idx_event_type (event_type),
  INDEX idx_processed (processed),
  INDEX idx_received_at (received_at),
  INDEX idx_delivery_id (delivery_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
COMMENT='Webhook受信ログテーブル。監査とデバッグ、冪等性保証に使用';

-- ==============================================================================
-- Sync Jobs テーブル
-- GitHub APIを使った同期ジョブの管理（BullMQのジョブ状態を永続化）
-- 過去データ取得や欠損データ補完の進捗管理に使用
-- ==============================================================================
CREATE TABLE IF NOT EXISTS sync_jobs (
  id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT 'サロゲートキー（内部ID）',
  repository_id BIGINT NOT NULL COMMENT '対象リポジトリID',
  job_type VARCHAR(100) NOT NULL COMMENT 'ジョブタイプ（pull_requests/releases/issuesなど）',
  status VARCHAR(50) NOT NULL COMMENT 'ステータス（pending/running/completed/failed）',
  started_at TIMESTAMP COMMENT 'ジョブ開始日時',
  completed_at TIMESTAMP COMMENT 'ジョブ完了日時',
  error_message TEXT COMMENT 'エラーメッセージ（失敗時）',
  metadata JSON COMMENT 'ジョブメタデータ（ページネーション情報など）',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP COMMENT 'レコード作成日時',
  FOREIGN KEY (repository_id) REFERENCES repositories(id) ON DELETE CASCADE,
  INDEX idx_repo_id (repository_id),
  INDEX idx_status (status),
  INDEX idx_job_type (job_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
COMMENT='同期ジョブ管理テーブル。過去データ取得や補完処理の進捗管理';

-- ==============================================================================
-- データ挿入完了ログ
-- ==============================================================================
INSERT INTO webhook_events (event_type, action, processed, payload)
VALUES ('system', 'schema_initialized', TRUE, '{"message": "Initial schema created"}');
