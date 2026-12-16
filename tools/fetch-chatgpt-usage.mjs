#!/usr/bin/env node
// ChatGPT（Codex）の使用量（5時間枠・週間枠）を取得し、JSON 1行で標準出力する。
//   使い方: node tools/fetch-chatgpt-usage.mjs [--write]
//   --write: data/usage.json の chatgpt_session / chatgpt_weekly も更新する（他の行は変えない）
// 成功: 終了コード 0 / 失敗: 標準エラーに理由、終了コード 1（usage.json は変更しない）
// 前提: codex login でログイン済みであること。使用枠は消費しない。
// トークンは chatgpt.com への Authorization ヘッダーにのみ使い、出力しない。
// 環境変数 CODEX_BIN で codex の実行ファイルを指定できる（PATH が通らない場合用）。

import { readFileSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENDPOINT = 'https://chatgpt.com/backend-api/wham/usage';
const CREDENTIALS = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'auth.json');
const FEED = fileURLToPath(new URL('../data/usage.json', import.meta.url));

// seconds は応答の limit_window_seconds。primary / secondary の並びには頼らない
const WINDOWS = [
  { key: 'five_hour', seconds: 5 * 3600, id: 'chatgpt_session', note: '5時間枠', color: '#10a37f' },
  { key: 'seven_day', seconds: 7 * 86400, id: 'chatgpt_weekly', note: '週間枠', color: '#34d399' },
];

function readTokens() {
  let tokens;
  try {
    tokens = JSON.parse(readFileSync(CREDENTIALS, 'utf8'))?.tokens;
  } catch (e) {
    // JSON.parse のエラー文はファイル内容の断片を含みうるので、種別だけ出す
    throw new Error(`認証ファイルを読めません（${e.code ?? e.name}）`);
  }
  if (typeof tokens?.access_token !== 'string' || !tokens.access_token) {
    throw new Error('認証ファイルに ChatGPT のアクセストークンがありません（codex login が必要）');
  }
  return tokens;
}

async function getUsage() {
  const tokens = readTokens();
  const headers = { Authorization: `Bearer ${tokens.access_token}` };
  if (tokens.account_id) headers['ChatGPT-Account-Id'] = tokens.account_id;
  try {
    return await fetch(ENDPOINT, { headers, redirect: 'error', signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    throw new Error(`通信に失敗しました（${e.cause?.code ?? e.name}）`);
  }
}

// codex app-server に、CLI 自身のトークンを更新させる。戻り値は失敗理由（成功なら null）。
// モデルは呼ばないので使用枠は減らない
function refreshViaCli() {
  return new Promise((resolve) => {
    const bin = process.env.CODEX_BIN || 'codex';
    // Windows の codex は .cmd なので shell 経由でしか起動できない
    const win = process.platform === 'win32';
    const child = spawn(win ? `"${bin}" app-server` : bin, win ? [] : ['app-server'], {
      stdio: ['pipe', 'pipe', 'ignore'], shell: win, windowsHide: true,
    });
    const finish = (reason) => {
      clearTimeout(timer);
      child.stdin.end(); // 入力が閉じると app-server は終了する
      child.stdout.destroy();
      child.unref();
      resolve(reason);
    };
    const timer = setTimeout(() => finish('codex app-server が時間内に応答しません'), 60_000);
    const send = (msg) => child.stdin.write(JSON.stringify(msg) + '\n');
    child.on('error', (e) => finish(`codex を実行できません（${e.code}）`));
    child.on('exit', (code) => finish(`codex app-server が終了コード ${code} で終了`));
    child.stdin.on('error', () => {});

    let buffer = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        let msg;
        try { msg = JSON.parse(line); } catch { continue; }
        if (msg.id !== 1 && msg.id !== 2) continue;
        // エラー本文は出さず、番号だけ残す
        if (msg.error) return finish(`codex app-server のエラー（${msg.error.code}）`);
        if (msg.id === 2) return finish(null);
        send({ method: 'initialized' });
        send({ id: 2, method: 'account/read', params: { refreshToken: true } });
      }
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'ai-usage-board', version: '1.0.0' } } });
  });
}

function pick(body, { key, seconds }) {
  const limits = body?.rate_limit;
  const w = [limits?.primary_window, limits?.secondary_window].find((x) => x?.limit_window_seconds === seconds);
  if (typeof w?.used_percent !== 'number') throw new Error(`応答に ${key} の使用率がありません`);
  return {
    utilization: w.used_percent,
    resets_at: typeof w.reset_at === 'number' ? new Date(w.reset_at * 1000).toISOString() : null,
  };
}

// 既存の行と同じ "2026-12-16T18:07:04+09:00" 形式
function jst(iso) {
  return iso && new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 19) + '+09:00';
}

function writeFeed(usage) {
  const feed = JSON.parse(readFileSync(FEED, 'utf8'));
  const now = jst(usage.fetched_at);
  for (const { key, id, note, color } of WINDOWS) {
    const used = Math.round(usage[key].utilization);
    const row = {
      id, name: 'ChatGPT', note, color,
      used_percent: used, remaining_percent: 100 - used,
      reset_at: jst(usage[key].resets_at), extra: '', checked_at: now,
    };
    const i = feed.services.findIndex((s) => s.id === id);
    if (i >= 0) feed.services[i] = row;
    else feed.services.push(row);
  }
  feed.updated_at = now;
  writeFileSync(FEED, JSON.stringify(feed) + '\n');
}

async function main() {
  let res = await getUsage();
  let refreshError = null;
  if (res.status === 401) {
    refreshError = await refreshViaCli();
    res = await getUsage();
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}${refreshError ? ` / ${refreshError}` : ''}`);
  }
  let body;
  try {
    body = await res.json();
  } catch {
    throw new Error('応答を JSON として読めません');
  }
  const usage = {};
  for (const w of WINDOWS) usage[w.key] = pick(body, w);
  usage.fetched_at = new Date().toISOString();
  if (process.argv.includes('--write')) writeFeed(usage);
  console.log(JSON.stringify(usage));
}

main().catch((e) => {
  console.error(`fetch-chatgpt-usage: ${e.message}`);
  process.exitCode = 1;
});
