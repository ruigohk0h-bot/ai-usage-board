// X ミニフィード (Scriptable)
// data/xfeed.json を読んで、日本のトレンド上位 (最大6件) を並べるだけ。データの更新は別の担当が行う。
// AI の話題は別ウィジェット (ainews.js) に分けた。
//
// 守ること:
// - Scriptable の API に渡す文字は、必ず str() / addText() を通す (null や数値を渡すと実機で落ちる)
// - 行の背景やタグは半透明にする。ホーム画面が「色合い調整」「クリア」のとき、
//   iOS は不透明な色をすべて同じ白で塗り、文字が読めなくなるため
// - widget.url は設定しない。開く先は行ごとの url だけ

const DATA_URL = "https://raw.githubusercontent.com/ruigohk0h-bot/ai-usage-board/main/data/xfeed.json";
const REFRESH_MINUTES = 15; // iOS への希望値。実際の更新時刻は iOS が決める
const RETRY_MINUTES = 5; // 取得に失敗したとき
const TITLE = "X トレンド";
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

// rows = 最大行数。行が少なく高さに余裕があれば、summary は maxLines 行まで使う
// 中サイズはトレンド6件を全部出すため、上の余白・順位の幅・行間を詰めている
const SMALL = { small: true, rows: 3, maxLines: 2, pad: 10, side: 12, head: 11, topic: 12, summary: 9, metric: 8, lead: 18, gap: 5 };
const MEDIUM = { rows: 6, maxLines: 2, pad: 8, side: 14, head: 11, topic: 11, summary: 9, metric: 9, lead: 18, gap: 6 };
const MEDIUM_FEW = { rows: 3, maxLines: 2, pad: 11, side: 14, head: 12, topic: 13, summary: 10, metric: 10, lead: 22, gap: 8 };
const LARGE = { rows: 7, maxLines: 2, pad: 15, side: 16, head: 14, topic: 14, summary: 11, metric: 10, lead: 24, gap: 9 };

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
    .filter(function (it) { return !!it && typeof it === "object" && str(it.topic) !== ""; })
    .map(function (it) {
      return {
        ai: it.kind === "ai",
        rank: str(it.rank),
        topic: str(it.topic),
        summary: str(it.summary),
        metric: str(it.metric),
        url: linkOf(it.url),
      };
    });
}

// 先頭から max 件。並び順 (順位) は変えない
function pickItems(items, max) {
  return items.slice(0, max);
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
    addText(head, "前回分を表示中", L.metric, false, AMBER);
  }
  head.addSpacer();
  addText(head, time, L.head - 1, false, GRAY);

  if (stale && L.small) {
    const note = widget.addStack();
    note.layoutHorizontally();
    note.setPadding(0, L.side, 0, L.side);
    addText(note, "前回分を表示中", L.metric, false, AMBER);
    note.addSpacer();
  }
}

// 左に寄せた1行。幅は指定せず、空いた幅に合わせて伸び縮みさせる
function addLine(parent, value, size, bold, hex) {
  const line = parent.addStack();
  line.layoutHorizontally();
  const t = addText(line, value, size, bold, hex);
  line.addSpacer();
  return t;
}

// 右端の metric。幅を固定して先に確保するので、狭いときは左のトピックと要約が先に縮む
function addMetric(parent, value, L) {
  const box = parent.addStack();
  box.layoutHorizontally();
  box.size = new Size(FLEX + textWidth(value, L.metric) + 2, 0);
  box.addSpacer();
  addText(box, value, L.metric, false, SAND).minimumScaleFactor = 0.5;
}

// 横幅は画面幅から決め打ちしない。実際の枠より広いと、左右がはみ出して切れるため (iPhone Duo で発生)
function addRow(widget, it, L, lines, padV) {
  const row = widget.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.setPadding(padV, L.side, padV, L.side);
  row.backgroundColor = color("#ffffff", 0.02); // 文字のない所もタップ範囲にする
  if (it.url) row.url = it.url;

  const lead = row.addStack();
  lead.layoutHorizontally();
  lead.centerAlignContent();
  lead.size = new Size(L.lead, 0);
  if (it.ai) {
    const tag = lead.addStack();
    tag.setPadding(1, 3, 1, 3);
    tag.backgroundColor = color(AMBER, 0.2);
    tag.cornerRadius = 4;
    addText(tag, "AI", L.summary, true, AMBER);
  } else {
    addText(lead, it.rank || "・", L.topic + 2, true, SAND);
  }
  row.addSpacer(L.gap);

  // 小サイズは幅がないので、metric は単位を省いて summary の行の右端に置く
  const metric = L.small ? it.metric.replace(/\s*(posts|views)$/i, "") : it.metric;
  const body = row.addStack();
  body.layoutVertically();
  addLine(body, it.topic, L.topic, true, WHITE);
  if (!L.small) {
    if (it.summary) addLine(body, it.summary, L.summary, false, GRAY).lineLimit = lines;
    if (metric) addMetric(row, metric, L);
  } else if (it.summary || metric) {
    const sub = body.addStack();
    sub.layoutHorizontally();
    if (it.summary) addLine(sub, it.summary, L.summary, false, GRAY).lineLimit = lines;
    else sub.addSpacer();
    if (metric) addMetric(sub, metric, L);
  }
}

function feedWidget(data, family) {
  const all = readItems(data);
  let L = family === "small" ? SMALL : family === "large" ? LARGE : MEDIUM;
  if (L === MEDIUM && all.length <= MEDIUM_FEW.rows) L = MEDIUM_FEW;

  const stale = data.stale === true;
  const headH = L.pad + L.head * LINE + (stale && L.small ? L.metric * LINE : 0);
  const room = frameHeight(family) - headH - FLEX; // 行に使える高さ
  // summary のない行 (トレンド) は1行分だけで数える。数え過ぎると6件が5件に削られる
  // そのときの行の高さは、左の順位の数字 (topic + 2) で決まる
  const hasSummary = all.some(function (it) { return it.summary !== ""; });
  const rowHeight = function (lines) {
    return (hasSummary ? L.topic + L.summary * lines : L.topic + 2) * LINE;
  };

  const max = Math.max(1, Math.min(L.rows, Math.floor(room / rowHeight(1))));
  const items = pickItems(all, max);
  const widget = newWidget(false);
  addHeader(widget, L, clock(data.updated_at), stale, all.length - items.length);
  if (items.length === 0) {
    widget.addSpacer();
    addMessage(widget, L, "表示できる話題がありません");
    widget.addSpacer();
    return widget;
  }

  let lines = L.maxLines;
  while (lines > 1 && items.length * rowHeight(lines) > room) lines--;
  const spare = room / items.length - rowHeight(lines);
  const padV = Math.max(0, Math.min(9, Math.floor(spare * 5) / 10)); // 行間も行の余白として持つ
  for (const it of items) addRow(widget, it, L, lines, padV);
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
  const L = family === "small" ? SMALL : family === "large" ? LARGE : MEDIUM_FEW;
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
    widget = data ? feedWidget(data, family) : messageWidget(family, "フィードを取得できませんでした");
  } catch (e) {
    console.log("render: " + String(e));
    widget = messageWidget(family, "フィードを表示できませんでした");
  }
  await show(widget, family);
}

await main();
Script.complete();
