# ai-usage-board

AIサービスの使用量（残り%とリセット時刻）を、スマホのホーム画面ウィジェットで一目で見るための公開フィード。

## 仕組み

「取る場所」と「見せる場所」を分けている。

- **取る場所**: 数値の取得はClaude側で行う。各サービスの使用量を確認し、結果だけを `data/usage.json` に書き込む。
- **見せる場所**: iPhoneの Scriptable ウィジェットは `data/usage.json` を読んで表示するだけ。ウィジェット側はどのサービスにもログインしないので、ログイン画面で止まる問題が起きない。

## 構成

- `data/usage.json` — 最新の使用量スナップショット（残り%、リセット日時、更新時刻）
- `scriptable/ai-rate-limit.js` — Scriptable用ウィジェットスクリプト
- `index.html` — 詳細ボード（ブラウザで開く版。GitHub Pages有効化後に公開される）

## 対象サービス

- Muse: 週間枠（残り% / リセット）
- Claude (Team): セッション枠・週間枠（残り% / リセット）
- ChatGPT (Plus): Codex の5時間枠・週間枠（残り% / リセット）

## ウィジェットの入れ方（iPhone）

1. App Storeで「Scriptable」を入れる
2. Scriptableで新規スクリプトを作り、`scriptable/ai-rate-limit.js` の中身を貼る
3. ホーム画面にScriptableウィジェット（中サイズ）を追加し、作ったスクリプトを選ぶ

## 更新

`data/usage.json` はClaudeが使用量確認のたびに更新する。Claude (Team) 分は、VM側のClaude Code CLIログインが済むと自動取得に切り替わる。

ChatGPT 分は、`codex login` 済みのPCで `node tools/fetch-chatgpt-usage.mjs --write` を実行すると、`data/usage.json` の2行が更新される（commit と push は別途）。
