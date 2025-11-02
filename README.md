# GitHub Metrics - 開発生産性可視化ツール

GitHub Appを使用して複数organizationのリポジトリから開発メトリクスを収集し、Grafanaで可視化するシステム。

## 📊 可視化メトリクス

### DORA Metrics
- **Deployment Frequency（デプロイ頻度）**: リリース作成頻度
- **Lead Time for Changes（変更のリードタイム）**: PR作成→マージ、最初のコミット→リリース公開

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

## 🏗️ アーキテクチャ

```
GitHub Organizations (複数)
    ↓ Webhooks + API
Node.js (Hono) Server
    ↓ 保存
MySQL 8.0
    ↑ クエリ
Grafana
```

### 技術スタック
- **Backend**: Node.js 20+ / Hono / TypeScript
- **Database**: MySQL 8.0
- **Job Queue**: Redis + BullMQ
- **Visualization**: Grafana
- **Container**: Docker Compose

## 🚀 セットアップ

### 前提条件
- Docker & Docker Compose
- GitHub App（作成手順は後述）

### 1. リポジトリのクローン

```bash
git clone <repository-url>
cd github-metrics
```

### 2. 環境変数の設定

```bash
cp .env.example .env
```

`.env`ファイルを編集し、以下の環境変数を設定：

```env
# データベース
DATABASE_PASSWORD=your_secure_password

# GitHub App
GITHUB_APP_ID=your_app_id
GITHUB_APP_PRIVATE_KEY=your_private_key_base64
GITHUB_WEBHOOK_SECRET=your_webhook_secret
```

### 3. Docker Composeで起動

```bash
# 開発環境
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d

# 本番環境
docker compose up -d
```

### 4. 依存関係のインストール

```bash
cd backend
npm install
```

### 5. データベースマイグレーション

```bash
docker compose exec backend npm run migrate
```

### 6. サービスの確認

- **API**: http://localhost:3000
- **Grafana**: http://localhost:3001 (admin/admin)
- **MySQL**: localhost:3306

## 🔧 GitHub Appの作成

1. GitHub Settings → Developer settings → GitHub Apps → New GitHub App
2. 以下の設定を行う：
   - **GitHub App name**: 任意の名前
   - **Homepage URL**: `http://localhost:3000`
   - **Webhook URL**: `http://your-domain/webhooks`
   - **Webhook secret**: ランダムな文字列を生成
   - **Permissions**:
     - Repository permissions:
       - Contents: Read-only
       - Issues: Read-only
       - Pull requests: Read-only
       - Metadata: Read-only
   - **Subscribe to events**:
     - Pull request
     - Pull request review
     - Pull request review comment
     - Issues
     - Release
3. Private Keyをダウンロード
4. Base64エンコード：
   ```bash
   cat private-key.pem | base64 | tr -d '\n'
   ```
5. `.env`に設定

### GitHub Appのインストール

1. 作成したGitHub Appの設定ページ → Install App
2. 対象のOrganizationを選択してインストール
3. すべてのリポジトリ、または特定のリポジトリを選択

## 📁 プロジェクト構造

```
github-metrics/
├── backend/              # Node.js APIサーバー
│   ├── src/
│   │   ├── config/      # 設定ファイル
│   │   ├── middleware/  # Honoミドルウェア
│   │   ├── services/    # ビジネスロジック
│   │   ├── models/      # データベースモデル
│   │   ├── routes/      # APIルーティング
│   │   ├── jobs/        # バックグラウンドジョブ
│   │   └── utils/       # ユーティリティ
│   ├── package.json
│   └── tsconfig.json
├── mysql/
│   └── init/            # 初期SQLスクリプト
├── grafana/
│   └── provisioning/    # Grafana設定
├── docker-compose.yml
└── CLAUDE.md            # 設計ドキュメント
```

## 🔐 セキュリティ

### Webhook署名検証
すべてのWebhookリクエストはHMAC SHA-256署名を検証します。

### GitHub App認証
Installation Access Tokenを使用し、1時間ごとに自動更新します。

### データベース
- 最小権限の原則
- 本番環境ではSSL/TLS接続推奨

## 📈 リリース-PR紐付けロジック

複数PRを含むリリースのLead Time計算方法：

1. リリース作成Webhookを受信
2. 前回リリースとの差分コミットを取得
   ```
   GET /repos/{owner}/{repo}/compare/{prev_tag}...{new_tag}
   ```
3. 各コミットの`merge_commit_sha`からPRを逆引き
4. `release_pull_requests`テーブルに保存
5. リードタイム計算: 最初のコミット時刻 → リリース公開時刻

## 🛠️ 開発

### ローカル開発サーバー

```bash
cd backend
npm run dev
```

### ビルド

```bash
npm run build
```

### リンター・フォーマッター

```bash
npm run lint
npm run format
```

## 📊 Grafanaダッシュボード

初回アクセス時の認証情報：
- **Username**: admin
- **Password**: admin

ダッシュボードは`grafana/provisioning/dashboards/default/`に配置されています。

## 📝 ログ

ログレベルは環境変数`LOG_LEVEL`で設定：
- `debug`: デバッグ情報を含むすべてのログ
- `info`: 通常の動作ログ（デフォルト）
- `warn`: 警告のみ
- `error`: エラーのみ

## 🔄 データ同期

### Webhook（リアルタイム）
GitHubからのイベントを即座に捕捉して保存。

### API同期（バッチ）
過去データの取得や欠損データの補完をBullMQジョブで実行。

## 🐛 トラブルシューティング

### データベース接続エラー
```bash
# コンテナの状態確認
docker compose ps

# ログ確認
docker compose logs mysql
```

### GitHub App認証エラー
- Private Keyが正しくBase64エンコードされているか確認
- App IDが正しいか確認
- Installationが正しく行われているか確認

## 📚 参考資料

- [CLAUDE.md](./CLAUDE.md) - 詳細な設計ドキュメント
- [GitHub Webhooks Documentation](https://docs.github.com/en/webhooks)
- [GitHub Apps Documentation](https://docs.github.com/en/apps)
- [Hono Documentation](https://hono.dev/)

## ⚠️ 実装状況

### ✅ 完了
- プロジェクト基盤（Docker Compose、TypeScript、ESLint）
- データベーススキーマ
- Honoアプリケーション（ミドルウェア、エラーハンドリング）
- 環境変数管理
- GitHub App認証（複数Organization対応）
- Webhook署名検証

### 🚧 未実装（今後の開発予定）
- Webhookイベントハンドラー
- データベースモデル・リポジトリ層
- リリース-PR紐付け処理
- 過去データ同期ジョブ
- メトリクス計算エンジン
- Grafanaダッシュボード

## 📄 ライセンス

MIT
