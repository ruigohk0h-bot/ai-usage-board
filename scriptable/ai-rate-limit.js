// AI 使用量ボード (Scriptable)
// 取得はClaude/MUSE側で行い、このウィジェットは結果のJSONを表示するだけ。
// データ: https://raw.githubusercontent.com/ruigohk0h-bot/ai-usage-board/main/data/usage.json
//
// service の形式:
// { "id": "muse_weekly", "name": "Muse", "note": "週間枠",
//   "used_percent": 61, "remaining_percent": 39,          // used が主。無ければ 100 - remaining
//   "reset_at": "2026-12-19T10:00:00+09:00",
//   "extra": "追加トークン 120億 未使用",                 // 任意。小さく表示
//   "checked_at": "2026-12-16T09:32:14+09:00" }           // 行ごとの最終取得時刻
//
// デザイン: YOUR MOVE ボード (attention.js) と同系のウォームチャコール。
// 平常時はモノトーン(サンド)、使用率 80%以上でアンバー、90%以上でレッドに変わる。
// Muse行は週の経過率と使用率からペースを判定して表示する。

const DATA_URL = "https://raw.githubusercontent.com/ruigohk0h-bot/ai-usage-board/main/data/usage.json";
const CACHE_NAME = "ai-usage-board-cache.json";
const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const WEEK_MS = 7 * 24 * 3600 * 1000;
const SESSION_MS = 5 * 3600 * 1000;

const FAMILY = config.widgetFamily || "systemMedium";
const LARGE = FAMILY === "systemLarge";

// ---- パレット (attention.js と共通) ------------------------------------
const C = {
  bgTop: "#1d1b1f",
  bgBottom: "#111013",
  text: "#f5f5f7",
  sub: "#b4b4bb",
  muted: "#85858d",
  sand: "#e6dccd",      // 平常時の数字・バー
  amber: "#f6a54a",
  red: "#ff5d52",
  mint: "#7fd6ac",
};
const col = (hex, a) => new Color(hex, a === undefined ? 1 : a);

// ---- 時刻 --------------------------------------------------------------
const pad2 = (n) => String(n).padStart(2, "0");

function parseTime(v) {
  if (!v) return null;
  // 日付だけ ("2026-12-14") は JST の 0:00 とみなす
  const s = /^\d{4}-\d{2}-\d{2}$/.test(v) ? v + "T00:00:00+09:00" : v;
  const t = new Date(s).getTime();
  return isNaN(t) ? null : t;
}

function hm(t) {
  const d = new Date(t);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function sameDay(a, b) {
  const x = new Date(a), y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

function shortDur(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${pad2(m % 60)}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

function resetText(iso) {
  const t = parseTime(iso);
  if (t === null) return "";
  const now = Date.now();
  if (t <= now) return "RESET DUE";
  const d = new Date(t);
  const when = sameDay(t, now) ? hm(t) : `${WEEKDAYS[d.getDay()]} ${hm(t)}`;
  return `RESET ${when} · ${shortDur(t - now)}`;
}

// 最終取得からの経過で鮮度を判定 (1時間ごと更新が前提)
function freshness(checkedIso) {
  const t = parseTime(checkedIso);
  if (t === null) return { level: "unknown", label: "NOT CHECKED" };
  const age = Date.now() - t;
  const h = age / 3600000;
  let label;
  if (age < 60000) label = "just now";
  else if (h < 1) label = `${Math.floor(age / 60000)}m ago`;
  else if (h < 24) label = `${Math.floor(h)}h ago`;
  else label = `${Math.floor(h / 24)}d ago`;
  if (h <= 2) return { level: "fresh", label: sameDay(t, Date.now()) ? hm(t) : label };
  if (h <= 12) return { level: "aging", label };
  return { level: "stale", label: "STALE " + label.replace(" ago", "") };
}

// ---- 値 ----------------------------------------------------------------
function usedOf(svc) {
  const u = Number(svc.used_percent);
  if (svc.used_percent !== null && svc.used_percent !== undefined && !isNaN(u)) return clamp(u, 0, 100);
  const r = Number(svc.remaining_percent);
  if (svc.remaining_percent !== null && svc.remaining_percent !== undefined && !isNaN(r)) return clamp(100 - r, 0, 100);
  return null;
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function levelColor(used) {
  if (used === null) return C.muted;
  if (used >= 90) return C.red;
  if (used >= 80) return C.amber;
  return C.sand;
}

// 週の経過率と使用率を比べたペース判定 (Muse行)
function paceOf(svc, used) {
  const reset = parseTime(svc.reset_at);
  if (used === null || reset === null) return null;
  const now = Date.now();
  if (reset <= now) return null;
  const start = reset - WEEK_MS;
  const elapsed = clamp((now - start) / WEEK_MS, 0, 1);
  const diff = used - elapsed * 100;
  // このペースで使い続けた場合に尽きる時刻
  let runout = null;
  if (used > 0 && elapsed > 0.02) {
    const t = start + (100 / used) * (now - start);
    if (t < reset) runout = t;
  }
  // 使用率が経過率を上回る = このままだとリセット前に尽きる (runout が出る)
  let label, color;
  if (used >= 100) { label = "EMPTY"; color = C.red; }
  else if (diff > 10 || (runout !== null && runout - now < 24 * 3600000)) { label = "TOO FAST"; color = C.red; }
  else if (runout !== null) { label = "FAST"; color = C.amber; }
  else if (diff < -15) { label = "PLENTY"; color = C.mint; }
  else { label = "ON PACE"; color = C.mint; }
  return { label, color, elapsed, runout };
}

// ---- データ ------------------------------------------------------------
async function loadData() {
  let fm = null, cachePath = null;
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
      try { if (fm.fileExists(cachePath)) return { data: JSON.parse(fm.readString(cachePath)), offline: true }; } catch (e2) {}
    }
    return { data: null, offline: true };
  }
}

// ---- 描画パーツ --------------------------------------------------------
function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function rgbToHex(r, g, b) {
  return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

function backgroundImage(glowHex) {
  const W = 680, H = LARGE ? 712 : 318;
  const ctx = new DrawContext();
  ctx.size = new Size(W, H);
  ctx.opaque = true;
  ctx.respectScreenScale = false;
  const top = hexToRgb(C.bgTop), bot = hexToRgb(C.bgBottom);
  const bands = 48;
  for (let i = 0; i < bands; i++) {
    const t = i / (bands - 1);
    ctx.setFillColor(new Color(rgbToHex(
      Math.round(top[0] + (bot[0] - top[0]) * t),
      Math.round(top[1] + (bot[1] - top[1]) * t),
      Math.round(top[2] + (bot[2] - top[2]) * t))));
    ctx.fillRect(new Rect(0, Math.floor((H * i) / bands), W, Math.ceil(H / bands) + 1));
  }
  if (glowHex) {
    const cx = W * 0.06, cy = H * 0.1, maxR = Math.max(W, H) * 0.5, steps = 28;
    for (let i = 0; i < steps; i++) {
      const r = maxR * (1 - i / steps);
      ctx.setFillColor(col(glowHex, 0.007));
      ctx.fillEllipse(new Rect(cx - r, cy - r, r * 2, r * 2));
    }
  }
  ctx.setFillColor(col("#ffffff", 0.05));
  ctx.fillRect(new Rect(0, 0, W, 2));
  return ctx.getImage();
}

// 使用量バー: 左から使用分が溜まる。pace があれば週の経過位置に目盛りを打つ
function barImage(used, fillHex, dim, tick) {
  const w = 600, h = 12, r = 6;
  const ctx = new DrawContext();
  ctx.size = new Size(w, h);
  ctx.opaque = false;
  ctx.respectScreenScale = false;
  const track = new Path();
  track.addRoundedRect(new Rect(0, 0, w, h), r, r);
  ctx.addPath(track);
  ctx.setFillColor(col("#ffffff", 0.09));
  ctx.fillPath();
  if (used !== null && used > 0) {
    const fw = Math.max(h, Math.round((w * clamp(used, 0, 100)) / 100));
    const fg = new Path();
    fg.addRoundedRect(new Rect(0, 0, fw, h), r, r);
    ctx.addPath(fg);
    ctx.setFillColor(col(fillHex, dim ? 0.45 : 1));
    ctx.fillPath();
  }
  if (tick !== null && tick !== undefined) {
    const x = clamp(Math.round(w * tick), 2, w - 4);
    ctx.setFillColor(col("#ffffff", 0.85));
    ctx.fillRect(new Rect(x - 2, 0, 4, h));
  }
  return ctx.getImage();
}

function addText(stack, str, font, color, opts) {
  const t = stack.addText(String(str));
  t.font = font;
  t.textColor = color;
  t.lineLimit = opts && opts.lines !== undefined ? opts.lines : 1;
  if (opts && opts.scale) t.minimumScaleFactor = opts.scale;
  return t;
}

function addPill(stack, label, fg, bg, size) {
  const p = stack.addStack();
  p.backgroundColor = bg;
  p.cornerRadius = 5;
  p.setPadding(1, 5, 1, 5);
  p.centerAlignContent();
  addText(p, label, Font.heavySystemFont(size), fg);
  return p;
}

// ---- 1行 ---------------------------------------------------------------
function addServiceRow(widget, svc, S, fallbackChecked) {
  const used = usedOf(svc);
  const fresh = freshness(svc.checked_at || fallbackChecked);
  const stale = fresh.level === "stale" || fresh.level === "unknown";
  const accent = levelColor(used);
  const isMuse = svc.id === "muse_weekly" || /^muse$/i.test(String(svc.name || ""));
  const pace = isMuse ? paceOf(svc, used) : null;

  const numColor = stale ? col(accent, 0.5) : col(accent);
  const nameColor = stale ? col(C.text, 0.55) : col(C.text);

  const row = widget.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();

  // 左: 使用済み%
  const left = row.addStack();
  left.layoutVertically();
  left.size = new Size(S.numW, 0);
  const num = left.addStack();
  num.bottomAlignContent();
  addText(num, used === null ? "—" : String(Math.round(used)), Font.heavySystemFont(S.num), numColor, { scale: 0.6 });
  if (used !== null) {
    const pc = num.addStack();
    pc.layoutVertically();
    addText(pc, "%", Font.heavySystemFont(S.num * 0.5), numColor);
    pc.addSpacer(S.num * 0.12);
  }
  addText(left, "USED", Font.heavySystemFont(S.tiny - 1), col(C.muted, stale ? 0.6 : 1));

  row.addSpacer(S.gap);

  // 右: 行名 / バー / メタ
  const right = row.addStack();
  right.layoutVertically();

  const l1 = right.addStack();
  l1.centerAlignContent();
  addText(l1, svc.name || svc.id || "?", Font.boldSystemFont(S.name), nameColor, { scale: 0.8 });
  if (svc.note) {
    l1.addSpacer(5);
    addText(l1, svc.note, Font.mediumSystemFont(S.tiny + 1), col(C.sub, stale ? 0.6 : 1), { scale: 0.8 });
  }
  if (pace && !stale) {
    l1.addSpacer(6);
    addPill(l1, pace.label, col("#141316"), col(pace.color), S.tiny - 1);
  }
  l1.addSpacer();
  // 中サイズは extra を1行目の右に、大サイズは最下段に置く
  if (svc.extra && !LARGE) {
    addText(l1, svc.extra, Font.mediumSystemFont(S.tiny), col(C.sub, stale ? 0.6 : 0.95), { scale: 0.7 });
  }

  right.addSpacer(S.lineGap);
  const bar = right.addImage(barImage(used, accent, stale, pace && !stale ? pace.elapsed : null));
  bar.imageSize = new Size(S.barW, S.barH);
  bar.resizable = true;
  right.addSpacer(S.lineGap);

  const l3 = right.addStack();
  l3.centerAlignContent();
  let meta = resetText(svc.reset_at);
  if (pace && !stale && pace.runout !== null) {
    const d = new Date(pace.runout);
    meta = `OUT ~${WEEKDAYS[d.getDay()]} ${hm(pace.runout)} · ` + meta.replace(/ · .*$/, "");
  }
  addText(l3, meta || "RESET —", Font.mediumSystemFont(S.tiny), col(meta === "RESET DUE" ? C.amber : C.muted, stale ? 0.7 : 1), { scale: 0.75 });
  l3.addSpacer();
  let l4 = l3;
  if (LARGE) {
    right.addSpacer(2);
    l4 = right.addStack();
    l4.centerAlignContent();
    if (svc.extra) addText(l4, svc.extra, Font.mediumSystemFont(S.tiny), col(C.sub, stale ? 0.6 : 0.95), { scale: 0.75 });
    l4.addSpacer();
  }
  const fc = fresh.level === "fresh" ? col(C.muted) : fresh.level === "aging" ? col(C.sub) : col(C.amber, 0.9);
  if (fresh.level !== "fresh") {
    addText(l4, "●", Font.systemFont(S.tiny - 3), fc);
    l4.addSpacer(3);
  }
  addText(l4, fresh.level === "fresh" ? "CHECKED " + fresh.label : fresh.label, Font.mediumSystemFont(S.tiny), fc, { scale: 0.75 });
}

// ---- 本体 --------------------------------------------------------------
async function buildWidget() {
  const widget = new ListWidget();
  widget.backgroundColor = new Color(C.bgBottom);
  widget.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
  widget.setPadding(LARGE ? 16 : 11, LARGE ? 16 : 14, LARGE ? 14 : 10, LARGE ? 16 : 14);

  const { data, offline } = await loadData();
  const services = data && Array.isArray(data.services) ? data.services.filter((s) => s && typeof s === "object") : [];

  const maxUsed = services.reduce((m, s) => Math.max(m, usedOf(s) || 0), 0);
  const headAccent = maxUsed >= 90 ? C.red : maxUsed >= 80 ? C.amber : C.sand;
  widget.backgroundImage = backgroundImage(maxUsed >= 80 ? headAccent : null);

  const S = LARGE
    ? { num: 34, numW: 76, gap: 12, name: 16, tiny: 11, barW: 220, barH: 7, lineGap: 6, rowGap: 0 }
    : { num: 23, numW: 54, gap: 8, name: 12, tiny: 9, barW: 240, barH: 5, lineGap: 2, rowGap: 0 };

  // ヘッダー
  const head = widget.addStack();
  head.centerAlignContent();
  addText(head, "●", Font.systemFont(LARGE ? 8 : 6), col(headAccent));
  head.addSpacer(4);
  addText(head, "USAGE", Font.heavySystemFont(LARGE ? 13 : 10), col(C.sub));
  head.addSpacer();
  const upd = data ? parseTime(data.updated_at) : null;
  addText(head, (offline ? "OFFLINE " : "UPDATED ") + (upd === null ? "--:--" : (sameDay(upd, Date.now()) ? hm(upd) : `${new Date(upd).getMonth() + 1}/${new Date(upd).getDate()} ${hm(upd)}`)),
    Font.mediumSystemFont(LARGE ? 11 : 9), col(offline ? C.amber : C.muted));

  if (services.length === 0) {
    widget.addSpacer();
    addText(widget, data ? "NO DATA" : "OFFLINE", Font.heavySystemFont(LARGE ? 24 : 20), col(C.text));
    widget.addSpacer(4);
    addText(widget, data ? "Usage feed is empty. It'll fill in on the next update." : "Can't reach the board. It'll refresh once you're back online.",
      Font.systemFont(11), col(C.sub), { lines: 2 });
    widget.addSpacer();
    return widget;
  }

  const fallbackChecked = data.updated_at;
  const shown = services.slice(0, LARGE ? 6 : 3);
  widget.addSpacer(LARGE ? 14 : 4);
  shown.forEach((svc, i) => {
    if (i > 0) { if (LARGE) widget.addSpacer(); else widget.addSpacer(3); }
    addServiceRow(widget, svc, S, fallbackChecked);
  });
  widget.addSpacer();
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
