// AGENTS 発射台 (Scriptable)
// 公式アプリのアイコンだけを大きく並べたランチャー。各セルのタップで、そのエージェント本人へ直接飛ぶ。
// どのサイズも見出しなし・名前なしの 2x2。
// セルごとの url は WidgetStack.url を使う (中・大サイズで有効。小サイズはウィジェット全体で1つ)。
// セル以外の余白をタップした場合や、Scriptable アプリ内で実行した場合は、
// 4つから選ぶメニューを出してそこから開く (セル個別 url が効かない環境への保険)。
//
// アイコンは assets/icons/{key}.png (App Store 公式アートワークを角丸に加工したもの)。
// cue.png だけは「Cue!」の文字を外すため、顔の部分を切り抜いている。
// 一度読めたら端末に保存して使い回す。画像を差し替えたら ICON_VERSION を上げること。
// 読めなかったセルだけ、名前を書いた文字セルで表示する。描画 API (DrawContext) は使わない。

const AGENTS = [
  {
    key: "dot",
    name: "DOT",
    sub: "ChatGPT Dot",
    tint: "#3fc79e",
    // chatgpt.com の /dots は ChatGPT アプリのユニバーサルリンク対象
    url: "https://chatgpt.com/dots?id=2787aeb64ed246ecd1ad9fc9f0051cc46aa8d9679f6a08795836c58194365f50~6b1f90c153e083e883cfd34097f6831e",
  },
  {
    key: "duet",
    name: "DUET",
    sub: "Claude Duet",
    tint: "#e0896a",
    // claude.ai の /duet は Duet アプリ (com.anthropic.aibo) のユニバーサルリンク対象
    url: "https://claude.ai/duet",
  },
  {
    key: "cue",
    name: "CUE",
    sub: "Cue by Manus",
    tint: "#e6dccd",
    // Cue (ai.manus.agents) は直起動リンクを確認できていないため、公式ページ経由。
    // cue.im の apple-app-site-association は /s/* /u/* /g/* /template/* /invite/chat/* のみが
    // アプリ対象で、ルート "/" は含まれない = https://cue.im は Web(ダウンロード案内)ページとして開く。
    url: "https://cue.im",
  },
  {
    key: "gemini",
    name: "GEMINI",
    sub: "Google Gemini",
    tint: "#8aa2ff",
    // gemini.google.com の /chat は Gemini アプリ (com.google.gemini) のユニバーサルリンク対象
    url: "https://gemini.google.com/chat",
  },
];

const ICON_BASE = "https://raw.githubusercontent.com/ruigohk0h-bot/ai-usage-board/main/assets/icons/";
const ICON_VERSION = 3;

// Scriptable の値は "small" / "medium" / "large" ("systemSmall" ではない)
const FAMILY = String(config.widgetFamily || "medium");
const SMALL = FAMILY === "small";
const LARGE = FAMILY === "large";

// iPhone の画面幅 (pt)。取れない・iPhone 以外なら 0
function phoneWidth() {
  try {
    const size = Device.screenSize();
    const w = Math.min(Number(size.width), Number(size.height));
    return w >= 320 && w <= 500 ? w : 0;
  } catch (e) {
    return 0;
  }
}

// ウィジェットの縦横の見積もり。はみ出さないよう、実際の枠より必ず小さめに出す
const SHORT = Math.max(136, Math.floor(phoneWidth() * 0.37)); // 小サイズの縦横、中サイズの高さ
const WIDE = Math.max(284, Math.floor(phoneWidth() * 0.82)); // 中・大サイズの横幅
const WIDTH = SMALL ? SHORT : WIDE;
const HEIGHT = LARGE ? WIDE : SHORT;

// 長さ指定なしの addSpacer() は、最小でも 8pt ほど場所を取ることがある。
// その分 (FLEX) も必ず計算に入れる。入れないと実機で端が切れる
const FLEX = 8;
const MARGIN = 12; // 枠からアイコンまでの余白 (FLEX を含む)
const GAP = LARGE ? 10 : 8;
const ICON = Math.floor((HEIGHT - MARGIN * 2 - GAP) / 2);
const CELL = Math.floor((WIDTH - MARGIN * 2 - GAP) / 2); // セル (タップ範囲) の幅

const BG = "#17171c";
const TEXT = "#f5f5f7";

function color(hex, alpha) {
  return new Color(String(hex || TEXT), alpha === undefined ? 1 : alpha);
}

function addText(stack, value, size, bold, hex) {
  const t = stack.addText(String(value));
  t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  t.textColor = color(hex);
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.6;
  return t;
}

// ---- アイコン ----------------------------------------------------------
function isImage(img) {
  return !!img && !!img.size && img.size.width > 0;
}

// 端末の保存分 → ネットワーク の順。どちらも駄目なら null (文字セルになる)
async function loadIcon(key) {
  let fm = null, path = "";
  try {
    fm = FileManager.local();
    path = fm.joinPath(fm.documentsDirectory(), "agents-icon-" + key + "-v" + ICON_VERSION + ".png");
    if (fm.fileExists(path)) {
      const saved = fm.readImage(path);
      if (isImage(saved)) return saved;
    }
  } catch (e) {
    // 保存分が読めなければネットワークから取り直す
  }
  try {
    const req = new Request(ICON_BASE + key + ".png?v=" + ICON_VERSION);
    req.timeoutInterval = 10;
    const img = await req.loadImage();
    if (!isImage(img)) return null;
    try { if (fm && path) fm.writeImage(path, img); } catch (e) { /* 保存できなくても表示は続ける */ }
    return img;
  } catch (e) {
    return null;
  }
}

async function loadIcons() {
  const images = await Promise.all(AGENTS.map(function (a) { return loadIcon(a.key); }));
  const icons = {};
  AGENTS.forEach(function (a, i) { icons[a.key] = images[i]; });
  return icons;
}

// ---- 表示 --------------------------------------------------------------
// 画像が読めなかったときの文字セル。アイコンと同じ大きさ
function addTextTile(line, agent) {
  const tile = line.addStack();
  tile.layoutHorizontally();
  tile.centerAlignContent();
  tile.size = new Size(ICON, ICON);
  tile.backgroundColor = color(agent.tint, 0.25);
  tile.cornerRadius = Math.round(ICON * 0.22);
  addText(tile, agent.name, Math.round(ICON * 0.2), true, TEXT);
}

// セルは固定サイズ。幅に余裕がある中サイズだけ、左右のスペーサーでアイコンを中央に置く
function addCell(row, agent, icon) {
  const cell = row.addStack();
  cell.layoutHorizontally();
  cell.centerAlignContent();
  cell.size = new Size(CELL, ICON);
  if (!SMALL) cell.url = agent.url;

  const roomy = CELL >= ICON + FLEX * 2;
  if (roomy) cell.addSpacer();
  if (icon) cell.addImage(icon).imageSize = new Size(ICON, ICON);
  else addTextTile(cell, agent);
  if (roomy) cell.addSpacer();
}

function buildWidget(icons) {
  const widget = new ListWidget();
  widget.backgroundColor = color(BG);
  const pad = MARGIN - FLEX; // 残りは外周のスペーサーが受け持つ
  widget.setPadding(pad, pad, pad, pad);
  // widget.url は設定しない: セル外の余白タップは Scriptable を開き、選択メニューを出す

  widget.addSpacer();
  for (let i = 0; i < AGENTS.length; i += 2) {
    if (i > 0) widget.addSpacer(GAP);
    const row = widget.addStack();
    row.layoutHorizontally();
    row.addSpacer();
    AGENTS.slice(i, i + 2).forEach(function (agent, n) {
      if (n > 0) row.addSpacer(GAP);
      addCell(row, agent, icons[agent.key]);
    });
    row.addSpacer();
  }
  widget.addSpacer();
  return widget;
}

// アプリ内実行 (またはセル外タップ) 時: 4つから選んで開く
async function presentMenu() {
  const alert = new Alert();
  alert.title = "AGENTS";
  alert.message = "Launch an agent";
  for (const a of AGENTS) alert.addAction(`${a.name} · ${a.sub}`);
  alert.addCancelAction("Cancel");
  const i = await alert.presentSheet();
  if (i >= 0 && i < AGENTS.length) Safari.open(AGENTS[i].url);
}

if (config.runsInWidget) {
  let widget;
  try {
    widget = buildWidget(await loadIcons());
  } catch (e) {
    console.log(String(e));
    widget = buildWidget({}); // 画像まわりの想定外エラーでも、文字セルで必ず出す
  }
  Script.setWidget(widget);
} else {
  await presentMenu();
}
Script.complete();
