// AI レート制限ウィジェット (ローダー版)
// 本体スクリプトを GitHub から毎回読み込むため、貼り付けはこの1回だけ。
// 本体の更新は GitHub 側を書き換えれば自動で反映される。
const CODE_URL = "https://raw.githubusercontent.com/ruigohk0h-bot/ai-usage-board/main/scriptable/ai-rate-limit.js";
const code = await new Request(CODE_URL + "?t=" + Date.now()).loadString();
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
await new AsyncFunction(code)();
