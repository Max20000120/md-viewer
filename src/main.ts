import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as pick } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";

import { ChangeMarks } from "./changes";
import { DefaultApp } from "./default-app";
import { collectUnits, type Diff, diffUnits, sameUnits, snapshot, type Unit } from "./diff";
import { Finder } from "./find";
import { FolderFind } from "./folder-find";
import { placeIcons } from "./icons";
import { clearImages, decorateCode, decorateImages, drawCharts } from "./media";
import { showNews } from "./news";
import { NoteCards } from "./note-cards";
import { palettes } from "./palettes";
import { exportPdf } from "./pdf";
import { assignHeadingIds, findAnchor, renderMarkdown } from "./render";
import { clearSeen, docKey, loadSeen, pruneSeen, saveSeen, type Seen, when } from "./seen";
import { activePalette, applySettings, isDark, onSystemTheme, resetSize, settings } from "./settings";
import { baseName, samePath, type Tab, Tabs, type View } from "./tabs";
import { FileTree, type TreeNode } from "./tree";
import { Updater } from "./update";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const scroller = $("scroll");
const article = $("doc");

let root = "";
let docPath = "";
let docText = "";
let units: Unit[] = [];
let headings: HTMLElement[] = [];
/** 每份文件「上次看完」時的內容，修改標示就是跟它比。 */
const baselines = new Map<string, Seen & { units?: Unit[] }>();
/** 每次開檔加一，讓比較慢的舊工作知道自己過期了。 */
let turn = 0;

const marks = new ChangeMarks();
const finder = new Finder(article, (label) => ($("find-count").textContent = label));
const notes = new NoteCards(
  article,
  scroller,
  {
    add: $("note-add"),
    toggle: $("toggle-notes"),
    badge: $("notes-badge"),
    bar: $("notes-bar"),
    count: $("notes-count"),
    copy: $("notes-copy"),
    clear: $("notes-clear"),
  },
  toast,
);
const tree = new FileTree($("tree-list"), (path) => void openPath(path));
const folderFind = new FolderFind(
  { input: $<HTMLInputElement>("folder-find"), results: $("tree-results"), status: $("tree-status"), tree: $("tree-files") },
  (path, line, query) => void openHit(path, line, query),
);

const tabs = new Tabs($("tabs"), (tab) => void showTab(tab), closeTab);
const inFolder = (path: string, folder: string) =>
  !!folder && path.toLowerCase().startsWith(`${folder.toLowerCase().replace(/\\$/, "")}\\`);

// ── 訊息 ──────────────────────────────────────────────

let toastTimer = 0;
function toast(message: string) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => ($("toast").hidden = true), 4000);
}

function notice(message: string) {
  $("notice").textContent = message;
  $("notice").hidden = !message;
}

const updater = new Updater(
  {
    box: $("update"),
    text: $("update-text"),
    install: $<HTMLButtonElement>("update-install"),
    skip: $<HTMLButtonElement>("update-skip"),
    version: $("version"),
    status: $("update-status"),
    check: $<HTMLButtonElement>("check-update"),
  },
  () => settings.updates,
  toast,
  () => docPath || null,
);

const defaultApp = new DefaultApp(
  { dialog: $<HTMLDialogElement>("default-app"), go: $("default-go"), status: $("default-status"), set: $("default-set") },
  () => docPath,
  toast,
);
$("look").addEventListener("toggle", (e) => {
  if ((e as ToggleEvent).newState === "open") void defaultApp.refresh();
});
$("default-set").addEventListener("click", () => $("look").hidePopover());

// ── 開檔與更新 ────────────────────────────────────────

interface Target {
  dir: boolean;
  path: string;
  root: string;
}

async function openPath(path: string, hash = "") {
  try {
    const target = await invoke<Target>("open_target", { path });
    if (target.dir) {
      await setRoot(target.root);
      if (!settings.tree) toggle("tree");
      return;
    }
    await showTab(tabs.add(target.path, inFolder(target.path, root) ? root : target.root), hash);
  } catch (e) {
    toast(String(e));
  }
}

async function openAll(paths: string[]) {
  for (const path of paths) await openPath(path);
}

/** 開啟資料夾搜尋的結果，並跳到那一行。 */
async function openHit(path: string, line: number | null, query: string) {
  if (!samePath(path, docPath)) await openPath(path);
  // 開檔失敗，或等待時又點了別的。
  if (!samePath(path, docPath) || line === null) return;
  findText.value = query;
  const visible = finder.goToLine(query, docText, line);
  $("find").hidden = !visible;
  if (!visible) toast("這個字在連結網址或圖表的原始內容裡，畫面上看不到");
}

async function setRoot(next: string) {
  root = tabs.root = next;
  tabs.save();
  folderFind.setRoot(root);
  $("folder-find").hidden = false;
  $("tree-root").textContent = baseName(root);
  $("tree-root").title = root;
  await watch();
  await refreshTree();
}

async function refreshTree() {
  const asked = root;
  if (!asked) return;
  const result = await invoke<{ nodes: TreeNode[]; partial: boolean }>("list_tree", { root: asked });
  if (asked !== root) return;
  tree.setNodes(result.nodes);
  tree.setActive(docPath);
  $("tree-note").hidden = !result.partial;
}

const watch = () =>
  invoke("watch_paths", { doc: docPath || null, root: root || null }).catch((e) => toast(String(e)));

/** 切到某一頁。`keepRoot` 是復原上次的畫面時用的，左邊的資料夾由呼叫的人決定。 */
async function showTab(tab: Tab, hash = "", keepRoot = false) {
  const mine = ++turn;
  tabs.activate(tab);
  if (!samePath(tab.path, docPath)) {
    const recalled = recall(tab.path);
    let text = tab.last?.text;
    let problem = "";
    try {
      text = await invoke<string>("read_doc", { path: tab.path });
    } catch (e) {
      problem = String(e);
    }
    await recalled;
    // 等待時又切到別頁，或這一頁被關掉了。
    if (mine !== turn || !tabs.list.includes(tab)) return;
    rememberView();
    clearImages();
    docPath = tab.path;
    $("empty").hidden = true;
    article.hidden = false;
    showName();
    tree.setActive(docPath);
    // 換頁時不該拿前一份文件來對位置。
    units = tab.last?.units ?? [];
    if (text === undefined) blank();
    else draw(text, tab.view);
    if (!tab.view) scroller.scrollTop = 0;
    if (problem) unreadable(problem);
    else notice("");
  }
  scroller.focus({ preventScroll: true });
  if (hash) findAnchor(article, hash)?.scrollIntoView();
  spy();
  // 先把文件顯示出來，資料夾大的話清單晚一點到沒關係。
  // 在同一個資料夾裡換檔不必重啟監看，重啟的瞬間會漏掉變動。
  if (!keepRoot && !inFolder(tab.path, root)) await setRoot(tab.root);
  // 補上「讀完檔案到開始監看」之間可能漏掉的變動。
  void refreshDoc();
}

function closeTab(tab: Tab) {
  const wasActive = tabs.current === tab;
  tabs.remove(tab);
  if (!wasActive) return;
  if (tabs.current) void showTab(tabs.current);
  else showEmpty();
}

function showEmpty() {
  turn++;
  docPath = "";
  clearImages();
  blank();
  notice("");
  hideFind();
  article.hidden = true;
  $("empty").hidden = false;
  showName();
  tree.setActive("");
}

function showName() {
  $("doc-name").textContent = $("doc-name").title = docPath;
  void getCurrentWindow().setTitle(docPath ? `${baseName(docPath)} - Markdown檢視器` : "Markdown檢視器");
}

/** 沒有內容可以顯示。不算進修改比對，之後讀到檔案才不會整份都標成新增。 */
function blank() {
  docText = "";
  units = [];
  headings = [];
  article.replaceChildren();
  notes.show(docPath, units);
  marks.apply(article, units, noDiff());
  showChangeCount();
  buildToc();
}

function unreadable(problem: string) {
  notice(units.length ? `${problem}。下面是最後一次讀到的內容。` : problem);
}

let refreshing = false;
let refreshAgain = false;

/** 一次只跑一個更新；期間又有變動就再跑一輪，確保停在最新內容。 */
async function refreshDoc(force = false) {
  if (refreshing) {
    refreshAgain = true;
    return;
  }
  refreshing = true;
  try {
    await refreshOnce(force);
  } finally {
    refreshing = false;
  }
  if (refreshAgain) {
    refreshAgain = false;
    await refreshDoc();
  }
}

async function refreshOnce(force: boolean) {
  if (!docPath) return;
  const mine = turn;
  const path = docPath;
  try {
    let text = await invoke<string>("read_doc", { path });
    // 有些程式存檔會先清空再寫入，等一下確認不是暫時的空檔。
    if (!text.trim() && docText.trim()) {
      await new Promise((r) => setTimeout(r, 400));
      text = await invoke<string>("read_doc", { path });
    }
    // 切換分頁時，新的一頁可能在等待期間才換上來。
    if (mine !== turn || path !== docPath) return;
    notice("");
    if (text === docText && !force) return;
    draw(text, currentView());
  } catch (e) {
    if (mine === turn && path === docPath) unreadable(String(e));
  }
}

const summary = (d: Element) => d.querySelector("summary")?.textContent ?? "";

/** 記住畫面最上方是哪一段，更新或切換分頁後讓同一段回到同一個高度。 */
function currentView(): View {
  const open = [...article.querySelectorAll("details[open]")].map(summary);
  if (scroller.scrollTop < 8) return { top: 0, at: -1, offset: 0, open };
  const top = scroller.getBoundingClientRect().top;
  const at = units.findIndex((u) => u.el!.getBoundingClientRect().bottom > top);
  const offset = at < 0 ? 0 : units[at].el!.getBoundingClientRect().top - top;
  return { top: scroller.scrollTop, at, offset, open };
}

/** 回到記住的位置。`before` 是當時的段落；重開程式後沒有這份資料，就當作內容沒變。 */
function goBack({ top, at, offset }: View, before: Unit[]) {
  scroller.scrollTop = top;
  if (at < 0) return;
  let to = at;
  let kept = true;
  if (before.length) {
    const { oldToNew } = diffUnits(before, units);
    let i = at;
    while (i < oldToNew.length && oldToNew[i] < 0) i++;
    kept = i === at;
    to = i < oldToNew.length ? oldToNew[i] : units.length;
  }
  const el = (units[to] ?? units.at(-1))?.el;
  if (el) scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - (kept ? offset : 0);
}

/** 把目前這頁看到哪裡存起來。 */
function rememberView() {
  const tab = tabs.find(docPath);
  // 檔案讀不到、畫面是空的時候，留著原本的位置。
  if (!tab || !units.length) return;
  tab.view = currentView();
  tab.last = { text: docText, units: snapshot(units) };
  tabs.save();
}

let remembering = 0;
function rememberSoon() {
  clearTimeout(remembering);
  remembering = window.setTimeout(rememberView, 300);
}

const noDiff = (): Diff => ({ status: units.map(() => "same"), removed: new Map(), oldToNew: new Int32Array() });

function draw(text: string, view?: View) {
  const before = snapshot(units);
  const opened = new Set(view?.open);

  const fresh = renderMarkdown(text);
  docText = text;
  units = collectUnits(fresh);
  headings = assignHeadingIds(fresh);
  decorateImages(fresh, docPath);
  decorateCode(fresh);
  // 程式碼和圖表外面多包了一層，圖表畫好後裡面還會整個換掉，所以改標外框。
  for (const u of units) u.el = u.el!.closest<HTMLElement>(".codeblock, .mermaid") ?? u.el;
  const typing = notes.typing;
  article.replaceChildren(...fresh.childNodes);
  for (const d of article.querySelectorAll("details")) if (opened.has(summary(d))) d.open = true;

  const seen = baselines.get(docKey(docPath));
  marks.apply(article, units, seen ? diffUnits(seenUnits(seen), units) : noDiff());
  // 沒有修改可看，就等於看過現在這一版了。
  if (!marks.count) markSeen();
  showChangeCount();
  notes.show(docPath, units, typing);
  buildToc();
  void drawCharts(article, activePalette());
  if (view) goBack(view, before);
  if (!$("find").hidden) finder.search($<HTMLInputElement>("find-text").value, true);
  spy();
}

// ── 修改標示 ──────────────────────────────────────────

const plainUnits = (text: string) => snapshot(collectUnits(renderMarkdown(text)));
const seenUnits = (seen: Seen & { units?: Unit[] }) => (seen.units ??= plainUnits(seen.text));

/** 第一次用到某份文件時，找出上次關掉程式前看過的版本。 */
async function recall(path: string) {
  if (!settings.remember || baselines.has(docKey(path))) return;
  const seen = await loadSeen(path);
  // 讀取期間可能已經有更新的版本，或剛好關掉這個功能。
  if (seen && settings.remember && !baselines.has(docKey(path))) baselines.set(docKey(path), seen);
}

function markSeen() {
  const seen = { text: docText, at: Date.now(), units: snapshot(units) };
  baselines.set(docKey(docPath), seen);
  if (settings.remember) void saveSeen(docPath, seen);
}

/** 其他分頁的檔案跟上次看過的不一樣時，在分頁上加橘點。 */
async function checkTabs(which: Tab[]) {
  for (const tab of which) {
    if (samePath(tab.path, docPath)) continue;
    const [text] = await Promise.all([
      invoke<string>("read_doc", { path: tab.path }).catch(() => null),
      recall(tab.path),
    ]);
    const seen = baselines.get(docKey(tab.path));
    // 等待時切到那一頁的話，由畫面那邊決定。
    if (text === null || !seen || samePath(tab.path, docPath)) continue;
    // 正在存檔時可能暫時是空的，下一次變動會再檢查。
    if (!text.trim() && seen.text.trim()) continue;
    tabs.setUnseen(tab, text !== seen.text && !sameUnits(seenUnits(seen), plainUnits(text)));
  }
}

let checkingAll = false;
async function checkAllTabs() {
  if (checkingAll) return;
  checkingAll = true;
  await checkTabs([...tabs.list]).finally(() => (checkingAll = false));
}

function showChangeCount(position = "") {
  const tab = tabs.find(docPath);
  if (tab) tabs.setUnseen(tab, marks.count > 0);
  const seen = baselines.get(docKey(docPath));
  $("changes-since").textContent = seen ? `跟${when(seen.at)} 比` : "";
  $("changes").hidden = marks.count === 0;
  $("changes-count").textContent = position ? `修改 ${position}` : `${marks.count} 處修改`;
}

function stepChange(by: number) {
  if (marks.count) showChangeCount(marks.step(by));
}

function clearChanges() {
  if (!marks.count) return;
  baselines.delete(docKey(docPath));
  draw(docText, currentView());
}

// ── 目錄 ──────────────────────────────────────────────

let tocLinks: HTMLButtonElement[] = [];

function buildToc() {
  headings = headings.filter((h) => /^H[1-4]$/.test(h.tagName));
  const base = Math.min(...headings.map((h) => +h.tagName[1]));
  tocLinks = headings.map((h) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = h.textContent;
    b.title = h.textContent ?? "";
    b.style.paddingLeft = `${12 + (+h.tagName[1] - base) * 14}px`;
    b.addEventListener("click", () => {
      h.closest("details")?.setAttribute("open", "");
      h.scrollIntoView();
    });
    return b;
  });
  $("toc").replaceChildren(...tocLinks);
}

function spy() {
  const line = scroller.getBoundingClientRect().top + 90;
  let now = headings.findLastIndex((h) => h.getBoundingClientRect().top <= line);
  // 捲到底時，最後一節可能太短、永遠碰不到上緣。
  const atEnd = scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2;
  if (atEnd) now = headings.length - 1;
  now = Math.max(now, 0);
  tocLinks.forEach((b, i) => {
    if (b.classList.toggle("active", i === now)) b.scrollIntoView({ block: "nearest" });
  });
}

article.addEventListener("toggle", rememberSoon, true);
let spying = false;
scroller.addEventListener("scroll", () => {
  rememberSoon();
  if (spying) return;
  spying = true;
  requestAnimationFrame(() => {
    spying = false;
    spy();
  });
});

// ── 連結 ──────────────────────────────────────────────

function followLink(e: MouseEvent) {
  const a = (e.target as Element).closest?.("a");
  if (!a || !article.contains(a)) return;
  e.preventDefault();
  if (e.button > 1) return;
  const href = a.getAttribute("href") ?? a.getAttribute("xlink:href") ?? "";
  if (!href) return;
  if (href.startsWith("#")) {
    findAnchor(article, href)?.scrollIntoView();
    return;
  }
  if (/^(https?:|mailto:)/i.test(href)) {
    openUrl(href).catch(() => toast("無法開啟這個連結"));
    return;
  }
  const [file, hash = ""] = href.split("#");
  let path = file;
  try {
    path = decodeURIComponent(file);
  } catch {
    /* 照原樣用 */
  }
  path = path.replace(/\//g, "\\");
  if (path.startsWith("\\\\") || !/\.(md|markdown|mdown|mkd)$/i.test(path)) {
    toast("這裡只能開啟網頁連結和其他 Markdown 檔");
    return;
  }
  const folder = docPath.replace(/[^\\/]+$/, "");
  void openPath(/^[a-z]:/i.test(path) ? path : folder + path, hash);
}
document.addEventListener("click", followLink);
document.addEventListener("auxclick", followLink);

// ── 搜尋 ──────────────────────────────────────────────

const findText = $<HTMLInputElement>("find-text");

function showFind() {
  if (!docPath) return;
  $("find").hidden = false;
  const picked = getSelection()?.toString().trim() ?? "";
  if (picked && !picked.includes("\n")) findText.value = picked;
  findText.select();
  findText.focus();
  finder.search(findText.value);
}

function hideFind() {
  $("find").hidden = true;
  finder.clear();
  scroller.focus({ preventScroll: true });
}

function showFolderFind() {
  if (!root) {
    toast("先開啟檔案或資料夾，才能搜尋");
    return;
  }
  if (!settings.tree) toggle("tree");
  const picked = getSelection()?.toString().trim() ?? "";
  folderFind.focus(picked.includes("\n") ? "" : picked);
}

findText.addEventListener("input", () => finder.search(findText.value));
findText.addEventListener("keydown", (e) => {
  // 注音選字時的 Enter 是確認輸入，不是跳下一個。
  if (e.key === "Enter" && !e.isComposing) {
    e.preventDefault();
    finder.step(e.shiftKey ? -1 : 1);
  }
});
$("find").addEventListener("submit", (e) => {
  e.preventDefault();
  finder.step(1);
});
$("find-prev").addEventListener("click", () => finder.step(-1));
$("find-close").addEventListener("click", hideFind);
$("show-find").addEventListener("click", showFind);

// ── 工具列與設定 ──────────────────────────────────────

async function pickFile() {
  const paths = await pick({ multiple: true, filters: [{ name: "Markdown", extensions: ["md", "markdown", "mdown", "mkd"] }] });
  if (paths) await openAll(paths);
}
async function pickFolder() {
  const path = await pick({ directory: true });
  if (path) await openPath(path);
}
for (const id of ["open-file", "empty-file"]) $(id).addEventListener("click", () => void pickFile());
for (const id of ["open-folder", "empty-folder"]) $(id).addEventListener("click", () => void pickFolder());

let exporting = false;
async function savePdf() {
  if (exporting) return;
  if (!units.length) return toast("先開啟一份文件，才能匯出 PDF");
  exporting = true;
  const path = docPath;
  try {
    const done = await exportPdf(article, path, () => {
      // 存檔視窗開著時，雙擊別的檔案會換掉畫面，不能把那一份存成這個檔名。
      if (path !== docPath) throw "選位置時換了文件，這次沒有匯出，請再試一次";
      toast("正在匯出 PDF…");
    });
    if (done) toast(`已匯出 ${done.name}${done.missing ? `。有 ${done.missing} 張網路圖片還沒載入，沒有放進去` : ""}`);
  } catch (e) {
    toast(String(e));
  } finally {
    exporting = false;
    // 匯出時會打斷畫到一半的圖表，補畫完。
    void drawCharts(article, activePalette());
  }
}
$("export-pdf").addEventListener("click", () => void savePdf());

/** 平常關著，滑鼠移過文件才不會一直跳東西出來。每次開程式也都從關著開始。 */
function toggleNotes() {
  if (!notes.on && !units.length) return toast("先開啟一份文件，才能寫意見");
  const view = currentView();
  notes.setOn(!notes.on);
  goBack(view, []);
}
$("toggle-notes").addEventListener("click", toggleNotes);

function toggle(side: "tree" | "toc") {
  applySettings({ [side]: !settings[side] });
  syncControls();
}
$("toggle-tree").addEventListener("click", () => toggle("tree"));
$("toggle-toc").addEventListener("click", () => toggle("toc"));

const sizeInput = $<HTMLInputElement>("size");
const widthInput = $<HTMLInputElement>("width");
const themeButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-theme-choice]")];

const swatches = palettes.map((p) => {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = p.name;
  b.style.cssText = `background:${p.page};color:${p.ink};border-color:${p.line};--dot:${p.accent}`;
  b.addEventListener("click", () => {
    // 在淺色畫面點深色配色，就是想換成深色。
    applySettings({ palette: p.name, ...(isDark() ? {} : { theme: "dark" }) });
    syncControls();
    repaint();
  });
  return b;
});
$("palettes").append(...swatches);

const autoUpdate = $<HTMLInputElement>("auto-update");
autoUpdate.addEventListener("change", () => applySettings({ updates: autoUpdate.checked }));

const remember = $<HTMLInputElement>("remember");
remember.addEventListener("change", () => {
  applySettings({ remember: remember.checked });
  if (!settings.remember) void clearSeen();
  else for (const [path, seen] of baselines) void saveSeen(path, seen);
});

function syncControls() {
  remember.checked = settings.remember;
  autoUpdate.checked = settings.updates;
  swatches.forEach((b) => b.setAttribute("aria-pressed", String(b.textContent === activePalette()?.name)));
  sizeInput.value = String(settings.size);
  widthInput.value = String(settings.width);
  themeButtons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeChoice === settings.theme)));
  $("toggle-tree").setAttribute("aria-pressed", String(settings.tree));
  $("toggle-toc").setAttribute("aria-pressed", String(settings.toc));
}

/** 改字級或行寬時，正在讀的段落不該跑掉。 */
function relayout(change: () => void) {
  const view = currentView();
  change();
  syncControls();
  goBack(view, []);
}
sizeInput.addEventListener("input", () => relayout(() => applySettings({ size: +sizeInput.value })));
widthInput.addEventListener("input", () => relayout(() => applySettings({ width: +widthInput.value })));

function repaint() {
  applySettings();
  void drawCharts(article, activePalette());
}
themeButtons.forEach((b) =>
  b.addEventListener("click", () => {
    applySettings({ theme: b.dataset.themeChoice as typeof settings.theme });
    syncControls();
    repaint();
  }),
);
onSystemTheme(repaint);

$("change-next").addEventListener("click", () => stepChange(1));
$("change-prev").addEventListener("click", () => stepChange(-1));
$("change-clear").addEventListener("click", clearChanges);

document.addEventListener("keydown", (e) => {
  const ctrl = e.ctrlKey && !e.altKey;
  const key = e.key.toLowerCase();
  const run = (fn: () => void) => {
    e.preventDefault();
    fn();
  };
  if (ctrl && e.shiftKey && key === "f") return run(showFolderFind);
  if (ctrl && key === "f") return run(showFind);
  if (ctrl && key === "o") return run(() => void pickFile());
  if (ctrl && key === "e") return run(() => void savePdf());
  if (ctrl && key === "m") return run(toggleNotes);
  if (ctrl && key === "w") return run(() => tabs.current && closeTab(tabs.current));
  if (ctrl && (key === "tab" || key === "pagedown" || key === "pageup")) {
    const next = tabs.beside(key === "pageup" || (key === "tab" && e.shiftKey) ? -1 : 1);
    return run(() => next && void showTab(next));
  }
  if (ctrl && (key === "=" || key === "+")) return run(() => relayout(() => applySettings({ size: settings.size + 1 })));
  if (ctrl && key === "-") return run(() => relayout(() => applySettings({ size: settings.size - 1 })));
  if (ctrl && key === "0") return run(() => relayout(resetSize));
  // 重新整理網頁會忘記修改標示，改成重讀檔案。
  if (key === "f5" || (ctrl && key === "r")) {
    return run(() => {
      clearImages();
      void watch();
      void refreshDoc(true);
      void refreshTree();
      folderFind.refresh();
    });
  }
  if (key === "f3") return run(() => ($("find").hidden ? showFind() : finder.step(e.shiftKey ? -1 : 1)));
  if (key === "escape" && !$("find").hidden) return run(hideFind);
  if (document.querySelector("dialog[open]")) return;
  if (ctrl || e.altKey || e.isComposing || (e.target as Element).closest("input, textarea")) return;
  if (key === "n") run(() => stepChange(1));
  if (key === "p") run(() => stepChange(-1));
  if (key === "x") run(clearChanges);
});

// ── 啟動 ──────────────────────────────────────────────

/** 復原上次的分頁和資料夾，再開啟這次指定的檔案。 */
async function restore(paths: string[]) {
  const last = (root = tabs.root);
  await openAll(paths);
  if (!docPath && tabs.current) await showTab(tabs.current, "", !!root);
  // 上面換到別的資料夾時已經列好清單了。
  if (!last || root !== last) return;
  const found = await invoke<Target>("open_target", { path: last }).then((t) => t.dir, () => false);
  if (root !== last) return;
  if (found || tabs.current) await setRoot(found ? last : tabs.current!.root);
  else root = tabs.root = "";
  void refreshDoc();
}

async function start() {
  placeIcons();
  applySettings();
  syncControls();
  await listen<string>("open-path", (e) => void openPath(e.payload));
  await listen<{ docs: string[]; tree: boolean }>("files-changed", (e) => {
    if (e.payload.docs.some((p) => samePath(p, docPath))) void refreshDoc();
    void checkTabs(tabs.list.filter((t) => e.payload.docs.some((p) => samePath(p, t.path))));
    if (e.payload.tree) void refreshTree();
    folderFind.refresh();
  });
  await getCurrentWebview().onDragDropEvent(({ payload }) => {
    if (payload.type === "enter") $("drop").hidden = false;
    if (payload.type === "leave" || payload.type === "drop") $("drop").hidden = true;
    if (payload.type === "drop") void openAll(payload.paths);
  });
  await restore(await invoke<string[]>("startup_paths"));
  // 別的資料夾沒有在監看，回到視窗時再檢查一次。
  addEventListener("focus", () => void checkAllTabs());
  void checkAllTabs().then(pruneSeen);
  const version = await getVersion();
  const news = $<HTMLDialogElement>("news");
  showNews(news, version);
  // 剛更新完的話，看完更新說明再問。
  if (news.open) news.addEventListener("close", () => void defaultApp.ask(), { once: true });
  else void defaultApp.ask();
  await updater.start(version);
}
void start();
