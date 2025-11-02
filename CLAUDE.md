# GitHub Metrics - 開発生産性可視化ツール

## 📝 プロジェクト概要

GitHub Appを使用して複数organizationのリポジトリから開発メトリクスを収集し、Grafanaで可視化するシステム。
Webhookによるリアルタイムデータ収集と、GitHub APIによる過去データの補完を組み合わせた2段構成。

## 🎯 設計思想

### コアコンセプト
1. **リアルタイム性**: Webhookで即座にイベントを捕捉
2. **データ完全性**: API同期で欠損データを補完
3. **スケーラビリティ**: 複数organization・リポジトリに対応
4. **保守性**: ドキュメント重視、型安全性確保

### アーキテクチャ原則
- **Single Source of Truth**: MySQLをすべてのデータの単一信頼できる情報源とする
- **Idempotency**: 同じWebhookイベントを複数回受信しても結果が同じになるようにする
- **Graceful Degradation**: API制限やエラーが発生しても、取得できるデータは確実に保存する
- **Separation of Concerns**: データ収集・計算・可視化を明確に分離

## 🏗️ システムアーキテクチャ

```
GitHub Organizations (複数)
    ↓ Webhooks + API
Node.js (Hono) Server
    ↓ 保存
MySQL 8.0
    ↑ クエリ
Grafana
```

### コンポーネント構成

#### 1. Webhook Handler
- **責務**: GitHub Webhookの受信、検証、イベント処理
- **実装**: Honoミドルウェア、署名検証、イベントルーティング
- **冪等性**: `github_id`を使用したUPSERT操作

#### 2. GitHub API Client
- **責務**: GitHub APIを使用したデータ取得、認証管理
- **実装**: Octokit、GitHub App認証、レート制限対応
- **複数organization対応**: installationIDベースのトークン取得

#### 3. Sync Service
- **責務**: 過去データの取得、欠損データの補完
- **実装**: BullMQジョブキュー、ページネーション、増分同期
- **エラーハンドリング**: リトライ機構、ジョブステータス管理

#### 4. Release-PR Linker
- **責務**: リリース作成時に含まれるPRを特定し紐付け
- **実装**: 差分コミット取得 → PR逆引き → リードタイム計算
- **複数PR対応**: 1リリースに複数PRを紐付け可能

#### 5. Metrics Calculator
- **責務**: 収集データからDORA metricsなどを計算
- **実装**: 定期バッチ、日次/週次集計テーブル更新
- **柔軟性**: メトリクス定義の追加・変更が容易

## 📊 データモデル

### テーブル設計方針
- **正規化**: 重複データを最小化、JOIN可能な設計
- **インデックス**: 頻繁にクエリされるカラムにINDEX作成
- **タイムスタンプ**: すべてのイベントに時刻情報を保持
- **JSON型**: ラベルや複雑な構造データはJSON型で保存

### 主要エンティティ
- **Organizations**: GitHub organization情報
- **Repositories**: リポジトリ情報
- **Pull Requests**: PR詳細（作成、マージ、レビュー時刻）
- **Releases**: リリース情報（タグ名、公開時刻）
- **Release-PR Link**: リリースとPRの紐付け（リードタイム計算用）
- **Issues**: Issue情報（ラベル、クローズ時刻）
- **Webhook Events**: Webhook受信ログ（監査・デバッグ用）
- **Sync Jobs**: 同期ジョブ管理（ステータス、エラー情報）

### リリース-PR紐付けロジック
```
1. リリース作成Webhookを受信
2. 前回リリースとの差分コミットをGitHub APIで取得
   GET /repos/{owner}/{repo}/compare/{prev_tag}...{new_tag}
3. 各コミットのmerge_commit_shaからPRを逆引き
   - DBのpull_requestsテーブルから検索
   - 見つからなければGitHub API呼び出し
4. release_pull_requestsテーブルに保存
5. リードタイム計算: 最初のコミット時刻 → リリース公開時刻
```

## 🔧 技術スタック

### Backend
- **Node.js 20+**: LTS版を使用
- **Hono**: 高速・軽量なWebフレームワーク
- **TypeScript**: 型安全性確保
- **mysql2**: MySQL接続ライブラリ（Promiseサポート）
- **@octokit/app**: GitHub App認証
- **BullMQ**: ジョブキュー（Redis使用）

### Infrastructure
- **MySQL 8.0**: メインデータストア
- **Redis 7+**: ジョブキュー、キャッシュ
- **Grafana**: 可視化ダッシュボード
- **Docker Compose**: ローカル開発・本番両対応

## 📝 コーディング規約

### ドキュメント方針
1. **CLAUDE.md**: このファイル。設計思想・アーキテクチャを記載
2. **TSDoc**: すべての関数・クラスに記載
3. **SQLコメント**: テーブル・カラム定義にCOMMENT句を使用
4. **インラインコメント**: 複雑なロジックのみ（自明な処理は省略）

### TSDoc記載ルール
```typescript
/**
 * Pull Requestを作成またはデータベースに保存する
 *
 * 既に存在する場合は更新（UPSERT）し、冪等性を保証する。
 *
 * @param repoId - リポジトリID（repositoriesテーブルの主キー）
 * @param prData - GitHub APIから取得したPRデータ
 * @returns 保存されたPRのID
 * @throws {DatabaseError} データベース接続エラー時
 */
async function savePullRequest(repoId: number, prData: PullRequestData): Promise<number> {
  // 実装
}
```

#### 記載内容
- **概要**: 何をする関数か（1行目）
- **詳細**: なぜその処理をするのか、注意点（2行目以降）
- **@param**: パラメータの説明（型だけでなく意味を記載）
- **@returns**: 戻り値の説明
- **@throws**: 投げる例外

### 命名規則
- **ファイル名**: kebab-case（例: `github-app.service.ts`）
- **クラス名**: PascalCase（例: `GitHubAppService`）
- **関数名**: camelCase（例: `linkReleaseToPullRequests`）
- **定数**: UPPER_SNAKE_CASE（例: `MAX_RETRY_COUNT`）
- **型**: PascalCase + 接尾辞（例: `PullRequestData`, `WebhookPayload`）

### ディレクトリ構造原則
- **routes/**: HTTPエンドポイント定義（薄い層、ビジネスロジックは含まない）
- **services/**: ビジネスロジック実装（GitHub API呼び出し、データ処理）
- **models/**: データベースアクセス層（型定義、CRUD操作）
- **middleware/**: 横断的関心事（認証、エラーハンドリング、ログ）
- **jobs/**: バックグラウンドジョブ（BullMQワーカー）
- **utils/**: 汎用ユーティリティ（ロガー、暗号化）
- **config/**: 設定ファイル（DB接続、環境変数）

### エラーハンドリング
```typescript
// カスタムエラークラスを定義
class GitHubAPIError extends Error {
  constructor(
    message: string,
    public statusCode: number,
    public endpoint: string
  ) {
    super(message);
    this.name = 'GitHubAPIError';
  }
}

// ミドルウェアでキャッチして適切なレスポンス
app.onError((err, c) => {
  if (err instanceof GitHubAPIError) {
    logger.error('GitHub API error', { endpoint: err.endpoint, statusCode: err.statusCode });
    return c.json({ error: 'GitHub API request failed' }, 502);
  }
  // その他のエラー処理
});
```

### 環境変数管理
- **.env.example**: 必要な環境変数のテンプレート（コミット）
- **.env**: 実際の値（.gitignoreに追加）
- **検証**: 起動時に必須環境変数の存在をチェック

```typescript
// config/env.ts
const requiredEnvVars = [
  'DATABASE_URL',
  'GITHUB_APP_ID',
  'GITHUB_APP_PRIVATE_KEY',
  'GITHUB_WEBHOOK_SECRET',
] as const;

for (const envVar of requiredEnvVars) {
  if (!process.env[envVar]) {
    throw new Error(`Missing required environment variable: ${envVar}`);
  }
}
```

## 🔐 セキュリティ

### Webhook署名検証
- すべてのWebhookリクエストで`X-Hub-Signature-256`を検証
- HMAC SHA-256を使用した署名検証
- 検証失敗時は401エラーを返す

### GitHub App認証
- Private Keyは環境変数から読み込み（ファイル保存しない）
- Installation Access Tokenは1時間有効（自動更新）
- Organization IDごとにトークンを管理

### データベース
- パスワードは環境変数から読み込み
- 最小権限の原則（必要な権限のみ付与）
- 本番環境ではSSL/TLS接続を使用

## 📈 可視化メトリクス

### DORA Metrics
1. **Deployment Frequency**: リリース作成頻度
2. **Lead Time for Changes**: 最初のコミット → リリース公開

#### 将来実装予定
3. **Change Failure Rate**: Hotfix/Revert PR比率
4. **Time to Restore Service**: Incident Issueの解決時間

### 開発生産性
- PR作成数/開発者
- コミット数/開発者
- レビュー参加率
- PRマージまでの平均時間

### コードレビュー
- レビュー応答時間
- レビューコメント数/PR
- 承認までの時間
- レビュアー数/PR

## 🚀 デプロイメント

### ローカル開発
```bash
# .envファイル作成
cp .env.example .env

# Docker Compose起動
docker compose up -d

# マイグレーション実行
docker compose exec backend npm run migrate

# 開発サーバー起動（ホットリロード）
docker compose exec backend npm run dev
```

### 本番環境
- Nginxでリバースプロキシ、SSL終端
- 環境変数で本番設定を注入
- ヘルスチェックエンドポイント監視

## 🔄 開発フロー

1. **設計変更時**: CLAUDE.mdを最初に更新
2. **実装**: TSDoc・SQLコメントを書きながら実装
3. **差異発生時**: CLAUDE.mdを実装に合わせて更新
4. **レビュー**: CLAUDE.mdと実装の整合性を確認

## 📚 参考資料

- [GitHub Webhooks Documentation](https://docs.github.com/en/webhooks)
- [GitHub Apps Documentation](https://docs.github.com/en/apps)
- [Hono Documentation](https://hono.dev/)
- [DORA Metrics](https://cloud.google.com/blog/products/devops-sre/using-the-four-keys-to-measure-your-devops-performance)
