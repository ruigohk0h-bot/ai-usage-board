// あなたの番ですボード (Scriptable)
// 「MUSEが人間の判断・承認を待っているもの」だけを表示する。
// データ取得はClaude側で行い、このウィジェットは結果のJSONを表示するだけ。
// データ: https://raw.githubusercontent.com/ruigohk0h-bot/ai-usage-board/main/data/attention.json
//
// item の形式:
// { "id": "一意なID", "source_label": "承認", "title": "何が待っているか",
//   "since": "2026-12-16T01:00:00+09:00", "level": "normal" | "urgent" }

const DATA_URL = "https://raw.githubusercontent.com/ruigohk0h-bot/ai-usage-board/main/data/attention.json";

const FAMILY = config.widgetFamily || "systemMedium";
const LARGE = FAMILY === "systemLarge";

function agoText(iso) {
  const t = new Date(iso).getTime();
  if (isNaN(t)) return "";
  const mins = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (mins < 1) return "たった今";
  if (mins < 60) return `${mins}分前から`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}時間前から`;
  return `${Math.floor(hours / 24)}日前から`;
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
    const t = widget.addText("あなたの番です: 取得に失敗しました");
    t.textColor = Color.white();
    t.font = Font.boldSystemFont(14);
    return widget;
  }

  const items = Array.isArray(data.items) ? data.items : [];

  // ヘッダー
  const head = widget.addStack();
  head.centerAlignContent();
  const title = head.addText("あなたの番です");
  title.textColor = Color.white();
  title.font = Font.boldSystemFont(15);
  head.addSpacer();
  const count = head.addText(items.length === 0 ? "待ちなし" : `${items.length}件`);
  count.textColor = items.length === 0 ? new Color("#9a9aa0") : new Color("#fbbf24");
  count.font = Font.boldSystemFont(15);
  widget.addSpacer(6);

  if (items.length === 0) {
    const ok = widget.addText("いま、MUSEはあなたの判断待ちをしていません。");
    ok.textColor = new Color("#d4d4d8");
    ok.font = Font.systemFont(12);
    widget.addSpacer();
    const upd = new Date(data.updated_at);
    if (!isNaN(upd.getTime())) {
      const u = widget.addText(`最終確認 ${upd.getMonth() + 1}/${upd.getDate()} ${String(upd.getHours()).padStart(2, "0")}:${String(upd.getMinutes()).padStart(2, "0")}`);
      u.textColor = new Color("#9a9aa0");
      u.font = Font.systemFont(10);
    }
    return widget;
  }

  const maxRows = LARGE ? 8 : 4;
  for (const item of items.slice(0, maxRows)) {
    const row = widget.addStack();
    row.centerAlignContent();
    const urgent = item.level === "urgent";
    const badge = row.addText(urgent ? "至急" : (item.source_label || "待ち"));
    badge.textColor = urgent ? new Color("#f87171") : new Color("#fbbf24");
    badge.font = Font.boldSystemFont(11);
    row.addSpacer(6);
    const body = row.addStack();
    body.layoutVertically();
    const ttl = body.addText(item.title || "");
    ttl.textColor = Color.white();
    ttl.font = Font.semiboldSystemFont(12);
    ttl.lineLimit = 2;
    const ago = agoText(item.since);
    if (ago) {
      const a = body.addText(ago);
      a.textColor = new Color("#9a9aa0");
      a.font = Font.systemFont(10);
    }
    widget.addSpacer(4);
  }
  if (items.length > maxRows) {
    const more = widget.addText(`…ほか ${items.length - maxRows} 件`);
    more.textColor = new Color("#9a9aa0");
    more.font = Font.systemFont(11);
  }
  return widget;
}

const widget = await buildWidget();
if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium();
}
Script.complete();
