# 次の実装: 過去データ同期機能（バッチ同期）

最終更新: 2025-11-02

## 📋 現状の整理

### ✅ 実装済み
- Webhookによるリアルタイムデータ収集
  - Pull Requestイベント（opened、closed、merged）
  - Releaseイベント（published）
  - リリース-PR紐付けロジック
  - リードタイム計算
- メトリクス計算API
  - Deployment Frequency
  - Lead Time for Changes
- Grafanaダッシュボード

### ❌ 未実装
- GitHub APIによる過去データ同期
- BullMQジョブキュー
- ページネーション処理
- レート制限対応
- 増分同期・リトライ機構

---

## 🎯 過去データ同期機能の必要性

### 1. 初期データ投入
GitHub Appインストール時点より前のデータは、Webhookでは取得できない。
既存プロジェトの過去のメトリクスを分析するには、APIで遡って取得する必要がある。

### 2. Webhook欠損補完
- ネットワーク障害
- サーバーダウンタイム
- GitHub側の一時的な問題

これらでWebhookを逃した場合でも、定期的なAPI同期で補完できる。

### 3. データ完全性の保証
Webhookだけでは100%の信頼性を保証できないため、
定期的なAPI同期で「Single Source of Truth」を維持する。

---

## 🔧 実装する機能

### Phase 1: BullMQジョブキュー基盤 (優先度: 高)

#### 1.1 BullMQ設定
**ファイル**: `/backend/src/config/queue.ts`

```typescript
- Redis接続設定
- ジョブキュー定義（syncQueue）
- ワーカー設定（並列実行数、タイムアウト）
- デッドレターキュー設定
```

**実装内容**:
- Redisクライアント作成
- `syncQueue` キューインスタンス作成
- ジョブオプション設定（リトライ回数、backoff戦略）

#### 1.2 同期ジョブ管理テーブルの活用
**テーブル**: `sync_jobs`（既存）

```sql
- id: 主キー
- repository_id: 対象リポジトリ
- sync_type: 'pull_requests' | 'releases' | 'issues'
- status: 'pending' | 'running' | 'completed' | 'failed'
- started_at: 開始時刻
- completed_at: 完了時刻
- error_message: エラー内容
- metadata: JSON（ページネーション情報など）
```

---

### Phase 2: Pull Requests同期ジョブ (優先度: 高)

#### 2.1 PR同期ワーカー
**ファイル**: `/backend/src/jobs/sync-pull-requests.job.ts`

**処理フロー**:
1. リポジトリIDを受け取る
2. `sync_jobs` テーブルにジョブレコード作成（status: 'running'）
3. GitHub API呼び出し: `GET /repos/{owner}/{repo}/pulls?state=all`
4. ページネーション処理（100件ずつ取得）
5. 各PRをDBに保存（upsertPullRequest）
6. first_commit_atの取得（別APIコール）
7. レート制限チェック（X-RateLimit-Remaining）
8. 完了後、status: 'completed' に更新

**実装内容**:
```typescript
export async function syncPullRequests(repositoryId: number): Promise<void> {
  // 1. ジョブステータス作成
  // 2. リポジトリ情報取得
  // 3. Octokitクライアント取得
  // 4. ページネーションループ
  //    - PRリスト取得
  //    - 各PRの詳細取得（additions, deletions, changed_files）
  //    - first_commit_at取得
  //    - DB保存
  //    - レート制限チェック
  // 5. ジョブ完了処理
}
```

#### 2.2 レート制限対応
**ファイル**: `/backend/src/utils/rate-limit.ts`

```typescript
- レート制限残数チェック
- 残り少ない場合はジョブを一時停止（Delayed Job）
- リセット時刻まで待機
```

**実装内容**:
```typescript
export async function checkRateLimit(octokit: any): Promise<void> {
  const { data } = await octokit.rest.rateLimit.get();
  const remaining = data.rate.remaining;
  const resetAt = new Date(data.rate.reset * 1000);

  if (remaining < 100) {
    const waitMs = resetAt.getTime() - Date.now();
    logger.warn({ remaining, resetAt }, 'Rate limit low, delaying job');
    throw new RateLimitError(waitMs);
  }
}
```

---

### Phase 3: Releases同期ジョブ (優先度: 高)

#### 3.1 Release同期ワーカー
**ファイル**: `/backend/src/jobs/sync-releases.job.ts`

**処理フロー**:
1. リポジトリIDを受け取る
2. GitHub API呼び出し: `GET /repos/{owner}/{repo}/releases`
3. ページネーション処理
4. 各ReleaseをDBに保存
5. **リリース-PR紐付けを実行**（重要！）
6. リードタイム計算

**実装内容**:
```typescript
export async function syncReleases(repositoryId: number): Promise<void> {
  // 1. ジョブステータス作成
  // 2. リポジトリ情報取得
  // 3. Octokitクライアント取得
  // 4. ページネーションループ
  //    - Releaseリスト取得
  //    - DB保存
  //    - linkReleaseToPullRequests() 実行（既存関数）
  // 5. ジョブ完了処理
}
```

#### 3.2 リリース-PR紐付けの最適化
**既存ファイル**: `/backend/src/services/release-pr-linker.service.ts`

**改善点**:
- 過去のリリースは大量にあるため、並列処理を制限
- 既に紐付け済みのリリースはスキップ
- エラーが発生しても次のリリースに進む

---

### Phase 4: 増分同期・定期実行 (優先度: 中)

#### 4.1 増分同期ロジック
**ファイル**: `/backend/src/services/incremental-sync.service.ts`

**処理フロー**:
1. 最後の同期時刻を `sync_jobs` テーブルから取得
2. `since` パラメータで増分取得
   - PRs: `GET /repos/{owner}/{repo}/pulls?state=all&since={lastSyncAt}`
   - Releases: 最新のみをチェック

**実装内容**:
```typescript
export async function incrementalSyncPullRequests(
  repositoryId: number
): Promise<void> {
  // 最後の成功した同期ジョブを取得
  const lastSync = await getLastSuccessfulSync(repositoryId, 'pull_requests');

  if (lastSync) {
    // 増分同期（sinceパラメータ使用）
    await syncPullRequestsSince(repositoryId, lastSync.completed_at);
  } else {
    // 初回は全件同期
    await syncPullRequests(repositoryId);
  }
}
```

#### 4.2 定期実行スケジューラー
**ファイル**: `/backend/src/jobs/scheduler.ts`

```typescript
import { CronJob } from 'cron';

// 毎日午前2時に全リポジトリの増分同期
const dailySyncJob = new CronJob('0 2 * * *', async () => {
  const repos = await findAllRepositories();

  for (const repo of repos) {
    await syncQueue.add('incremental-sync-prs', { repositoryId: repo.id });
    await syncQueue.add('incremental-sync-releases', { repositoryId: repo.id });
  }
});

dailySyncJob.start();
```

---

### Phase 5: 手動同期APIエンドポイント (優先度: 中)

#### 5.1 同期トリガーAPI
**ファイル**: `/backend/src/routes/sync.routes.ts`

**エンドポイント**:
```
POST /sync/pull-requests
POST /sync/releases
POST /sync/all
GET /sync/status/:jobId
```

**実装内容**:
```typescript
// POST /sync/pull-requests?repo=owner/repo
syncRoutes.post('/pull-requests', async (c) => {
  const repo = c.req.query('repo');
  const repository = await findRepositoryByFullName(repo);

  // ジョブをキューに追加
  const job = await syncQueue.add('sync-pull-requests', {
    repositoryId: repository.id,
  });

  return c.json({
    message: 'Pull requests sync job started',
    jobId: job.id,
  });
});

// GET /sync/status/:jobId
syncRoutes.get('/status/:jobId', async (c) => {
  const jobId = c.req.param('jobId');
  const job = await syncQueue.getJob(jobId);

  return c.json({
    jobId: job.id,
    state: await job.getState(),
    progress: job.progress,
    data: job.data,
  });
});
```

---

## 📊 実装優先順位

### 高（まず実装すべき）
1. BullMQ基盤設定
2. Pull Requests同期ジョブ
3. Releases同期ジョブ
4. レート制限対応

### 中（次に実装）
5. 増分同期ロジック
6. 手動同期APIエンドポイント
7. 定期実行スケジューラー

### 低（余裕があれば）
8. 同期進捗の可視化（Grafanaパネル追加）
9. Issues同期（将来的なメトリクス拡張用）

---

## 🛠️ 技術スタック

### 新規追加
- **BullMQ**: ジョブキュー（Redis必須）
- **node-cron** または **BullMQ Repeat Jobs**: 定期実行

### 既存利用
- **@octokit/rest**: GitHub API
- **MySQL**: データ永続化
- **Pino**: ロギング

---

## 📝 実装手順

### Step 1: BullMQ設定
1. `npm install bullmq` 実行
2. `/backend/src/config/queue.ts` 作成
3. Redis接続テスト

### Step 2: Pull Requests同期
1. `/backend/src/jobs/sync-pull-requests.job.ts` 作成
2. ワーカープロセス起動
3. 手動テスト（小規模リポジトリ）

### Step 3: Releases同期
1. `/backend/src/jobs/sync-releases.job.ts` 作成
2. リリース-PR紐付けの統合
3. 手動テスト

### Step 4: 手動同期API
1. `/backend/src/routes/sync.routes.ts` 作成
2. app.tsにルート追加
3. Postmanなどでテスト

### Step 5: 定期実行
1. `/backend/src/jobs/scheduler.ts` 作成
2. index.tsでスケジューラー起動
3. ログで動作確認

---

## ⚠️ 注意事項

### GitHub APIレート制限
- **認証済みリクエスト**: 5,000 requests/hour
- **大規模リポジトリ**: 1,000+ PRsがある場合、複数時間かかる可能性
- **対策**: レート制限チェック、ジョブ分割、優先度付け

### データ整合性
- 同期中にWebhookイベントが来た場合の競合
- **対策**: UPSERT操作、タイムスタンプ比較

### パフォーマンス
- 大量データ取得時のメモリ使用量
- **対策**: ストリーミング処理、バッチサイズ制限

### エラーハンドリング
- GitHub API障害
- ネットワークタイムアウト
- **対策**: 指数バックオフリトライ、デッドレターキュー

---

## 🎯 期待される成果

### 実装完了後
1. **既存リポジトリの過去データを分析可能**
   - GitHub Appインストール前のメトリクス取得
   - 長期トレンド分析

2. **Webhook欠損の自動補完**
   - 定期的なAPI同期でデータ完全性保証
   - 信頼性の高いメトリクス

3. **柔軟なデータ取得**
   - 手動同期トリガー
   - 特定期間の再同期

4. **運用の自動化**
   - 定期実行による自動更新
   - 人手介入の削減

---

## 📚 参考資料

- [GitHub REST API - Pulls](https://docs.github.com/en/rest/pulls/pulls)
- [GitHub REST API - Releases](https://docs.github.com/en/rest/releases/releases)
- [BullMQ Documentation](https://docs.bullmq.io/)
- [GitHub API Rate Limiting](https://docs.github.com/en/rest/rate-limit)

---

## 🔄 次回のセッションで実装開始

このプランに基づいて、次回のセッションで以下を実装します：

1. BullMQ基盤設定
2. Pull Requests同期ジョブ（最優先）
3. 簡単な手動同期APIエンドポイント

これにより、既存プロジェクトの過去データも含めた完全なDORA metricsの可視化が実現します！
