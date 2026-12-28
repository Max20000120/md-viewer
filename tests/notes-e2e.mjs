// 啟動真正的程式，用滑鼠和鍵盤寫意見、複製給 AI，並檢查文件改了之後意見還在對的地方。
// 用法：node tests/notes-e2e.mjs <程式> <輸出資料夾>
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [exe, out] = process.argv.slice(2);
const work = join(out, "意見測試");
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const doc = join(work, "企劃.md");
const other = join(work, "別份.md");
const PORT = 9349;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, info = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(info)}`}`);
};

let text = `# 讀書會企劃

每個月一次，輪流選書。

- 事前提醒大家
- 準備討論題目

| 月份 | 地點 |
|---|---|
| 一月 | 線上 |
| 三月 | 咖啡廳 |

\`\`\`js
start();
\`\`\`

\`\`\`mermaid
flowchart LR
  A[選書] --> B[討論]
\`\`\`

${Array.from({ length: 30 }, (_, i) => `填充段落 ${i}。`).join("\n\n")}
`;
writeFileSync(doc, text);
writeFileSync(other, "# 別份\n\n另一份的內容。\n");
const edit = (from, to) => writeFileSync(doc, (text = text.replace(from, to)));

const env = {
  ...process.env,
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
  WEBVIEW2_USER_DATA_FOLDER: join(out, "webview-data-notes"),
};
rmSync(env.WEBVIEW2_USER_DATA_FOLDER, { recursive: true, force: true });
let app, exited, send, js;
const errors = [];
async function launch(...args) {
  app = spawn(exe, args, { env, stdio: "ignore" });
  exited = new Promise((r) => app.once("exit", r));
  let page;
  for (let i = 0; i < 100 && !page; i++) {
    try {
      page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === "page" && /tauri/.test(t.url));
    } catch {}
    if (!page) await sleep(100);
  }
  if (!page) throw new Error("連不上程式的除錯埠");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const wait = new Map();
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(m.data);
    if (d.id) wait.get(d.id)?.(d);
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
  });
  send = (method, params = {}) => new Promise((r) => {
    wait.set(++id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
  js = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
    return r.result.result.value;
  };
  await send("Runtime.enable");
  // 不動到使用者真正的剪貼簿。
  await js(`navigator.clipboard.writeText = async (t) => { window.copied = t; }`);
}
const until = async (expression, ms = 8000) => {
  const end = Date.now() + ms;
  let v;
  while (!(v = await js(expression)) && Date.now() < end) await sleep(50);
  return v;
};
const shot = async (name) => writeFileSync(join(out, name), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
const mouse = (type, x, y, more = {}) => send("Input.dispatchMouseEvent", { type, x, y, ...more });
/** 文件裡的東西先捲到看得見的地方，才點得到。 */
const center = (expression) => js(`(() => { const e = (${expression}); if (e.closest('#doc')) e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return [b.left + Math.min(b.width / 2, 40), b.top + b.height / 2]; })()`);
const move = async (expression) => {
  await mouse("mouseMoved", ...(await center(expression)));
  await sleep(60);
};
const click = async (expression) => {
  const [x, y] = await center(expression);
  await mouse("mouseMoved", x, y);
  for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, x, y, { button: "left", clickCount: 1 });
  await sleep(60);
};
const key = async (k, code, modifiers = 0) => {
  for (const type of ["keyDown", "keyUp"])
    await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: { Enter: 13, Escape: 27 }[k] ?? k.toUpperCase().charCodeAt(0), modifiers });
};
const type = (t) => send("Input.insertText", { text: t });
const find = (selector, t) => `[...document.querySelectorAll('#doc ${selector}')].find(e => e.textContent.trim() === ${JSON.stringify(t)})`;
const buttonIn = (card, label) => `[...document.querySelectorAll('.note-card')].find(c => c.textContent.includes(${JSON.stringify(card)}))?.querySelectorAll('button')?.values().find(b => b.textContent === ${JSON.stringify(label)})`;
/** 用滑鼠從一段文字拖到另一段文字，把中間反白。 */
const drag = async (from, a, to, b) => {
  const spots = await js(`(() => {
    const text = (e) => document.createTreeWalker(e, NodeFilter.SHOW_TEXT).nextNode();
    const at = (e, i) => { const r = document.createRange(); r.setStart(text(e), i); r.setEnd(text(e), i + 1); const c = r.getBoundingClientRect(); return [c.left + 1, c.top + c.height / 2]; };
    (${from}).scrollIntoView({ block: 'center' });
    return [at(${from}, ${a}), at(${to}, ${b})];
  })()`);
  await mouse("mouseMoved", ...spots[0]);
  await mouse("mousePressed", ...spots[0], { button: "left", buttons: 1, clickCount: 1 });
  await mouse("mouseMoved", ...spots[1], { button: "left", buttons: 1 });
  await sleep(60);
  const during = await js(adding);
  await mouse("mouseReleased", ...spots[1], { button: "left", clickCount: 1 });
  await sleep(100);
  return during;
};
/** 點三下選整段。 */
const pickAll = async (expression) => {
  const [x, y] = await center(expression);
  await mouse("mouseMoved", x, y);
  for (const clickCount of [1, 2, 3])
    for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, x, y, { button: "left", buttons: +(type === "mousePressed"), clickCount });
  await sleep(100);
};
const adding = `!document.querySelector('#note-add').hidden`;
const cards = `[...document.querySelectorAll('.note .note-text')].map(e => e.textContent).join('|')`;
const count = `document.querySelector('#notes-count').textContent`;
/** 意見前面那一段是誰。 */
const above = (t) => js(`(() => { let e = [...document.querySelectorAll('.note')].find(n => n.textContent.includes(${JSON.stringify(t)}))?.previousElementSibling; return e?.innerText.trim().replace(/\\s+/g, ' '); })()`);
const write = async (target, t) => {
  await pickAll(target);
  await click(`document.querySelector('#note-add')`);
  await type(t);
  await click(`document.querySelector('.note-ok')`);
};
const p = find("p", "每個月一次，輪流選書。");

/** 在設定的主題選單選一項。 */
const pickTheme = (name) => js(`(() => { const s = document.querySelector('#theme'); s.value = ${JSON.stringify(name)}; s.dispatchEvent(new Event('change')); })()`);

try {
  await launch(doc, other, doc);
  await until(`document.querySelector('#doc h1')?.textContent === '讀書會企劃' && !!document.querySelector('.mermaid svg')`, 15000);
  // 第一次開啟的提醒在 e2e.mjs 檢查。
  await until(`document.querySelector('#default-app').open`);
  await js(`document.querySelector('#default-app form button').click()`);
  await pickTheme("亮白");

  await move(p);
  check("沒有反白就什麼都不會出現", !(await js(adding)) && await js(`document.querySelector('#notes-bar').hidden`));
  await shot("n1-off.png");

  const during = await drag(p, 3, p, 5);
  check("反白途中不出現，放開滑鼠才出現按鈕", !during && await js(adding), [during, await js(adding)]);
  check("按鈕就在反白的字旁邊，沒有蓋住", await js(`(() => { const b = document.querySelector('#note-add').getBoundingClientRect(); const s = getSelection().getRangeAt(0).getBoundingClientRect(); return b.top >= s.bottom && b.top - s.bottom < 12 && Math.abs((b.left + b.right) / 2 - s.right) < 4; })()`));
  await shot("n2-picked.png");
  await click(find("h1", "讀書會企劃"));
  await sleep(100);
  check("點一下取消反白，按鈕就收起來", !(await js(adding)));

  await drag(p, 3, p, 5);
  await click(`document.querySelector('#note-add')`);
  check("寫的時候看得到反白的字", await js(`document.querySelector('.editing .note-was').textContent`) === "「一次」", await js(`document.querySelector('.editing')?.textContent`));
  await type("講清楚是哪一次");
  await click(`document.querySelector('.note-ok')`);
  check("反白幾個字時，意見上看得到是哪幾個字", (await js(cards)) === "「一次」講清楚是哪一次", await js(cards));
  await click(`document.querySelector('#notes-copy')`);
  check("複製時附上反白的字，前面沒有多餘的話", (await js(`window.copied`)) === "1. 第 3 行「每個月一次，輪流選書。」的「一次」\n   → 講清楚是哪一次\n", await js(`window.copied`));
  await click(buttonIn("講清楚是哪一次", "刪除"));

  await drag(find("p", "填充段落 1。"), 2, find("p", "填充段落 3。"), 4);
  await click(`document.querySelector('#note-add')`);
  await type("合成一段");
  await click(`document.querySelector('.note-ok')`);
  check("一次選好幾段，意見放在最後一段下面", (await above("合成一段")) === "填充段落 3。", await above("合成一段"));
  await shot("n2-span.png");
  await click(`document.querySelector('#notes-copy')`);
  check("好幾段的行號有頭有尾", /^1\. 第 (\d+) 到 \d+ 行「段落 1。 填充段落 2。 填充段落」\n/.test(await js(`window.copied`)), await js(`window.copied`));
  await click(buttonIn("合成一段", "刪除"));
  check("意見刪光後，右下角的按鈕也收起來", await js(`document.querySelector('#notes-bar').hidden`));

  await pickAll(p);
  await click(`document.querySelector('#note-add')`);
  check("按下去就能打字", await js(`document.activeElement.tagName`) === "TEXTAREA");
  await type("改成兩個月一次");
  await key("n", "KeyN");
  await key("x", "KeyX");
  await shot("n3-typing.png");

  // 打字打到一半，AI 剛好存檔。
  edit("# 讀書會企劃\n", "# 讀書會企劃\n\nAI 在前面加了一段。\n");
  await until(`!!(${find("p", "AI 在前面加了一段。")})`);
  await sleep(200);
  check("打字時文件更新，內容和游標都還在", await js(`document.activeElement.tagName === 'TEXTAREA' && document.activeElement.value.startsWith('改成兩個月一次')`), await js(`document.activeElement.tagName + document.activeElement.value`));
  check("打字時不會觸發快速鍵", await js(`!document.querySelector('#changes').hidden`));
  await js(`document.activeElement.value = '改成兩個月一次'`);
  await key("Enter", "Enter", 2);
  check("Ctrl+Enter 加入，放在那一段下面", (await js(cards)) === "改成兩個月一次" && (await above("改成兩個月一次")) === "每個月一次，輪流選書。", [await js(cards), await above("改成兩個月一次")]);

  await write(find("tr", await js(`[...document.querySelectorAll('#doc tr')].at(-1).textContent.trim()`)), "地點改成線上");
  check("表格的列", (await above("地點改成線上")) === "三月 咖啡廳", await above("地點改成線上"));
  await write(find(".item", "事前提醒大家"), "寫清楚是幾天前");
  check("清單項目", (await above("寫清楚是幾天前")) === "事前提醒大家", await above("寫清楚是幾天前"));
  await write(`document.querySelector('.codeblock')`, "加上註解");
  await write(`document.querySelector('.mermaid')`, "多畫一步");
  await sleep(200);
  check("數量", (await js(count)) === "5 則意見", await js(count));
  await shot("n4-cards.png");

  await click(`document.querySelector('#notes-copy')`);
  const want = [
    "1. 第 5 行「每個月一次，輪流選書。」", "   → 改成兩個月一次", "",
    "2. 第 7 行「事前提醒大家」", "   → 寫清楚是幾天前", "",
    "3. 第 13 行「三月 咖啡廳」的「三月」", "   → 地點改成線上", "",
    "4. 第 15 行「start();」", "   → 加上註解", "",
    "5. 第 19 行「flowchart LR A[選書] --> B[討論]」的「選書」", "   → 多畫一步", "",
  ].join("\n");
  check("複製的內容照文件順序，行號正確", (await js(`window.copied`)) === want, await js(`window.copied`));
  check("複製後按鈕會說", (await js(`document.querySelector('#notes-copy').textContent`)).startsWith("已複製"));
  check("完全沒動到檔案", readFileSync(doc, "utf8") === text);

  // 搜尋不該找到自己寫的意見。
  await key("f", "KeyF", 2);
  await type("地點改成線上");
  await sleep(100);
  check("搜尋文件時不會找到意見", (await js(`document.querySelector('#find-count').textContent`)) === "找不到");
  await key("Escape", "Escape");

  // AI 照意見改完
  edit("| 三月 | 咖啡廳 |", "| 三月 | 線上 |");
  edit("- 事前提醒大家\n", "");
  check("那段改了會說，並附上原文", await until(`${cards}.includes('這段已經改了，原本是「三月 咖啡廳」')`), await js(cards));
  check("那段刪了也會說", await js(`${cards}.includes('這段已經不在了，原本是「事前提醒大家」')`), await js(cards));
  check("數量分開算", (await js(count)) === "3 則意見，2 則已經改過", await js(count));
  await js(`document.querySelector('#scroll').scrollTop = 0`);
  await sleep(200);
  await shot("n5-changed.png");
  await click(`document.querySelector('#notes-copy')`);
  check("改過的不會重複交給 AI", (await js(`window.copied`)).match(/^\d+\. /gm)?.length === 3 && !(await js(`window.copied`)).includes("地點改成線上"), await js(`window.copied`));
  await click(buttonIn("地點改成線上", "還要改"));
  check("按還要改，就會再算進去", (await js(count)) === "4 則意見，1 則已經改過", await js(count));
  await click(buttonIn("事前提醒大家", "刪除"));
  check("刪除一則", (await js(count)) === "4 則意見", await js(count));
  await click(buttonIn("改成兩個月一次", "修改"));
  await js(`document.activeElement.select()`);
  await type("改成三個月一次");
  await click(`document.querySelector('.note-ok')`);
  check("修改一則", (await js(cards)).startsWith("改成三個月一次|"), await js(cards));
  await pickAll(p);
  await click(`document.querySelector('#note-add')`);
  await type("不要了");
  await key("Escape", "Escape");
  check("Esc 取消", !(await js(cards)).includes("不要了") && await js(`!document.querySelector('.editing')`));

  // 換分頁
  const tab = (name) => `[...document.querySelectorAll('.tab .pick')].find(b => b.textContent === ${JSON.stringify(name)})`;
  await pickAll(find("h1", "讀書會企劃"));
  await click(`document.querySelector('#note-add')`);
  await type("寫到一半就換分頁");
  await click(tab("別份.md"));
  await until(`document.querySelector('#doc h1')?.textContent === '別份'`);
  check("別份文件沒有這些意見", (await js(cards)) === "" && await js(`document.querySelector('#notes-bar').hidden`), await js(cards));
  await click(tab("企劃.md"));
  await until(`document.querySelector('#doc h1')?.textContent === '讀書會企劃'`);
  check("換分頁時，寫到一半的有存起來", (await js(cards)).startsWith("寫到一半就換分頁|"), await js(cards));

  await pickTheme("石墨");
  await sleep(300);
  await shot("n6-dark.png");
  await sleep(500);
  app.kill();
  await exited;
  await sleep(1500);

  await launch();
  await until(`document.querySelector('#doc h1')?.textContent === '讀書會企劃'`);
  check("重開後意見還在", await until(`${cards}.split('|').length === 5`) && (await js(count)) === "5 則意見", await js(cards));
  await click(`document.querySelector('#notes-clear')`);
  check("清除要按兩次", (await js(cards)) !== "" && (await js(`document.querySelector('#notes-clear').textContent`)) === "再按一次就清除");
  await click(`document.querySelector('#notes-clear')`);
  check("全部清除，不留東西", (await js(cards)) === "" && await js(`document.querySelector('#notes-bar').hidden`) && await js(`Object.keys(localStorage).every(k => !k.startsWith('notes:'))`));
  check("沒有程式錯誤", errors.length === 0, errors);
} catch (e) {
  failed++;
  console.log("FAIL 測試中斷", e.message);
} finally {
  app.kill();
  await exited;
}
console.log(failed ? `${failed} 項失敗` : "全部通過");
process.exit(failed ? 1 : 0);
