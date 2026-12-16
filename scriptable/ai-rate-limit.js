// AI 使用量ボード (Scriptable) - シンプル版
// data/usage.json を読んで行を並べるだけ。実機で落ちないことを最優先にしている。
//
// 守ること:
// - 背景は単色。画像はバーだけで、描けなければスタックのバーに切り替える
// - フォントは Font.systemFont / Font.boldSystemFont のみ
// - Scriptable の API に渡す値は、必ず下の str() / num() / color() / addText() を通す

const DATA_URL = "https://raw.githubusercontent.com/ruigohk0h-bot/ai-usage-board/main/data/usage.json";
const VERSION = "v9"; // 画面右上に出す。どのコードで描かれたかを実機で見分けるため
const CACHE_NAME = "ai-usage-board-cache.json";
const STALE_HOURS = 12;
const REFRESH_MINUTES = 15; // iOS への希望値。実際の更新時刻は iOS が決める
const RETRY_MINUTES = 5; // 取得に失敗したとき
const MAX_ROWS = 5; // 超えた分は見出しに "+N" と出す
const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

const BG = "#17171c";
// バーのトラックは必ず半透明にする。ホーム画面が「色合い調整」「クリア」のとき、iOS は不透明な色を
// すべて同じ白で塗る (透明度だけは残る)。不透明だと fill と区別がつかず、全部 100% に見える
const TRACK_HEX = "#ffffff";
const TRACK_ALPHA = 0.13;
const WHITE = "#f5f5f7";
const SAND = "#e6dccd";
const GRAY = "#a5a5ad";
const AMBER = "#f6a54a";
const RED = "#ff5d52";

const MEDIUM = { large: false, pad: 10, side: 14, head: 10, big: 24, bigW: 68, name: 12, small: 9, barW: 216, barH: 5, gap: 2 };
const LARGE = { large: true, pad: 18, side: 16, head: 13, big: 28, bigW: 76, name: 16, small: 10, barW: 208, barH: 8, gap: 6 };
// 4行以上のとき。中サイズは1行を「見出し＋リセット」「バー」の2段に詰める (compact)
const MEDIUM_MANY = { large: false, compact: true, pad: 10, side: 14, head: 10, big: 16, bigW: 46, name: 11, small: 9, barW: 238, barH: 4, gap: 1 };
const LARGE_MANY = { large: true, pad: 14, side: 16, head: 12, big: 26, bigW: 76, name: 14, small: 10, barW: 208, barH: 6, gap: 3 };

// 小サイズ: 5行を「短いラベル + 使用率」と細いバーに凝縮する。barW と高さは smallLayout() で入れる
const SMALL = { mini: true, pad: 9, side: 12, head: 10, big: 12, name: 11, barH: 3, gap: 1 };
const SMALL_MARGIN = 11;
// [画面幅, 小サイズの一辺] (pt)。表より広い画面 (iPhone Duo など) は実寸が分からないので、一番小さい値にする。
// 実際の枠より広く見積もると、左右がはみ出して切れるため
const SMALL_SIDES = [[320, 141], [360, 148], [390, 158], [430, 170], [441, 141]];
const SMALL_LABELS = {
  muse_weekly: "Muse 7d",
  claude_session: "Claude 5h",
  claude_weekly: "Claude 7d",
  chatgpt_session: "GPT 5h",
  chatgpt_weekly: "GPT 7d",
};

function smallLayout() {
  let side = SMALL_SIDES[0][1];
  try {
    const screen = Device.screenSize();
    const width = Math.min(screen.width, screen.height);
    for (const row of SMALL_SIDES) if (width >= row[0]) side = row[1];
  } catch (e) {
    // 一番小さい値のまま
  }
  return Object.assign({}, SMALL, { height: side, barW: side - SMALL_MARGIN * 2 });
}

function layoutFor(L, count) {
  if (count <= 3) return L;
  return L.large ? LARGE_MANY : MEDIUM_MANY;
}

// ---- 値の防御 ----------------------------------------------------------
function str(v, fallback) {
  if (v === undefined || v === null || v === "") return String(fallback === undefined ? "" : fallback);
  return String(v);
}

// 数値にできなければ fallback。null や空文字を 0 と誤読しない
function num(v, fallback) {
  if (v === undefined || v === null || v === "") return fallback;
  const n = Number(v);
  return isFinite(n) ? n : fallback;
}

function color(hex, alpha) {
  return new Color(str(hex, WHITE), num(alpha, 1));
}

function addText(stack, value, size, bold, hex, alpha) {
  const s = num(size, 11);
  const t = stack.addText(str(value, "--"));
  t.font = bold ? Font.boldSystemFont(s) : Font.systemFont(s);
  t.textColor = color(hex, alpha);
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.7;
  return t;
}

// ---- 時刻 --------------------------------------------------------------
// 日付だけの値 ("2026-12-14") は JST 0:00 とみなす。読めなければ null
function parseTime(v) {
  let s = str(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s += "T00:00:00+09:00";
  const t = s ? new Date(s).getTime() : NaN;
  return isFinite(t) ? t : null;
}

function clock(t) {
  const d = new Date(t);
  return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
}

function isToday(t) {
  return new Date(t).toDateString() === new Date().toDateString();
}

// 今日なら "15:56"、それ以外は "12/14 15:56"。読めなければ "--"
function stamp(t) {
  if (t === null) return "--";
  const d = new Date(t);
  return (isToday(t) ? "" : d.getMonth() + 1 + "/" + d.getDate() + " ") + clock(t);
}

function duration(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  if (m < 60) return m + "m";
  const h = Math.floor(m / 60);
  if (h < 24) return h + "h " + (m % 60) + "m";
  return Math.floor(h / 24) + "d " + (h % 24) + "h";
}

function resetLabel(v) {
  const t = parseTime(v);
  if (t === null) return "RESET --";
  const left = t - Date.now();
  if (left <= 0) return "RESET DUE";
  const day = isToday(t) ? "" : WEEKDAYS[new Date(t).getDay()] + " ";
  return "RESET " + day + clock(t) + " (" + duration(left) + ")";
}

function freshness(v) {
  const t = parseTime(v);
  if (t === null) return { stale: true, label: "STALE (NO CHECK)" };
  const age = Math.max(0, Date.now() - t);
  const h = Math.floor(age / 3600000);
  if (age > STALE_HOURS * 3600000) return { stale: true, label: "STALE " + (h < 24 ? h + "h" : Math.floor(h / 24) + "d") };
  // 「13分前」は描き直されるまで古いまま残るので、時刻で出す
  return { stale: false, label: "CHECKED " + stamp(t) };
}

// ---- データ ------------------------------------------------------------
function usedPercent(svc) {
  let used = num(svc.used_percent, null);
  if (used === null) {
    const remaining = num(svc.remaining_percent, null);
    if (remaining === null) return null;
    used = 100 - remaining;
  }
  return Math.round(Math.min(100, Math.max(0, used)));
}

function levelColor(used) {
  if (used === null) return GRAY;
  if (used >= 90) return RED;
  if (used >= 80) return AMBER;
  return SAND;
}

function isFeed(data) {
  return !!data && typeof data === "object" && Array.isArray(data.services);
}

function readCache() {
  try {
    const fm = FileManager.local();
    const path = fm.joinPath(fm.documentsDirectory(), CACHE_NAME);
    if (!fm.fileExists(path)) return null;
    const data = JSON.parse(str(fm.readString(path), "null"));
    return isFeed(data) ? data : null;
  } catch (e) {
    return null;
  }
}

function writeCache(data) {
  try {
    const fm = FileManager.local();
    fm.writeString(fm.joinPath(fm.documentsDirectory(), CACHE_NAME), str(JSON.stringify(data), "null"));
  } catch (e) {
    // キャッシュできなくても表示は続ける
  }
}

// ウィジェットでもアプリ内でも、毎回ここでネットワークから取り直す。
// 保存分を使うのは取得に失敗したときだけで、その場合は offline: true を返して画面に明示する。
// 保存分を上書きするのは、正しい形のデータを受け取れたときだけ
async function loadFeed() {
  try {
    const req = new Request(DATA_URL + "?t=" + Date.now());
    req.timeoutInterval = 15;
    const data = await req.loadJSON();
    if (!isFeed(data)) throw new Error("unexpected feed");
    writeCache(data);
    return { data: data, offline: false };
  } catch (e) {
    return { data: readCache(), offline: true };
  }
}

// ---- 表示 --------------------------------------------------------------
// バーの fill の幅 (pt)。トラック幅 × 使用率
function barFillWidth(used, trackWidth) {
  const percent = Math.min(100, Math.max(0, num(used, 0)));
  return (trackWidth * percent) / 100;
}

// バーを1枚の透過画像として描く。1pt = 3px
function barImage(used, hex, alpha, L) {
  const px = 3;
  const w = L.barW * px;
  const h = L.barH * px;
  const fill = Math.round(barFillWidth(used, w));
  const ctx = new DrawContext();
  ctx.size = new Size(w, h);
  ctx.opaque = false;
  ctx.respectScreenScale = false;
  const shape = function (width, fillColor) {
    const r = Math.min(h, width) / 2;
    const path = new Path();
    path.addRoundedRect(new Rect(0, 0, width, h), r, r);
    ctx.addPath(path);
    ctx.setFillColor(fillColor);
    ctx.fillPath();
  };
  shape(w, color(TRACK_HEX, TRACK_ALPHA));
  if (fill > 0) shape(fill, color(hex, alpha));
  return ctx.getImage();
}

function addBar(parent, used, hex, alpha, L) {
  let image = null;
  try {
    image = barImage(used, hex, alpha, L);
  } catch (e) {
    console.log(str(e, "bar image failed"));
  }
  if (image) parent.addImage(image).imageSize = new Size(L.barW, L.barH);
  else addStackBar(parent, used, hex, alpha, L);
}

// 画像が作れないときの予備。左から [fill][残り] を固定長で並べる。合計は必ずトラック幅になる。
// 長さ指定なしの addSpacer() は使わない: 伸びて使用率と合わなくなるため
function addStackBar(parent, used, hex, alpha, L) {
  const fillWidth = barFillWidth(used, L.barW);
  const restWidth = L.barW - fillWidth;

  const track = parent.addStack();
  track.layoutHorizontally();
  track.size = new Size(L.barW, L.barH);
  track.backgroundColor = color(TRACK_HEX, TRACK_ALPHA);
  track.cornerRadius = L.barH / 2;

  if (fillWidth > 0) {
    const fill = track.addStack();
    fill.layoutHorizontally();
    fill.size = new Size(fillWidth, L.barH);
    fill.backgroundColor = color(hex, alpha);
    fill.cornerRadius = Math.min(L.barH, fillWidth) / 2;
    fill.addSpacer(fillWidth); // size が効かない場合でも、中身の長さで幅が決まる
  }
  if (restWidth > 0) track.addSpacer(restWidth);
}

function addRow(widget, svc, L, offline) {
  const used = usedPercent(svc);
  const fresh = freshness(svc.checked_at);
  const dim = fresh.stale || offline;
  const alpha = dim ? 0.5 : 1;
  const checked = offline ? fresh.label.replace("CHECKED", "SAVED") : fresh.label;
  const hex = levelColor(used);

  const row = widget.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();

  const left = row.addStack();
  left.layoutHorizontally();
  left.size = new Size(L.bigW, 0);
  addText(left, used === null ? "--" : used + "%", L.big, true, hex, alpha);
  left.addSpacer();

  row.addSpacer(4);
  const right = row.addStack();
  right.layoutVertically();

  const title = right.addStack();
  title.layoutHorizontally();
  title.size = new Size(L.barW, 0);
  title.centerAlignContent();
  addText(title, str(svc.name, str(svc.id, "--")), L.name, true, WHITE, alpha);
  if (str(svc.note)) {
    title.addSpacer(5);
    addText(title, svc.note, L.name - 2, false, GRAY, alpha);
  }
  title.addSpacer();
  // 詰めた行では、古い・オフラインのときだけリセットの代わりに確認時刻を出す
  if (L.compact) addText(title, dim ? checked : resetLabel(svc.reset_at), L.small, dim, dim ? WHITE : GRAY, dim ? 0.7 : 1);

  right.addSpacer(L.gap);
  addBar(right, used, hex, alpha, L);
  if (L.compact) return;
  right.addSpacer(L.gap);

  const meta = right.addStack();
  meta.layoutHorizontally();
  meta.size = new Size(L.barW, 0);
  addText(meta, resetLabel(svc.reset_at), L.small, false, GRAY, alpha);
  meta.addSpacer();
  addText(meta, checked, L.small, dim, dim ? WHITE : GRAY, dim ? 0.7 : 1);

  // 補足は余裕のある大サイズだけ
  if (L.large && str(svc.extra)) {
    right.addSpacer(3);
    addText(right, svc.extra, L.small, false, GRAY, alpha);
  }
}

// 小サイズの1行。リセット時刻などは出さない。古い・オフラインのときは他のサイズと同じく薄くする
function addSmallRow(parent, svc, L, offline) {
  const used = usedPercent(svc);
  const alpha = freshness(svc.checked_at).stale || offline ? 0.5 : 1;
  const hex = levelColor(used);

  const line = parent.addStack();
  line.layoutHorizontally();
  line.size = new Size(L.barW, 0);
  line.centerAlignContent();
  const label = SMALL_LABELS[str(svc.id)] || (str(svc.name, str(svc.id, "--")) + " " + str(svc.note)).trim();
  addText(line, label, L.name, false, WHITE, alpha);
  line.addSpacer();
  // 使用率の幅は先に確保する。長い名前に押されて "100%" が欠けないように
  const value = line.addStack();
  value.layoutHorizontally();
  value.size = new Size(L.big * 3.5, 0);
  value.addSpacer();
  addText(value, used === null ? "--" : used + "%", L.big, true, hex, alpha);
  parent.addSpacer(L.gap);
  addBar(parent, used, hex, alpha, L);
}

function smallWidget(L, feed, rows, hidden) {
  const widget = newWidget(L, feed.offline);
  widget.setPadding(L.pad, 0, L.pad, 0); // 左右は下のスペーサーで中央に寄せる
  const outer = widget.addStack();
  outer.layoutHorizontally();
  outer.addSpacer();
  const column = outer.addStack();
  column.layoutVertically();
  column.size = new Size(L.barW, 0);
  outer.addSpacer();

  const head = column.addStack();
  head.layoutHorizontally();
  head.size = new Size(L.barW, 0);
  head.centerAlignContent();
  addText(head, feed.offline ? "OFFLINE" : "USAGE", L.head, true, feed.offline ? AMBER : GRAY);
  if (hidden > 0) {
    head.addSpacer(4);
    addText(head, "+" + hidden, L.head, true, AMBER);
  }
  head.addSpacer();
  addText(head, stamp(parseTime(feed.data.updated_at)), L.head - 1, false, GRAY);

  // 残った高さを行間に等分する (1行の高さは文字サイズの 1.25 倍で見積もる)
  const content = L.head * 1.25 + rows.length * (L.big * 1.25 + L.gap + L.barH);
  const space = Math.max(1, Math.min(12, Math.floor(((L.height - L.pad * 2 - content) / rows.length) * 2) / 2));
  for (const svc of rows) {
    column.addSpacer(space);
    addSmallRow(column, svc, L, feed.offline);
  }
  return widget;
}

function newWidget(L, offline) {
  const widget = new ListWidget();
  widget.backgroundColor = color(BG);
  widget.setPadding(L.pad, L.side, L.pad, L.side);
  widget.refreshAfterDate = new Date(Date.now() + (offline ? RETRY_MINUTES : REFRESH_MINUTES) * 60 * 1000);
  // タップしたら必ずこのスクリプトを実行し、取り直した最新を表示する
  try {
    const url = str(URLScheme.forRunningScript());
    if (url) widget.url = url;
  } catch (e) {
    // 取れなければウィジェット側の設定に従う
  }
  return widget;
}

function messageWidget(L, title, detail) {
  const widget = newWidget(L, true);
  addText(widget, "USAGE", L.head, true, GRAY);
  widget.addSpacer();
  addText(widget, title, 20, true, WHITE);
  widget.addSpacer(4);
  addText(widget, detail, 11, false, GRAY).lineLimit = 3;
  widget.addSpacer();
  return widget;
}

async function buildWidget(L) {
  const feed = await loadFeed();
  if (!feed.data) return messageWidget(L, "OFFLINE", "No saved data yet. Will retry automatically.");
  const all = feed.data.services.filter(function (s) { return !!s && typeof s === "object"; });
  const rows = all.slice(0, MAX_ROWS);
  if (rows.length === 0) return messageWidget(L, "NO DATA", "The usage feed is empty.");

  if (L.mini) return smallWidget(L, feed, rows, all.length - rows.length);
  L = layoutFor(L, rows.length);
  const widget = newWidget(L, feed.offline);
  const head = widget.addStack();
  head.layoutHorizontally();
  addText(head, "USAGE", L.head, true, WHITE);
  head.addSpacer(5);
  if (feed.offline) addText(head, "OFFLINE", L.head, true, AMBER);
  else addText(head, "% USED", L.head, false, GRAY);
  if (all.length > rows.length) {
    head.addSpacer(5);
    addText(head, "+" + (all.length - rows.length), L.head, true, AMBER);
  }
  head.addSpacer();
  // FEED = データの更新時刻、RUN = この画面を作った時刻。RUN が古ければ iOS がまだ描き直していない
  addText(head, VERSION + " FEED " + stamp(parseTime(feed.data.updated_at)) + " / RUN " + stamp(Date.now()), L.small, false, GRAY);

  for (const svc of rows) {
    widget.addSpacer();
    addRow(widget, svc, L, feed.offline);
  }
  if (L.large) widget.addSpacer();
  return widget;
}

async function show(widget, L) {
  if (config.runsInWidget) Script.setWidget(widget);
  else if (L.mini) await widget.presentSmall();
  else if (L.large) await widget.presentLarge();
  else await widget.presentMedium();
}

async function main() {
  const family = str(config.widgetFamily);
  const L = family === "small" ? smallLayout() : family === "large" ? LARGE : MEDIUM;
  try {
    await show(await buildWidget(L), L);
  } catch (e) {
    // 想定外のエラーも赤いエラー画面にせず、内容をウィジェットに出す
    console.log(str(e, "unknown error"));
    try {
      await show(messageWidget(L, "ERROR", str(e, "unknown error")), L);
    } catch (e2) {
      console.log(str(e2, "unknown error"));
    }
  }
}

await main();
Script.complete();
