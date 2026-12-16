// あなたの番ですボード (Scriptable)
// 「MUSEが人間の判断・承認を待っているもの」だけを表示する。
// データ取得はClaude側で行い、このウィジェットは結果のJSONを表示するだけ。
// データ: https://raw.githubusercontent.com/ruigohk0h-bot/ai-usage-board/main/data/attention.json
//
// item の形式:
// { "id": "一意なID", "source_label": "承認", "title": "何が待っているか",
//   "since": "2026-12-16T01:00:00+09:00", "level": "normal" | "urgent" }
//
// デザイン: 使用量ボード (ai-rate-limit.js / #17171c) と同系のウォームチャコールを地に、
// 壁紙の暖色オレンジをアンバーの差し色として使う。至急はレッド、待ちなしは落ち着いたミント。
// 外部アセットは使わず、装飾は DrawContext で描く。

const DATA_URL = "https://raw.githubusercontent.com/ruigohk0h-bot/ai-usage-board/main/data/attention.json";
const CACHE_NAME = "attention-board-cache.json";

const FAMILY = config.widgetFamily || "systemMedium";
const LARGE = FAMILY === "systemLarge";

// ---- パレット ----------------------------------------------------------
const C = {
  bgTop: "#1d1b1f",
  bgBottom: "#111013",
  text: "#f5f5f7",
  sub: "#b4b4bb",
  muted: "#85858d",
  card: "#ffffff",       // alpha は使う側で指定
  amber: "#f6a54a",
  red: "#ff5d52",
  mint: "#7fd6ac",
};
const col = (hex, a) => new Color(hex, a === undefined ? 1 : a);

// ---- 時刻 --------------------------------------------------------------
const pad2 = (n) => String(n).padStart(2, "0");

function parseTime(iso) {
  const t = new Date(iso).getTime();
  return isNaN(t) ? null : t;
}

function agoText(iso) {
  const t = parseTime(iso);
  if (t === null) return "";
  const mins = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// ---- ラベル (データは日本語のまま、表示だけ英語に読み替える) ------------
const LABELS = {
  "承認": "APPROVAL",
  "承認待ち": "APPROVAL",
  "判断": "DECISION",
  "判断待ち": "DECISION",
  "確認": "REVIEW",
  "確認待ち": "REVIEW",
  "レビュー": "REVIEW",
  "返信": "REPLY",
  "返信待ち": "REPLY",
  "回答": "ANSWER",
  "回答待ち": "ANSWER",
  "入力": "INPUT",
  "入力待ち": "INPUT",
  "支払い": "PAYMENT",
  "支払": "PAYMENT",
  "ログイン": "LOGIN",
  "投稿承認": "POST",
  "至急": "URGENT",
  "Threads承認": "THREADS",
  "X承認": "X",
  "LINE返信": "LINE",
};

function labelText(raw) {
  const s = String(raw || "").trim();
  if (!s) return "DECISION";
  if (LABELS[s]) return LABELS[s];
  // 「〇〇承認」「〇〇返信」など、英字サービス名 + 定型語は サービス名だけ大文字で出す
  const m = s.match(/^([A-Za-z0-9][A-Za-z0-9 ._-]*?)\s*(承認|承認待ち|返信|返信待ち|確認|確認待ち)$/);
  if (m) return m[1].toUpperCase();
  return s; // 未知のラベルはそのまま
}

function clockText(iso, fallback) {
  const t = parseTime(iso);
  if (t === null) return fallback || "";
  const d = new Date(t);
  const now = new Date();
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return sameDay ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

// ---- データ ------------------------------------------------------------
async function loadData() {
  let fm = null;
  let cachePath = null;
  try {
    fm = FileManager.local();
    cachePath = fm.joinPath(fm.documentsDirectory(), CACHE_NAME);
  } catch (e) { fm = null; }

  try {
    const req = new Request(DATA_URL + "?t=" + Date.now());
    req.timeoutInterval = 15;
    const data = await req.loadJSON();
    if (!data || typeof data !== "object") throw new Error("bad json");
    if (fm) { try { fm.writeString(cachePath, JSON.stringify(data)); } catch (e) {} }
    return { data, offline: false };
  } catch (e) {
    if (fm) {
      try {
        if (fm.fileExists(cachePath)) return { data: JSON.parse(fm.readString(cachePath)), offline: true };
      } catch (e2) {}
    }
    return { data: null, offline: true };
  }
}

function normalizeItems(data) {
  const raw = data && Array.isArray(data.items) ? data.items : [];
  const items = raw.filter((it) => it && typeof it === "object");
  // 至急を先頭に、その中では待ち時間が長い順
  return items.slice().sort((a, b) => {
    const ua = a.level === "urgent" ? 0 : 1;
    const ub = b.level === "urgent" ? 0 : 1;
    if (ua !== ub) return ua - ub;
    const ta = parseTime(a.since);
    const tb = parseTime(b.since);
    return (ta === null ? Infinity : ta) - (tb === null ? Infinity : tb);
  });
}

// ---- 描画パーツ (DrawContext) -----------------------------------------
// 背景: ウォームチャコールの縦グラデーション + 状態色のごく淡いグロー
function backgroundImage(glowHex, glowX, glowY) {
  const W = LARGE ? 680 : 680;
  const H = LARGE ? 712 : 318;
  const ctx = new DrawContext();
  ctx.size = new Size(W, H);
  ctx.opaque = true;
  ctx.respectScreenScale = false;

  const top = hexToRgb(C.bgTop);
  const bot = hexToRgb(C.bgBottom);
  const bands = 48;
  for (let i = 0; i < bands; i++) {
    const t = i / (bands - 1);
    const r = Math.round(top[0] + (bot[0] - top[0]) * t);
    const g = Math.round(top[1] + (bot[1] - top[1]) * t);
    const b = Math.round(top[2] + (bot[2] - top[2]) * t);
    ctx.setFillColor(new Color(rgbToHex(r, g, b)));
    const y = Math.floor((H * i) / bands);
    ctx.fillRect(new Rect(0, y, W, Math.ceil(H / bands) + 1));
  }

  if (glowHex) {
    const cx = W * glowX;
    const cy = H * glowY;
    const maxR = Math.max(W, H) * 0.55;
    const steps = 28;
    for (let i = 0; i < steps; i++) {
      const r = maxR * (1 - i / steps);
      ctx.setFillColor(col(glowHex, 0.0075));
      ctx.fillEllipse(new Rect(cx - r, cy - r, r * 2, r * 2));
    }
  }

  // 上端のハイライト (ガラスの縁っぽさ)
  ctx.setFillColor(col("#ffffff", 0.05));
  ctx.fillRect(new Rect(0, 0, W, 2));
  return ctx.getImage();
}

function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function rgbToHex(r, g, b) {
  return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

// 待ちなし用: ミントのリング + チェック
function checkRingImage() {
  const S = 160;
  const ctx = new DrawContext();
  ctx.size = new Size(S, S);
  ctx.opaque = false;
  ctx.respectScreenScale = false;

  ctx.setFillColor(col(C.mint, 0.10));
  ctx.fillEllipse(new Rect(6, 6, S - 12, S - 12));
  ctx.setStrokeColor(col(C.mint, 0.85));
  ctx.setLineWidth(7);
  ctx.strokeEllipse(new Rect(10, 10, S - 20, S - 20));

  const check = new Path();
  check.move(new Point(S * 0.30, S * 0.52));
  check.addLine(new Point(S * 0.44, S * 0.66));
  check.addLine(new Point(S * 0.71, S * 0.37));
  ctx.addPath(check);
  ctx.setStrokeColor(col(C.mint, 1));
  ctx.setLineWidth(11);
  ctx.strokePath();
  // 角の丸み代わりに端点へ小円
  ctx.setFillColor(col(C.mint, 1));
  for (const p of [[0.30, 0.52], [0.44, 0.66], [0.71, 0.37]]) {
    ctx.fillEllipse(new Rect(S * p[0] - 5.5, S * p[1] - 5.5, 11, 11));
  }
  return ctx.getImage();
}

// ---- 共通UI ------------------------------------------------------------
function addText(stack, str, font, color, opts) {
  const t = stack.addText(String(str));
  t.font = font;
  t.textColor = color;
  if (opts && opts.lines !== undefined) t.lineLimit = opts.lines;
  if (opts && opts.scale) t.minimumScaleFactor = opts.scale;
  return t;
}

function addPill(stack, label, fg, bg, size) {
  const p = stack.addStack();
  p.backgroundColor = bg;
  p.cornerRadius = 6;
  p.setPadding(2, 6, 2, 6);
  p.centerAlignContent();
  addText(p, label, Font.boldSystemFont(size || 10), fg, { lines: 1 });
  return p;
}

function accentOf(item) {
  return item.level === "urgent" ? C.red : C.amber;
}

// 1件分のカード
function addItemCard(parent, item, opt) {
  const urgent = item.level === "urgent";
  const accent = accentOf(item);

  const card = parent.addStack();
  card.layoutHorizontally();
  card.backgroundColor = urgent ? col(C.red, 0.13) : col(C.card, 0.065);
  card.cornerRadius = opt.radius;
  card.setPadding(opt.padV, 0, opt.padV, opt.padH);
  card.centerAlignContent();

  // 左端のアクセントバー
  const bar = card.addStack();
  bar.size = new Size(3, opt.barH);
  bar.backgroundColor = col(accent, urgent ? 1 : 0.9);
  bar.cornerRadius = 1.5;
  card.addSpacer(opt.gap);

  const body = card.addStack();
  body.layoutVertically();

  const meta = body.addStack();
  meta.centerAlignContent();
  if (urgent) {
    addPill(meta, "URGENT", col("#ffffff"), col(C.red, 1), opt.metaSize - 1);
    meta.addSpacer(5);
  }
  addText(meta, labelText(item.source_label), Font.boldSystemFont(opt.metaSize), col(accent), { lines: 1 });
  meta.addSpacer();
  const ago = agoText(item.since);
  if (ago) addText(meta, ago, Font.mediumSystemFont(opt.metaSize), col(urgent ? "#ffb3ad" : C.sub), { lines: 1 });
  if (opt.showClock) {
    const clk = clockText(item.since);
    if (clk) {
      meta.addSpacer(5);
      addText(meta, clk, Font.systemFont(opt.metaSize), col(C.muted), { lines: 1 });
    }
  }

  body.addSpacer(opt.lineGap);
  addText(body, item.title || "(untitled)", Font.semiboldSystemFont(opt.titleSize), col(C.text), { lines: opt.titleLines, scale: 0.9 });
  return card;
}

// ---- レイアウト: 中サイズ ---------------------------------------------
function buildMedium(widget, items, data, offline) {
  const urgentCount = items.filter((i) => i.level === "urgent").length;
  const accent = urgentCount > 0 ? C.red : C.amber;
  widget.backgroundImage = backgroundImage(accent, 0.08, 0.95);
  widget.setPadding(14, 14, 14, 14);

  const row = widget.addStack();
  row.layoutHorizontally();

  // 左: 件数
  const left = row.addStack();
  left.layoutVertically();
  left.size = new Size(84, 0);

  const label = left.addStack();
  label.centerAlignContent();
  addText(label, "●", Font.systemFont(7), col(accent));
  label.addSpacer(4);
  addText(label, "YOUR MOVE", Font.heavySystemFont(11), col(C.sub), { lines: 1 });

  left.addSpacer();
  const num = left.addStack();
  num.bottomAlignContent();
  addText(num, String(items.length), Font.heavySystemFont(items.length >= 10 ? 40 : 50), col(accent), { lines: 1, scale: 0.6 });
  addText(left, items.length === 1 ? "PENDING ITEM" : "PENDING ITEMS", Font.boldSystemFont(10), col(C.sub), { lines: 1, scale: 0.8 });
  left.addSpacer();

  if (urgentCount > 0) {
    addPill(left, `URGENT ${urgentCount}`, col("#ffffff"), col(C.red), 11);
  } else {
    addText(left, (offline ? "OFFLINE " : "UPDATED ") + clockText(data.updated_at, "--:--"), Font.mediumSystemFont(10), col(C.muted), { lines: 1, scale: 0.8 });
  }

  row.addSpacer(10);
  const divider = row.addStack();
  divider.size = new Size(1, 120);
  divider.backgroundColor = col("#ffffff", 0.08);
  row.addSpacer(10);

  // 右: リスト (最大3件。4件以上は2件 + 「ほか」行)
  const right = row.addStack();
  right.layoutVertically();
  const overflow = items.length > 3;
  const shown = overflow ? items.slice(0, 2) : items.slice(0, 3);
  const cardOpt = { radius: 10, padV: 6, padH: 10, gap: 8, barH: 28, metaSize: 10, titleSize: 13, titleLines: 1, lineGap: 2, showClock: false };

  if (shown.length === 1) {
    // 1件だけのときは2行タイトルでゆったり
    right.addSpacer();
    addItemCard(right, shown[0], Object.assign({}, cardOpt, { padV: 10, barH: 44, titleSize: 14, titleLines: 2, lineGap: 4, showClock: true }));
    right.addSpacer();
  } else {
    shown.forEach((it, i) => {
      if (i > 0) right.addSpacer(5);
      addItemCard(right, it, cardOpt);
    });
    if (overflow) {
      right.addSpacer(6);
      const more = right.addStack();
      more.centerAlignContent();
      more.addSpacer(11);
      addText(more, `+${items.length - shown.length} MORE`, Font.boldSystemFont(11), col(C.sub));
      more.addSpacer();
    }
    right.addSpacer();
  }
}

// ---- レイアウト: 大サイズ ---------------------------------------------
function buildLarge(widget, items, data, offline) {
  const urgentCount = items.filter((i) => i.level === "urgent").length;
  const accent = urgentCount > 0 ? C.red : C.amber;
  widget.backgroundImage = backgroundImage(accent, 0.92, 0.0);
  widget.setPadding(16, 16, 14, 16);

  // ヘッダー
  const head = widget.addStack();
  head.centerAlignContent();
  const hl = head.addStack();
  hl.layoutVertically();
  addText(hl, "YOUR MOVE", Font.heavySystemFont(19), col(C.text), { lines: 1 });
  hl.addSpacer(2);
  const subline = hl.addStack();
  subline.centerAlignContent();
  addText(subline, "MUSE is waiting on your call", Font.systemFont(11), col(C.sub), { lines: 1, scale: 0.85 });
  head.addSpacer();

  const count = head.addStack();
  count.bottomAlignContent();
  addText(count, String(items.length), Font.heavySystemFont(36), col(accent), { lines: 1, scale: 0.6 });

  widget.addSpacer(8);
  if (urgentCount > 0) {
    const ur = widget.addStack();
    ur.centerAlignContent();
    addPill(ur, `URGENT ${urgentCount}`, col("#ffffff"), col(C.red), 11);
    ur.addSpacer(6);
    addText(ur, "Handle these first", Font.semiboldSystemFont(11), col("#ffb3ad"));
    widget.addSpacer(8);
  } else {
    const line = widget.addStack();
    line.size = new Size(0, 1);
    line.backgroundColor = col("#ffffff", 0.08);
    widget.addSpacer(10);
  }

  // 一目で読める量に絞る (残りは「ほか N 件」)
  const MAX = 4;
  const shown = items.slice(0, MAX);
  const roomy = shown.length <= 3;
  const cardOpt = {
    radius: 12, padV: roomy ? 10 : 7, padH: 12, gap: 10, barH: roomy ? 46 : 30,
    metaSize: 11, titleSize: roomy ? 15 : 14, titleLines: roomy ? 2 : 1, lineGap: roomy ? 4 : 2, showClock: true,
  };
  shown.forEach((it, i) => {
    if (i > 0) widget.addSpacer(6);
    addItemCard(widget, it, cardOpt);
  });

  widget.addSpacer();
  const foot = widget.addStack();
  foot.centerAlignContent();
  if (items.length > shown.length) {
    addText(foot, `+${items.length - shown.length} MORE`, Font.boldSystemFont(11), col(C.sub));
  }
  foot.addSpacer();
  addText(foot, (offline ? "OFFLINE " : "UPDATED ") + clockText(data.updated_at, "--:--"), Font.mediumSystemFont(10), col(C.muted), { lines: 1 });
}

// ---- レイアウト: 待ちなし ---------------------------------------------
function buildEmpty(widget, data, offline) {
  widget.backgroundImage = backgroundImage(C.mint, LARGE ? 0.5 : 0.14, LARGE ? 0.42 : 0.5);
  widget.setPadding(LARGE ? 16 : 14, LARGE ? 16 : 16, 14, 16);

  const stamp = (offline ? "OFFLINE " : "UPDATED ") + clockText(data.updated_at, "--:--");

  if (!LARGE) {
    const head = widget.addStack();
    head.centerAlignContent();
    addText(head, "●", Font.systemFont(7), col(C.mint));
    head.addSpacer(4);
    addText(head, "YOUR MOVE", Font.heavySystemFont(11), col(C.sub));
    head.addSpacer();
    addText(head, stamp, Font.mediumSystemFont(10), col(C.muted), { lines: 1 });

    widget.addSpacer();
    const row = widget.addStack();
    row.centerAlignContent();
    const ring = row.addImage(checkRingImage());
    ring.imageSize = new Size(62, 62);
    row.addSpacer(16);
    const txt = row.addStack();
    txt.layoutVertically();
    addText(txt, "ALL CLEAR", Font.heavySystemFont(26), col(C.text), { lines: 1, scale: 0.8 });
    txt.addSpacer(4);
    addText(txt, "MUSE is on it. Nothing needs you.", Font.systemFont(11), col(C.sub), { lines: 1, scale: 0.8 });
    addText(txt, "You'll see it here when it does.", Font.systemFont(11), col(C.sub), { lines: 1, scale: 0.8 });
    row.addSpacer();
    widget.addSpacer();
    return;
  }

  const head = widget.addStack();
  head.centerAlignContent();
  addText(head, "YOUR MOVE", Font.heavySystemFont(19), col(C.text));
  head.addSpacer();
  addText(head, "0", Font.heavySystemFont(36), col(C.mint));

  widget.addSpacer();
  const center = widget.addStack();
  center.addSpacer();
  const ring = center.addImage(checkRingImage());
  ring.imageSize = new Size(96, 96);
  center.addSpacer();
  widget.addSpacer(16);

  const t1 = widget.addStack();
  t1.addSpacer();
  addText(t1, "ALL CLEAR", Font.heavySystemFont(30), col(C.text));
  t1.addSpacer();
  widget.addSpacer(6);
  const t2 = widget.addStack();
  t2.addSpacer();
  addText(t2, "MUSE is on it. Take a breather.", Font.systemFont(13), col(C.sub));
  t2.addSpacer();
  const t3 = widget.addStack();
  t3.addSpacer();
  addText(t3, "Anything that needs you will show up here.", Font.systemFont(12), col(C.muted));
  t3.addSpacer();

  widget.addSpacer();
  const foot = widget.addStack();
  foot.addSpacer();
  addText(foot, stamp, Font.systemFont(10), col(C.muted));
}

// ---- エラー ------------------------------------------------------------
function buildError(widget) {
  widget.backgroundImage = backgroundImage(null, 0, 0);
  widget.setPadding(14, 16, 14, 16);
  const head = widget.addStack();
  head.centerAlignContent();
  addText(head, "●", Font.systemFont(7), col(C.muted));
  head.addSpacer(4);
  addText(head, "YOUR MOVE", Font.heavySystemFont(11), col(C.sub));
  widget.addSpacer();
  addText(widget, "OFFLINE", Font.heavySystemFont(LARGE ? 24 : 20), col(C.text));
  widget.addSpacer(4);
  addText(widget, "Can't reach the board. It'll refresh once you're back online.", Font.systemFont(11), col(C.sub), { lines: 2 });
  widget.addSpacer();
}

// ---- 本体 --------------------------------------------------------------
async function buildWidget() {
  const widget = new ListWidget();
  widget.backgroundColor = new Color(C.bgBottom);
  widget.refreshAfterDate = new Date(Date.now() + 10 * 60 * 1000);

  const { data, offline } = await loadData();
  if (!data) {
    buildError(widget);
    return widget;
  }
  const items = normalizeItems(data);
  if (items.length === 0) buildEmpty(widget, data, offline);
  else if (LARGE) buildLarge(widget, items, data, offline);
  else buildMedium(widget, items, data, offline);
  return widget;
}

const widget = await buildWidget();
if (config.runsInWidget) {
  Script.setWidget(widget);
} else if (LARGE) {
  await widget.presentLarge();
} else {
  await widget.presentMedium();
}
Script.complete();
