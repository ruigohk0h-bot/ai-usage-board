// AGENTS 発射台 (Scriptable)
// 公式アプリのアイコンだけを大きく並べたランチャー。各セルのタップで、そのエージェント本人へ直接飛ぶ。
// 中サイズは横1列、小・大サイズは 2x2。
// セルごとの url は WidgetStack.url を使う (中・大サイズで有効。小サイズはウィジェット全体で1つ)。
// セル以外の余白をタップした場合や、Scriptable アプリ内で実行した場合は、
// 4つから選ぶメニューを出してそこから開く (セル個別 url が効かない環境への保険)。
//
// アイコンは assets/icons/{key}.png (App Store 公式アートワークを角丸に加工したもの)。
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
    // Cue (ai.manus.agents) のアプリ用スキーム。cue.im の公式 Web バンドルに定義されている値
    url: "manusagents://",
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
const ICON_VERSION = 1;

const FAMILY = String(config.widgetFamily || "systemMedium");
const SMALL = FAMILY === "systemSmall";
const LARGE = FAMILY === "systemLarge";

// ウィジェットの横幅の見積もり (pt)。はみ出さないよう実際より少し小さめに出す
function widgetWidth() {
  try {
    const size = Device.screenSize();
    const screen = Math.min(Number(size.width), Number(size.height));
    if (screen >= 320 && screen <= 500) return Math.floor(screen * 0.84);
  } catch (e) {
    // 取れなければ最小サイズで組む
  }
  return 292;
}

// icon は、余白と見出しを除いた領域に収まる最大の大きさ
const W = widgetWidth();
const S = LARGE
  ? { pad: 16, head: 12, headGap: 12, perRow: 2, gap: 10, icon: Math.floor((W - 68) / 2) }
  : SMALL
    ? { pad: 8, head: 0, headGap: 0, perRow: 2, gap: 6, icon: Math.floor((W * 0.46 - 22) / 2) }
    : { pad: 11, head: 10, headGap: 6, perRow: 4, gap: 7, icon: Math.floor((W - 43) / 4) };

const BG = "#17171c";
const TEXT = "#f5f5f7";
const SUB = "#b4b4bb";
const MUTED = "#85858d";
const ACCENT = "#f6a54a";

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
  tile.size = new Size(S.icon, S.icon);
  tile.backgroundColor = color(agent.tint, 0.25);
  tile.cornerRadius = Math.round(S.icon * 0.22);
  addText(tile, agent.name, Math.round(S.icon * 0.2), true, TEXT);
}

// タップ範囲はセル全体。スペーサーでアイコンを中央に置く
function addCell(row, agent, icon) {
  const cell = row.addStack();
  cell.layoutVertically();
  if (!SMALL) cell.url = agent.url;

  cell.addSpacer();
  const line = cell.addStack();
  line.layoutHorizontally();
  line.addSpacer();
  if (icon) line.addImage(icon).imageSize = new Size(S.icon, S.icon);
  else addTextTile(line, agent);
  line.addSpacer();
  cell.addSpacer();
}

function buildWidget(icons) {
  const widget = new ListWidget();
  widget.backgroundColor = color(BG);
  widget.setPadding(S.pad, S.pad, S.pad, S.pad);
  // widget.url は設定しない: セル外の余白タップは Scriptable を開き、選択メニューを出す

  if (S.head) {
    const head = widget.addStack();
    head.layoutHorizontally();
    head.centerAlignContent();
    addText(head, "●", S.head - 4, false, ACCENT);
    head.addSpacer(4);
    addText(head, "AGENTS", S.head, true, SUB);
    head.addSpacer();
    addText(head, "TAP TO LAUNCH", S.head - 1, false, MUTED);
    widget.addSpacer(S.headGap);
  }

  for (let i = 0; i < AGENTS.length; i += S.perRow) {
    if (i > 0) widget.addSpacer(S.gap);
    const row = widget.addStack();
    row.layoutHorizontally();
    AGENTS.slice(i, i + S.perRow).forEach(function (agent, n) {
      if (n > 0) row.addSpacer(S.gap);
      addCell(row, agent, icons[agent.key]);
    });
  }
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
