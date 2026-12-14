// AI レート制限ウィジェット (Scriptable)
// 取得はClaude側で行い、このウィジェットは結果のJSONを表示するだけ。
// データ: https://raw.githubusercontent.com/ruigohk0h-bot/ai-usage-board/main/data/usage.json

const DATA_URL = "https://raw.githubusercontent.com/ruigohk0h-bot/ai-usage-board/main/data/usage.json";
const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

const FAMILY = config.widgetFamily || "systemMedium";
const COMPACT = FAMILY !== "systemLarge";

function fmtReset(iso) {
  const d = new Date(iso);
  const now = new Date();
  const base = `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAYS[d.getDay()]}) ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (COMPACT) return base;
  const diffMs = d - now;
  if (diffMs <= 0) return base + " (リセット済みのはず)";
  const hours = Math.floor(diffMs / 3600000);
  const days = Math.floor(hours / 24);
  if (days >= 1) return `${base} (あと${days}日)`;
  if (hours >= 1) return `${base} (あと${hours}時間)`;
  return `${base} (あと${Math.max(1, Math.floor(diffMs / 60000))}分)`;
}

function barImage(percent, colorHex) {
  const w = 600, h = 14, r = 7;
  const ctx = new DrawContext();
  ctx.size = new Size(w, h);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const bg = new Path();
  bg.addRoundedRect(new Rect(0, 0, w, h), r, r);
  ctx.setFillColor(new Color("#3a3a3f"));
  ctx.addPath(bg);
  ctx.fillPath();
  const filled = Math.max(r * 2, Math.round(w * Math.min(100, Math.max(0, percent)) / 100));
  if (percent > 0) {
    const fg = new Path();
    fg.addRoundedRect(new Rect(0, 0, filled, h), r, r);
    ctx.setFillColor(new Color(colorHex));
    ctx.addPath(fg);
    ctx.fillPath();
  }
  return ctx.getImage();
}

async function buildWidget() {
  const widget = new ListWidget();
  widget.backgroundColor = new Color("#17171c");
  widget.setPadding(10, 12, 8, 12);

  let data = null;
  try {
    const req = new Request(DATA_URL + "?t=" + Date.now());
    req.timeoutInterval = 15;
    data = await req.loadJSON();
  } catch (e) {
    const t = widget.addText("AI レート制限: 取得に失敗しました");
    t.textColor = Color.white();
    t.font = Font.boldSystemFont(14);
    return widget;
  }

  // ヘッダー (コンパクト時は省略して行の高さを確保)
  const head = COMPACT ? null : widget.addStack();
  if (!COMPACT) {
  head.centerAlignContent();
  const title = head.addText("AI レート制限");
  title.textColor = Color.white();
  title.font = Font.boldSystemFont(15);
  head.addSpacer();
  const upd = new Date(data.updated_at);
  const updText = head.addText(`${String(upd.getHours()).padStart(2, "0")}:${String(upd.getMinutes()).padStart(2, "0")} 時点`);
  updText.textColor = new Color("#9a9aa0");
  updText.font = Font.systemFont(11);
  }
  widget.addSpacer(COMPACT ? 0 : 8);

  for (const svc of data.services) {
    const row = widget.addStack();
    row.centerAlignContent();

    const dot = row.addText("●");
    dot.textColor = new Color(svc.color);
    dot.font = Font.systemFont(9);
    row.addSpacer(6);

    const name = row.addText(svc.name);
    name.textColor = Color.white();
    name.font = Font.boldSystemFont(12);
    row.addSpacer(6);

    if (svc.note) {
      let noteText = svc.note;
      let staleDays = -1;
      if (svc.checked_at) {
        staleDays = Math.floor((Date.now() - new Date(svc.checked_at + "T00:00:00+09:00").getTime()) / 86400000);
        if (staleDays >= 2) noteText += " (" + staleDays + "日前)";
      }
      const note = row.addText(noteText);
      note.textColor = staleDays >= 8 ? new Color("#ef4444") : staleDays >= 4 ? new Color("#f59e0b") : new Color("#9a9aa0");
      note.font = Font.systemFont(10);
    }
    row.addSpacer();

    if (svc.remaining_percent === null || svc.remaining_percent === undefined) {
      const na = row.addText(svc.extra ? svc.extra : "残り —");
      na.textColor = new Color(svc.color);
      na.font = Font.boldSystemFont(13);
    } else {
      const remLabel = row.addText("残り ");
      remLabel.textColor = new Color("#c9c9ce");
      remLabel.font = Font.systemFont(12);
      const rem = row.addText(`${svc.remaining_percent}%`);
      rem.textColor = new Color(svc.color);
      rem.font = Font.boldSystemFont(16);
      row.addSpacer(8);
      const reset = row.addText(fmtReset(svc.reset_at));
      reset.textColor = new Color("#9a9aa0");
      reset.font = Font.systemFont(9);
    }

    widget.addSpacer(2);
    if (svc.remaining_percent !== null && svc.remaining_percent !== undefined) {
      const bar = widget.addImage(barImage(svc.remaining_percent, svc.color));
      bar.imageSize = new Size(288, 5);
      bar.cornerRadius = 2;
    }
    widget.addSpacer(5);
  }

  widget.addSpacer();
  return widget;
}

const widget = await buildWidget();
if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  widget.presentMedium();
}
Script.complete();
