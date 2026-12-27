// 啟動真正的程式，透過 WebView2 的除錯連線操作並檢查。
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const exe = process.argv[2];
const samples = process.argv[3];
const out = process.argv[4];
const work = join(out, "e2e 測試");
rmSync(work, { recursive: true, force: true });
const copy = (from, to) => {
  mkdirSync(to, { recursive: true });
  for (const e of readdirSync(from, { withFileTypes: true }))
    e.isDirectory() ? copy(join(from, e.name), join(to, e.name)) : copyFileSync(join(from, e.name), join(to, e.name));
};
copy(samples, work);
const doc = join(work, "示範.md");
const PORT = 9347;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 用來確認文件不會自己連網，點了才會。
let hits = 0;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const server = createServer((_q, s) => {
  hits++;
  s.setHeader("content-type", "image/png");
  s.end(png);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const webImage = `http://127.0.0.1:${server.address().port}/a.png`;
writeFileSync(doc, readFileSync(doc, "utf8").replace("https://example.com/picture.png", webImage)
  + `\n<img src="${webImage}" onerror="window.pwned=1"><script>window.pwned=1</script>\n\n`
  + "```mermaid\nflowchart LR\n  X@{ img: \"" + webImage + "\", label: \"圖\" }\n```\n\n"
  + Array.from({ length: 60 }, (_, i) => `填充段落 ${i}，讓文件夠長可以捲動。`).join("\n\n") + "\n");

let failed = 0;
const check = (name, ok, info = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(info)}`}`);
};

const env = {
  ...process.env,
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
  WEBVIEW2_USER_DATA_FOLDER: join(out, "webview-data"),
};
const t0 = Date.now();
const app = spawn(exe, [doc], { env, stdio: "ignore" });
const exited = new Promise((r) => app.once("exit", r));

try {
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
  const errors = [];
  ws.addEventListener("message", (m) => {
    const d = JSON.parse(m.data);
    if (d.id) wait.get(d.id)?.(d);
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error") errors.push(d.params.entry.text);
  });
  const send = (method, params = {}) => new Promise((r) => {
    wait.set(++id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const js = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
    return r.result.result.value;
  };
  const until = async (expression, ms = 8000) => {
    const end = Date.now() + ms;
    let v;
    while (!(v = await js(expression)) && Date.now() < end) await sleep(50);
    return v;
  };
  const shot = async (name) => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(out, name), Buffer.from(r.result.data, "base64"));
  };
  const key = async (k, code, modifiers = 0) => {
    for (const type of ["keyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: k.length === 1 ? k.toUpperCase().charCodeAt(0) : { F5: 116, Escape: 27 }[k], modifiers });
  };
  await send("Runtime.enable");
  await send("Log.enable");

  check("雙擊方式開啟文件", await until(`document.querySelector('#doc h1')?.textContent === 'Markdown檢視器示範'`));
  console.log(`     啟動到看見內容約 ${Date.now() - t0} ms`);
  await js(`document.querySelector('[data-theme-choice=light]').click()`);
  check("檔案樹列出兩份文件", await until(`document.querySelectorAll('#tree .file').length === 2`));
  check("目前文件有標示", await js(`document.querySelector('#tree .active')?.textContent`) === "示範.md");
  check("目錄", (await js(`document.querySelectorAll('#toc button').length`)) === 7, await js(`document.querySelector('#toc').innerText`));
  check("圖表畫出來", await until(`!!document.querySelector('.mermaid svg')`, 15000));
  check("本機圖片", await until(`[...document.querySelectorAll('#doc img')].some(i => i.src.startsWith('blob:') && i.naturalWidth > 0)`));
  check("開檔沒有修改標示", await js(`document.querySelector('#changes').hidden`));
  await sleep(1200);
  check("沒有自動連網", hits === 0, hits);
  check("腳本沒有執行", (await js(`window.pwned`)) === undefined);
  await js(`document.querySelector('button.image-note').click()`);
  check("點了才載入網路圖片", await until(`[...document.querySelectorAll('#doc img')].filter(i => i.naturalWidth > 0).length >= 2`) && hits === 1, hits);
  check("中英文自動間距可用", await js(`CSS.supports('text-autospace','normal')`));
  await shot("1-light.png");

  // 收起側欄後，捲動時畫面不能被推歪
  const shift = `(async () => {
    const s = document.querySelector('#scroll');
    for (const top of [s.scrollHeight, 0]) { s.scrollTop = top; await new Promise(r => setTimeout(r, 200)); }
    const box = document.querySelector('#bar').getBoundingClientRect();
    return [box.left, innerWidth - box.right, document.scrollingElement.scrollWidth - innerWidth];
  })()`;
  for (const [name, ids] of [["目錄", ["toc"]], ["檔案清單", ["tree"]], ["兩側", ["tree", "toc"]]]) {
    for (const id of ids) await js(`document.querySelector('#toggle-${id}').click()`);
    const off = await js(shift);
    check(`收起${name}時畫面不會歪`, off.every((n) => n === 0), off);
    if (name === "目錄") await shot("1-no-toc.png");
    for (const id of ids) await js(`document.querySelector('#toggle-${id}').click()`);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 700, height: 600, deviceScaleFactor: 1, mobile: false });
  const narrow = await js(shift);
  check("視窗很窄時畫面不會歪", narrow.every((n) => n === 0), narrow);
  await send("Emulation.clearDeviceMetricsOverride");
  await js(`document.scrollingElement.scrollLeft = 0`);

  // 停在中間某段，在它上方插入內容，那一段應該留在原處
  await js(`[...document.querySelectorAll('#doc p')].find(p => p.textContent.startsWith('填充段落 20，')).scrollIntoView()`);
  const place = `[...document.querySelectorAll('#doc p')].find(p => p.textContent.startsWith('填充段落 20，')).getBoundingClientRect().top`;
  const before = await js(place);
  let text = readFileSync(doc, "utf8");
  text = text.replace("- 第二項", "- 第二項改過了").replace("| 目錄 | 完成 | 8 |", "| 目錄 | 完成 | 9 |")
    .replace("> 引用的文字會有左側線條。\n", "").replace("## 表格", "新增的一段。\n\n又一段新增。\n\n## 表格");
  const tEdit = Date.now();
  writeFileSync(doc, text);
  check("存檔後自動更新", await until(`document.querySelector('#doc').textContent.includes('新增的一段')`));
  console.log(`     存檔到畫面更新約 ${Date.now() - tEdit} ms`);
  await sleep(400);
  const after = await js(place);
  check("閱讀位置不變", Math.abs(after - before) < 2, [before, after]);
  check("修改數量", (await js(`document.querySelector('#changes-count').textContent`)) === "3 處修改", await js(`document.querySelector('#changes-count').textContent`));
  check("標示的段落", JSON.stringify(await js(`[...document.querySelectorAll('#doc .changed')].map(e => e.className.includes('added') ? '+' : '~').join('')`)) === '"~++~"', await js(`[...document.querySelectorAll('#doc .changed')].map(e => e.outerHTML.slice(0,90))`));
  check("刪除記號", (await js(`document.querySelectorAll('#doc .removed').length`)) === 1);

  await js(`document.querySelector('#scroll').scrollTop = 0`);
  await sleep(100);
  await key("n", "KeyN");
  check("N 跳到第一處", (await js(`document.querySelector('#changes-count').textContent`)) === "修改 1 / 3", await js(`document.querySelector('#changes-count').textContent`));
  await key("n", "KeyN");
  await sleep(200);
  await shot("2-changes.png");

  // 改名取代式存檔，連續兩次，標示要累積
  writeFileSync(doc + ".tmp", text.replace("填充段落 3，", "填充段落三，"));
  renameSync(doc + ".tmp", doc);
  check("改名取代式存檔也會更新，標示累積", await until(`document.querySelector('#changes-count').textContent === '4 處修改'`), await js(`document.querySelector('#changes-count').textContent`));
  await key("x", "KeyX");
  check("X 清除標示", await js(`document.querySelector('#changes').hidden && !document.querySelector('#doc .changed, #doc .removed')`));

  // 圖表改動也要有標示，畫完後標示仍在
  writeFileSync(doc, readFileSync(doc, "utf8").replace("標出修改", "標出修改處"));
  await until(`!!document.querySelector('.mermaid.changed svg')`);
  check("圖表的修改標示", await js(`!!document.querySelector('.mermaid.changed svg')`));
  await key("x", "KeyX");

  await key("f", "KeyF", 2);
  await js(`{ const i = document.querySelector('#find-text'); i.value = '填充段落'; i.dispatchEvent(new Event('input')); }`);
  check("搜尋", /\/ 60$/.test(await js(`document.querySelector('#find-count').textContent`)), await js(`document.querySelector('#find-count').textContent`));
  await shot("3-find.png");
  await key("Escape", "Escape");
  check("Esc 關閉搜尋", await js(`document.querySelector('#find').hidden`));

  // 資料夾搜尋
  const folderFind = (text) => js(`{ const i = document.querySelector('#folder-find'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input')); }`);
  const status = `document.querySelector('#tree-status').textContent`;
  const nowText = `(() => { const r = [...CSS.highlights.get('find-now')][0]; return r ? r.startContainer.parentElement.closest('p,li,tr,h1,h2,code').textContent : '' })()`;
  const inView = `(() => { const r = [...CSS.highlights.get('find-now')][0]?.getBoundingClientRect(), b = document.querySelector('#scroll').getBoundingClientRect(); return !!r && r.top >= b.top && r.bottom <= b.bottom })()`;
  writeFileSync(join(work, "長檔.md"), Array.from({ length: 80 }, (_, i) => `段落 ${i}`).join("\n\n") + "\n\n```\n" + Array.from({ length: 200 }, (_, i) => `程式 ${i}${i === 150 ? " 針頭" : ""}`).join("\n") + "\n```\n");
  await key("F", "KeyF", 2 | 8);
  check("Ctrl+Shift+F 進到資料夾搜尋", await js(`document.activeElement.id === 'folder-find' && document.querySelector('#find').hidden`));
  await folderFind("二份");
  check("資料夾搜尋找到內文和檔名", await until(`${status} === '2 個檔案，3 處'`), await js(status));
  check("搜尋時換掉檔案清單", await js(`document.querySelector('#tree-files').hidden && document.querySelectorAll('#tree-results .line').length === 2`));
  await folderFind("針頭");
  await until(`${status} === '1 個檔案，1 處'`);
  await js(`document.querySelector('#tree-results .line').click()`);
  check("點結果開啟檔案並捲到長程式碼裡的那一行", await until(`document.querySelector('#doc-name').textContent === '長檔.md' && ${inView}`), await js(nowText));
  await folderFind("程式碼");
  await until(`${status}.startsWith('2 個檔案')`);
  await shot("7-folder-find.png");
  await js(`[...document.querySelectorAll('#tree-results .line')].find(b => b.textContent.includes('## 程式碼')).click()`);
  check("跳到指定的那一處，不是第一處", await until(`document.querySelector('#doc-name').textContent === '示範.md' && ${nowText} === '程式碼'`) && await js(inView), await js(nowText));
  await shot("8-folder-hit.png");
  await folderFind("新寫入的字");
  check("找不到時有說明", await until(`${status} === '找不到'`));
  writeFileSync(join(work, "長檔.md"), "新寫入的字\n");
  check("檔案變動後結果自動更新", await until(`${status} === '1 個檔案，1 處'`), await js(status));
  await js(`document.querySelector('#folder-find').focus()`);
  await key("Escape", "Escape");
  check("Esc 回到檔案清單", await js(`!document.querySelector('#tree-files').hidden && document.querySelector('#tree-results').hidden`));
  await key("Escape", "Escape");
  rmSync(join(work, "長檔.md"));
  await js(`document.querySelector('#find-close').click()`);
  await until(`document.querySelectorAll('#tree .file').length === 2`);

  await js(`[...document.querySelectorAll('#doc a')].find(a => a.textContent === '第二份文件').click()`);
  check("文件間的連結", await until(`document.querySelector('#doc h1')?.textContent === '第二份文件'`));
  await js(`document.querySelector('#doc a').click()`);
  check("連結到另一份的章節", await until(`document.querySelector('#toc .active')?.textContent === '程式碼'`), await js(`document.querySelector('#toc .active')?.textContent`));

  mkdirSync(join(work, "新資料夾"));
  writeFileSync(join(work, "新資料夾", "新檔.md"), "# 新檔\n");
  check("新檔案自動出現在清單", await until(`[...document.querySelectorAll('#tree .dir')].some(b => b.textContent === '新資料夾')`));

  const second = spawn(exe, [join(work, "新資料夾", "新檔.md")], { env, stdio: "ignore" });
  await new Promise((r) => second.once("exit", r));
  check("再開檔案沿用同一個視窗", await until(`document.querySelector('#doc h1')?.textContent === '新檔'`));

  rmSync(join(work, "新資料夾", "新檔.md"));
  check("檔案被刪除時保留內容並提示", await until(`!document.querySelector('#notice').hidden && document.querySelector('#doc h1')?.textContent === '新檔'`));

  check("刪除後清單也更新", await until(`![...document.querySelectorAll('#tree button')].some(b => /新檔|新資料夾/.test(b.textContent))`));

  await js(`[...document.querySelectorAll('#tree .file')].find(b => b.textContent === '示範.md').click()`);
  await until(`document.querySelector('#doc h1')?.textContent === 'Markdown檢視器示範'`);
  await js(`document.querySelector('[data-theme-choice=dark]').click()`);
  await sleep(1500);
  await js(`[...document.querySelectorAll('#doc h2')].find(h => h.textContent === '程式碼').scrollIntoView()`);
  await sleep(200);
  await shot("4-dark.png");
  check("深色主題會記住", JSON.parse(await js(`localStorage.getItem('settings')`)).theme === "dark");
  // 逐組切換配色，確認背景、文字和圖表都真的換了
  const names = await js(`[...document.querySelectorAll('#palettes button')].map(b => b.textContent)`);
  const seen = new Set();
  const bad = [];
  for (const name of names) {
    const r = await js(`(async () => {
      const b = [...document.querySelectorAll('#palettes button')].find(b => b.textContent === ${JSON.stringify(name)});
      b.click();
      const want = getComputedStyle(b), body = getComputedStyle(document.body);
      const old = Date.now();
      const border = () => getComputedStyle(document.querySelector('.mermaid svg .node polygon, .mermaid svg .node rect')).stroke;
      const accent = getComputedStyle(document.querySelector('#doc a')).color;
      while (border() !== accent && Date.now() - old < 3000) await new Promise(r => setTimeout(r, 30));
      return { ok: want.backgroundColor === body.backgroundColor && want.color === body.color, chart: border() === accent, id: body.backgroundColor + body.color + accent, pressed: document.querySelectorAll('#palettes [aria-pressed=true]').length };
    })()`);
    seen.add(r.id);
    if (!r.ok || !r.chart || r.pressed !== 1) bad.push([name, r]);
    if (["Rosé Pine", "京都抹茶", "暖桃"].includes(name)) {
      await js(`document.querySelector('#look').${name === "Rosé Pine" ? "showPopover" : "hidePopover"}()`);
      await sleep(150);
      await shot(`6-${names.indexOf(name) + 1}.png`);
    }
  }
  check("19 組配色都能切換，圖表跟著換", names.length === 19 && seen.size === 19 && !bad.length, bad);
  await js(`document.querySelector('[data-theme-choice=light]').click()`);
  check("淺色主題不受配色影響", (await js(`getComputedStyle(document.body).backgroundColor`)) === "rgb(255, 255, 255)");
  // 模擬從舊版更新上來：留有檢查更新的紀錄，但沒看過這一版的說明
  check("第一次安裝不跳更新說明", !(await js(`document.querySelector('#news').open`)));
  await js(`localStorage.removeItem('seen-version'); localStorage.setItem('update', JSON.stringify({ checkedAt: Date.now() })); location.reload()`);
  check("更新後跳出說明", await until(`document.querySelector('#news')?.open && document.querySelectorAll('#news li').length > 0`));
  await until(`!!document.querySelector('.mermaid svg')`);
  await shot("9-news.png");
  await js(`document.querySelector('#news button').click()`);
  await js(`location.reload()`);
  await until(`document.querySelector('#version')?.textContent`);
  check("看過就不再跳", !(await js(`document.querySelector('#news').open`)));
  await js(`location.href = 'https://example.com/'`);
  await sleep(500);
  check("視窗不會被帶去別的網站", /tauri\.localhost/.test(await js(`location.href`)));
  check("沒有自動連網（全程）", hits === 1, hits);
  const blocked = errors.filter((e) => e.includes(webImage) && e.includes("img-src"));
  check("圖表想偷連外部圖片，被擋下", blocked.length > 0);
  check("沒有程式錯誤", errors.length === blocked.length, errors.filter((e) => !blocked.includes(e)));
} catch (e) {
  failed++;
  console.log("FAIL 測試中斷", e.message);
} finally {
  app.kill();
  await exited;
  server.close();
}
console.log(failed ? `${failed} 項失敗` : "全部通過");
process.exit(failed ? 1 : 0);
