// AI ニュース (Scriptable)
// data/ainews.json を読んで、AI のニュースを見出し＋要約で並べるだけ。データの更新は別の担当が行う。
// 要約は記事ページ本体から抜き出した文。ここでは作らない・書き換えない。
//
// 守ること (xfeed.js と同じ):
// - Scriptable の API に渡す文字は、必ず str() / addText() を通す (null や数値を渡すと実機で落ちる)
// - 行の背景やタグ・飾りは半透明にする。ホーム画面が「色合い調整」「クリア」のとき、
//   iOS は不透明な色をすべて同じ白で塗り、文字が読めなくなるため
// - widget.url は設定しない。開く先は行ごとの url (記事の URL) だけ

const DATA_URL = "https://raw.githubusercontent.com/ruigohk0h-bot/ai-usage-board/main/data/ainews.json";
const REFRESH_MINUTES = 15; // iOS への希望値。実際の更新時刻は iOS が決める
const RETRY_MINUTES = 5; // 取得に失敗したとき
const TITLE = "AI ニュース";
const LINE = 1.25; // 文字サイズに対する1行の高さ
const FLEX = 8; // 長さ指定なしの addSpacer() が最低限とる長さ (pt)

const BG_TOP = "#1d1b1f";
const BG_BOTTOM = "#111013";
const WHITE = "#f5f5f7";
const SAND = "#e6dccd";
const GRAY = "#a5a5ad";
const AMBER = "#f6a54a";

// 画面幅ごとのウィジェットの高さ (pt): [画面幅, 小・中, 大]。行数と行間を決めるためだけに使う
const FRAMES = [[320, 141, 311], [360, 155, 345], [375, 148, 324], [390, 158, 354], [414, 169, 379], [430, 170, 382]];

// rows = 最大件数。titleLines / sumLines = 見出し・要約の最大行数 (入りきらなければ要約から減らす)
// sourceLine = 媒体名を要約の下に1行で出す (大のみ)。中は見出しの右端に小さく出す。小は出さない
const SMALL = { small: true, rows: 3, titleLines: 2, sumLines: 0, pad: 10, side: 12, head: 11, title: 11, summary: 9, source: 8, bar: 3, gap: 6 };
const MEDIUM = { rows: 3, titleLines: 1, sumLines: 2, pad: 8, side: 14, head: 11, title: 11, summary: 9, source: 8, bar: 3, gap: 7 };
const LARGE = { rows: 4, titleLines: 2, sumLines: 3, sourceLine: true, pad: 15, side: 16, head: 14, title: 13, summary: 11, source: 9, bar: 3, gap: 9 };

// ---- 値の防御 ----------------------------------------------------------
// 文字と数値だけを1行の文字列にする。それ以外 (null・オブジェクトなど) は空文字
function str(v) {
  if (typeof v !== "string" && typeof v !== "number") return "";
  return String(v).replace(/\s+/g, " ").trim();
}

function color(hex, alpha) {
  return new Color(hex, alpha === undefined ? 1 : alpha);
}

function addText(stack, value, size, bold, hex) {
  const t = stack.addText(str(value) || "--");
  t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  t.textColor = color(hex);
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.8;
  return t;
}

// 日本語などが生のまま入っていると URL として無効になるため、そこだけエンコードする
function linkOf(v) {
  const s = str(v);
  if (!/^https?:\/\//i.test(s)) return "";
  try {
    return s.replace(/[^\x21-\x7e]+/g, encodeURIComponent);
  } catch (e) {
    return "";
  }
}

function clock(v) {
  const t = new Date(str(v));
  if (isNaN(t.getTime())) return "--:--";
  return ("0" + t.getHours()).slice(-2) + ":" + ("0" + t.getMinutes()).slice(-2);
}

// 文字列のおおよその幅 (pt)。半角は 0.6 文字、それ以外は 1 文字として数える
function textWidth(s, size) {
  let em = 0;
  for (const ch of s) em += ch.charCodeAt(0) < 128 ? 0.6 : 1;
  return Math.ceil(em * size);
}

// ---- データ ------------------------------------------------------------
// 取得できない・形が違うときは null
async function loadFeed() {
  try {
    const req = new Request(DATA_URL + "?t=" + Date.now());
    req.timeoutInterval = 15;
    const data = await req.loadJSON();
    if (!data || !Array.isArray(data.items)) throw new Error("unexpected feed");
    return data;
  } catch (e) {
    console.log("feed: " + String(e));
    return null;
  }
}

function readItems(data) {
  return data.items
    .filter(function (it) { return !!it && typeof it === "object" && str(it.title) !== ""; })
    .map(function (it) {
      return {
        title: str(it.title),
        summary: str(it.summary),
        source: str(it.source),
        url: linkOf(it.url),
      };
    });
}

// ---- 寸法 --------------------------------------------------------------
function frameHeight(family) {
  let f = FRAMES[0]; // 画面幅が分からなければ、必ず収まる一番小さい寸法
  try {
    const s = Device.screenSize();
    const w = Math.min(s.width, s.height);
    for (const row of FRAMES) if (row[0] <= w) f = row;
  } catch (e) {
    // 一番小さい寸法のまま
  }
  return family === "large" ? f[2] : f[1];
}

// ---- 表示 --------------------------------------------------------------
function newWidget(failed) {
  const widget = new ListWidget();
  const g = new LinearGradient();
  g.colors = [color(BG_TOP), color(BG_BOTTOM)];
  g.locations = [0, 1];
  widget.backgroundGradient = g;
  widget.setPadding(0, 0, 0, 0); // 余白は見出しと行が持つ。端を押しても行のリンクが開くように
  widget.refreshAfterDate = new Date(Date.now() + (failed ? RETRY_MINUTES : REFRESH_MINUTES) * 60 * 1000);
  return widget;
}

function addHeader(widget, L, time, stale, hidden) {
  const head = widget.addStack();
  head.layoutHorizontally();
  head.centerAlignContent();
  head.setPadding(L.pad, L.side, 0, L.side);
  addText(head, TITLE, L.head, true, WHITE);
  if (hidden > 0) {
    head.addSpacer(4);
    addText(head, "+" + hidden, L.head - 2, false, GRAY);
  }
  if (stale && !L.small) {
    head.addSpacer(7);
    addText(head, "前回分を表示中", L.source, false, AMBER);
  }
  head.addSpacer();
  addText(head, time, L.head - 1, false, GRAY);

  if (stale && L.small) {
    const note = widget.addStack();
    note.layoutHorizontally();
    note.setPadding(0, L.side, 0, L.side);
    addText(note, "前回分を表示中", L.source, false, AMBER);
    note.addSpacer();
  }
}

// 左に寄せた文。幅は指定せず、空いた幅に合わせて伸び縮みさせる
function addLine(parent, value, size, bold, hex, lines) {
  const line = parent.addStack();
  line.layoutHorizontally();
  const t = addText(line, value, size, bold, hex);
  t.lineLimit = lines;
  if (lines > 1) t.minimumScaleFactor = 1; // 複数行は縮めずに折り返す
  line.addSpacer();
  return t;
}

// 右端の媒体名。幅を決めて先に確保し、長い名前は縮める
function addSourceRight(parent, value, L) {
  const box = parent.addStack();
  box.layoutHorizontally();
  box.size = new Size(Math.min(84, FLEX + textWidth(value, L.source) + 2), 0);
  box.addSpacer();
  addText(box, value, L.source, false, SAND).minimumScaleFactor = 0.6;
}

// 横幅は画面幅から決め打ちしない。実際の枠より広いと、左右がはみ出して切れるため (iPhone Duo で発生)
function addRow(widget, it, L, n, padV) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.setPadding(padV, L.side, padV, L.side);
  row.backgroundColor = color("#ffffff", 0.02); // 文字のない所もタップ範囲にする
  if (it.url) row.url = it.url;

  // 左の細い飾り線 (半透明)
  const bar = row.addStack();
  bar.size = new Size(L.bar, n.titleLines * L.title * LINE);
  bar.backgroundColor = color(AMBER, 0.55);
  bar.cornerRadius = L.bar / 2;
  row.addSpacer(L.gap);

  const body = row.addStack();
  body.layoutVertically();
  if (!L.small && !L.sourceLine && it.source) {
    const top = body.addStack();
    top.layoutHorizontally();
    top.centerAlignContent();
    addLine(top, it.title, L.title, true, WHITE, n.titleLines);
    top.addSpacer(4);
    addSourceRight(top, it.source, L);
  } else {
    addLine(body, it.title, L.title, true, WHITE, n.titleLines);
  }
  if (n.sumLines > 0 && it.summary) {
    body.addSpacer(1);
    addLine(body, it.summary, L.summary, false, GRAY, n.sumLines);
  }
  if (L.sourceLine && it.source) {
    body.addSpacer(2);
    addLine(body, it.source, L.source, false, SAND, 1);
  }
}

function rowHeight(L, n) {
  let h = n.titleLines * L.title * LINE;
  if (n.sumLines > 0) h += 1 + n.sumLines * L.summary * LINE;
  if (L.sourceLine) h += 2 + L.source * LINE;
  return h;
}

function feedWidget(data, family) {
  const all = readItems(data);
  const L = family === "small" ? SMALL : family === "large" ? LARGE : MEDIUM;
  const stale = data.stale === true;
  const headH = L.pad + L.head * LINE + (stale && L.small ? L.source * LINE : 0);
  const room = frameHeight(family) - headH - FLEX; // 行に使える高さ

  // 入りきるまで、見出しの行数 → 要約の行数 → 件数 の順に減らす (要約を残すほうを優先)
  const n = { titleLines: L.titleLines, sumLines: L.sumLines };
  let count = Math.min(L.rows, all.length);
  while (count > 0 && count * rowHeight(L, n) > room) {
    if (n.titleLines > 1) n.titleLines--;
    else if (n.sumLines > 1) n.sumLines--;
    else count--;
  }
  const items = all.slice(0, count);

  const widget = newWidget(false);
  addHeader(widget, L, clock(data.updated_at), stale, all.length - items.length);
  if (items.length === 0) {
    widget.addSpacer();
    addMessage(widget, L, "表示できるニュースがありません");
    widget.addSpacer();
    return widget;
  }
  const spare = room / items.length - rowHeight(L, n);
  const padV = Math.max(0, Math.min(9, Math.floor(spare * 5) / 10)); // 行間も行の余白として持つ
  for (const it of items) addRow(widget, it, L, n, padV);
  widget.addSpacer(); // 余りは下へ
  return widget;
}

function addMessage(widget, L, message) {
  const box = widget.addStack();
  box.layoutHorizontally();
  box.setPadding(0, L.side, 0, L.side);
  addText(box, message, L.small ? 12 : 14, true, WHITE).lineLimit = 3;
  box.addSpacer();
}

function messageWidget(family, message) {
  const L = family === "small" ? SMALL : family === "large" ? LARGE : MEDIUM;
  const widget = newWidget(true);
  addHeader(widget, L, "--:--", false, 0);
  widget.addSpacer();
  addMessage(widget, L, message);
  widget.addSpacer();
  return widget;
}

async function show(widget, family) {
  if (config.runsInWidget) Script.setWidget(widget);
  else if (family === "small") await widget.presentSmall();
  else if (family === "large") await widget.presentLarge();
  else await widget.presentMedium();
}

async function main() {
  const family = str(config.widgetFamily) || "medium"; // アプリ内で実行したときは中サイズで見せる
  const data = await loadFeed();
  let widget;
  try {
    widget = data ? feedWidget(data, family) : messageWidget(family, "ニュースを取得できませんでした");
  } catch (e) {
    console.log("render: " + String(e));
    widget = messageWidget(family, "ニュースを表示できませんでした");
  }
  await show(widget, family);
}

await main();
Script.complete();
