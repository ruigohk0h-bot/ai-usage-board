// AGENTS 発射台 (Scriptable)
// 中サイズ 2x2 のランチャー。各セルのタップで、そのエージェント本人へ直接飛ぶ。
// セルごとの url は WidgetStack.url を使う (中・大サイズで有効。小サイズはウィジェット全体で1つ)。
// セル以外の余白をタップした場合や、Scriptable アプリ内で実行した場合は、
// 4つから選ぶメニューを出してそこから開く (セル個別 url が効かない環境への保険)。
//
// デザイン: YOUR MOVE / USAGE ボードと同系のウォームチャコール。
// サービスごとの色は各セルにごく薄く乗せる程度に留め、全体の統一感を優先。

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

const FAMILY = config.widgetFamily || "systemMedium";
const LARGE = FAMILY === "systemLarge";
const SMALL = FAMILY === "systemSmall";

const C = {
  bgTop: "#1d1b1f",
  bgBottom: "#111013",
  text: "#f5f5f7",
  sub: "#b4b4bb",
  muted: "#85858d",
};
const col = (hex, a) => new Color(hex, a === undefined ? 1 : a);

function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function rgbToHex(r, g, b) {
  return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

function backgroundImage() {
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
  ctx.setFillColor(col("#ffffff", 0.05));
  ctx.fillRect(new Rect(0, 0, W, 2));
  return ctx.getImage();
}

// セル右上の小さな「↗」をパスで描く (フォント依存なし)
function arrowImage(hex) {
  const S = 48;
  const ctx = new DrawContext();
  ctx.size = new Size(S, S);
  ctx.opaque = false;
  ctx.respectScreenScale = false;
  const p = new Path();
  p.move(new Point(S * 0.26, S * 0.74));
  p.addLine(new Point(S * 0.72, S * 0.28));
  p.move(new Point(S * 0.36, S * 0.26));
  p.addLine(new Point(S * 0.74, S * 0.26));
  p.addLine(new Point(S * 0.74, S * 0.64));
  ctx.addPath(p);
  ctx.setStrokeColor(col(hex, 0.9));
  ctx.setLineWidth(5);
  ctx.strokePath();
  return ctx.getImage();
}

function addText(stack, str, font, color, scale) {
  const t = stack.addText(String(str));
  t.font = font;
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = scale || 0.7;
  return t;
}

function addCell(row, agent, S) {
  const cell = row.addStack();
  cell.layoutHorizontally();
  cell.backgroundColor = col(agent.tint, 0.11);
  cell.cornerRadius = S.radius;
  cell.setPadding(S.padV, 0, S.padV, S.padH);
  cell.centerAlignContent();
  if (!SMALL) cell.url = agent.url;

  const bar = cell.addStack();
  bar.size = new Size(3, S.barH);
  bar.backgroundColor = col(agent.tint, 0.95);
  bar.cornerRadius = 1.5;
  cell.addSpacer(S.gap);

  const body = cell.addStack();
  body.layoutVertically();
  addText(body, agent.name, Font.heavySystemFont(S.name), col(C.text), 0.6);
  if (S.sub) {
    body.addSpacer(1);
    addText(body, agent.sub, Font.mediumSystemFont(S.sub), col(C.sub), 0.7);
  }

  cell.addSpacer();
  const arrowWrap = cell.addStack();
  arrowWrap.layoutVertically();
  const a = arrowWrap.addImage(arrowImage(agent.tint));
  a.imageSize = new Size(S.arrow, S.arrow);
  arrowWrap.addSpacer();
  return cell;
}

function buildWidget() {
  const widget = new ListWidget();
  widget.backgroundColor = new Color(C.bgBottom);
  widget.backgroundImage = backgroundImage();
  // widget.url は設定しない: セル外の余白タップは Scriptable を開き、選択メニューを出す

  const S = LARGE
    ? { pad: 16, head: 12, name: 30, sub: 12, radius: 18, padV: 30, padH: 14, gap: 12, barH: 54, arrow: 16, rowGap: 10, colGap: 10 }
    : SMALL
      ? { pad: 10, head: 0, name: 14, sub: 0, radius: 11, padV: 8, padH: 6, gap: 6, barH: 18, arrow: 9, rowGap: 6, colGap: 6 }
      : { pad: 11, head: 10, name: 20, sub: 9, radius: 13, padV: 8, padH: 9, gap: 9, barH: 30, arrow: 10, rowGap: 7, colGap: 7 };

  widget.setPadding(S.pad, S.pad, S.pad, S.pad);

  if (S.head) {
    const head = widget.addStack();
    head.centerAlignContent();
    addText(head, "●", Font.systemFont(S.head - 4), col("#f6a54a"));
    head.addSpacer(4);
    addText(head, "AGENTS", Font.heavySystemFont(S.head), col(C.sub));
    head.addSpacer();
    addText(head, "TAP TO LAUNCH", Font.mediumSystemFont(S.head - 1), col(C.muted));
    widget.addSpacer(LARGE ? 12 : 6);
  }

  for (let r = 0; r < 2; r++) {
    if (r > 0) widget.addSpacer(S.rowGap);
    const row = widget.addStack();
    row.layoutHorizontally();
    addCell(row, AGENTS[r * 2], S);
    row.addSpacer(S.colGap);
    addCell(row, AGENTS[r * 2 + 1], S);
  }
  if (LARGE) widget.addSpacer();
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
  Script.setWidget(buildWidget());
} else {
  await presentMenu();
}
Script.complete();
