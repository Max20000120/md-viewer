// 啟動真正的程式，走一次匯出 PDF，連 Windows 的存檔視窗也照實際流程按。
// 用法：node tests/pdf-e2e.mjs <程式> <輸出資料夾>
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [exe, out] = process.argv.slice(2);
const work = join(out, "匯出測試");
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const doc = join(work, "報告.md");
const PORT = 9348;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, info = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(info)}`}`);
};

writeFileSync(join(work, "圖.svg"), '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect width="600" height="200" fill="#4a90d9"/><text x="40" y="110" font-size="40" fill="#fff">本機圖片</text></svg>');
const text = `# 匯出測試

跳到[最後一節](#最後一節)，看[別份](另一份.md)，或到[網站](https://example.com/)。這一段會被修改。

## 很寬的表格

| ${Array.from({ length: 12 }, (_, i) => `欄位名稱 ${i + 1}`).join(" | ")} |
|${"---|".repeat(12)}
${Array.from({ length: 40 }, (_, r) => `| ${Array.from({ length: 12 }, (_, i) => `第 ${r + 1} 列內容 ${i + 1}`).join(" | ")} |`).join("\n")}

## 程式碼

\`\`\`js
const long = "${"很長的一行 abcdefghij ".repeat(20)}結尾";
${Array.from({ length: 70 }, (_, i) => `console.log("第 ${i + 1} 行");`).join("\n")}
\`\`\`

<details><summary>收起來的內容</summary>

這段平常看不到。

</details>

## 圖表

\`\`\`mermaid
flowchart LR
  A[AI 寫檔] --> B{檔案變了?}
  B -- 是 --> C[自動更新]
  B -- 否 --> A
\`\`\`

\`\`\`mermaid
sequenceDiagram
  使用者->>程式: 按匯出
  程式-->>使用者: PDF
\`\`\`

\`\`\`mermaid
classDiagram
  動物 <|-- 貓
  動物 : +int 年齡
\`\`\`

\`\`\`mermaid
flowchart TD
${Array.from({ length: 30 }, (_, i) => `  N${i}[步驟 ${i + 1}] --> N${i + 1}[步驟 ${i + 2}]`).join("\n")}
\`\`\`

![本機](圖.svg)

![遠端圖](https://example.com/a.png)

- [x] 完成
- [ ] 未完成

> 引用

## 最後一節

結束。
`;
writeFileSync(doc, text);

const env = {
  ...process.env,
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
  WEBVIEW2_USER_DATA_FOLDER: join(out, "webview-data-pdf"),
};
rmSync(env.WEBVIEW2_USER_DATA_FOLDER, { recursive: true, force: true });
const app = spawn(exe, [doc], { env, stdio: "ignore" });
const exited = new Promise((r) => app.once("exit", r));

/** 等存檔視窗出現，按下指定的按鈕（1 是存檔，2 是取消）。 */
const answer = (button) => new Promise((resolve) => {
  const script = `
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$native = Add-Type -PassThru -Name Native -Namespace Test -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'
$A = [System.Windows.Automation.AutomationElement]; $T = [System.Windows.Automation.TreeScope]
function Test-Is($property, $value) { New-Object System.Windows.Automation.PropertyCondition($property, $value) }
$end = (Get-Date).AddSeconds(10)
while ((Get-Date) -lt $end) {
  foreach ($w in $A::RootElement.FindAll($T::Children, (Test-Is $A::ProcessIdProperty ${app.pid}))) {
    $box = $w.FindFirst($T::Children, (Test-Is $A::ClassNameProperty '#32770'))
    $b = if ($box) { $box.FindFirst($T::Children, (Test-Is $A::AutomationIdProperty '${button}')) }
    if ($b) {
      Start-Sleep -Milliseconds 300
      # 0x111 是 WM_COMMAND，跟按下按鈕一樣，而且不必搶滑鼠和焦點
      [void]$native::PostMessage([IntPtr]$box.Current.NativeWindowHandle, 0x111, [IntPtr]${button}, [IntPtr]::Zero)
      'ok'
      exit
    }
  }
  Start-Sleep -Milliseconds 200
}
'no dialog'`;
  const ps = spawn("powershell", ["-NoProfile", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { stdio: ["ignore", "pipe", "inherit"] });
  let said = "";
  ps.stdout.on("data", (d) => (said += d));
  ps.once("close", () => resolve(said.trim()));
});

try {
  let page;
  for (let i = 0; i < 100 && !page; i++) {
    try {
      page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === "page" && /tauri/.test(t.url));
    } catch {}
    if (!page) await sleep(100);
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const wait = new Map();
  const errors = [];
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(m.data);
    if (d.id) wait.get(d.id)?.(d);
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description);
  });
  const send = (method, params = {}) => new Promise((r) => {
    wait.set(++id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const js = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result.result.value;
  const until = async (expression, ms = 10000) => {
    const end = Date.now() + ms;
    let v;
    while (!(v = await js(expression)) && Date.now() < end) await sleep(50);
    return v;
  };
  await send("Runtime.enable");
  const toast = `document.querySelector('#toast').textContent`;
  const charts = `document.querySelectorAll('#doc .mermaid svg').length`;
  /** 在設定的主題選單選一項。 */
  const pickTheme = (name) => js(`(() => { const s = document.querySelector('#theme'); s.value = ${JSON.stringify(name)}; s.dispatchEvent(new Event('change')); })()`);
  await until(`document.querySelector('#default-app').open`);
  await js(`document.querySelector('#default-app form button').click()`);
  await until(`${charts} === 4`);
  await pickTheme("石墨");
  writeFileSync(doc, text.replace("這一段會被修改", "這一段已經被修改"));
  check("匯出前畫面上有修改標示", await until(`!!document.querySelector('#doc .modified')`));
  await until(`${charts} === 4`);
  await sleep(1000);
  await js(`document.querySelector('#scroll').scrollTop = 300`);
  // 正在看的畫面匯出前後應該一模一樣
  const state = `JSON.stringify([document.querySelector('#doc').outerHTML, document.querySelector('#scroll').scrollTop, document.title, document.body.className])`;
  const before = await js(state);

  let click = answer(2);
  await js(`document.querySelector('#export-pdf').click()`);
  if ((await click) !== "ok") throw new Error("沒有出現存檔視窗");
  await sleep(500);
  const pdf = join(work, "報告.pdf");
  check("按取消就什麼都不做", !existsSync(pdf) && (await js(`!document.querySelector('#sheet') && document.querySelector('#toast').hidden`)));

  click = answer(1);
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', ctrlKey: true }))`);
  if ((await click) !== "ok") throw new Error("Ctrl+E 沒有打開存檔視窗");
  const t0 = Date.now();
  check("匯出完成，並說明少了網路圖片", await until(`${toast}.startsWith('已匯出 報告.pdf') && ${toast}.includes('1 張')`, 30000), await js(toast));
  console.log(`     匯出約 ${Date.now() - t0} ms`);
  check("產生 PDF 檔", existsSync(pdf) && readFileSync(pdf).subarray(0, 5).toString() === "%PDF-");
  await sleep(500);
  check("畫面沒有被改動", (await js(state)) === before);
  check("原本的檔案沒有被改動", readFileSync(doc, "utf8") === text.replace("這一段會被修改", "這一段已經被修改"));

  // 存檔視窗還開著時，又雙擊了另一份文件
  rmSync(pdf);
  const other = join(work, "別份.md");
  writeFileSync(other, "# 別份\n");
  await js(`document.querySelector('#export-pdf').click()`);
  await sleep(1000);
  await new Promise((r) => spawn(exe, [other], { env, stdio: "ignore" }).once("exit", r));
  await until(`document.querySelector('#doc h1').textContent === '別份'`);
  if ((await answer(1)) !== "ok") throw new Error("沒有出現存檔視窗");
  check("選位置時換了文件就不匯出", await until(`${toast}.startsWith('選位置時換了文件')`) && !existsSync(pdf), await js(toast));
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
