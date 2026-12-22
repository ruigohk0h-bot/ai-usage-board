// AI ニュース (ローダー版)
// 本体スクリプトを GitHub から毎回読み込むため、貼り付けはこの1回だけ。
// 本体の更新は GitHub 側を書き換えれば自動で反映される。
const CODE_URL = "https://raw.githubusercontent.com/ruigohk0h-bot/ai-usage-board/main/scriptable/ainews.js";
const fm = FileManager.local();
const saved = fm.joinPath(fm.documentsDirectory(), "ainews-code.txt");
let code = "";
try {
  code = await new Request(CODE_URL + "?t=" + Date.now()).loadString();
  if (!code.includes("Script.complete()")) throw new Error("unexpected code");
  fm.writeString(saved, code);
} catch (e) {
  // 圏外などで取れないときは、前回取れた本体で動かす
  if (!String(code).includes("Script.complete()")) code = fm.fileExists(saved) ? fm.readString(saved) : "";
}
if (code) {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  await new AsyncFunction(code)();
} else {
  const widget = new ListWidget();
  widget.addText("ニュースを取得できませんでした");
  if (config.runsInWidget) Script.setWidget(widget);
  else await widget.presentMedium();
  Script.complete();
}
