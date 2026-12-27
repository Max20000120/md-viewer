import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as pick } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";

import { ChangeMarks } from "./changes";
import { collectUnits, diffUnits, snapshot, type Unit } from "./diff";
import { Finder } from "./find";
import { FolderFind } from "./folder-find";
import { placeIcons } from "./icons";
import { clearImages, decorateCode, decorateImages, drawCharts } from "./media";
import { showNews } from "./news";
import { palettes } from "./palettes";
import { assignHeadingIds, findAnchor, renderMarkdown } from "./render";
import { activePalette, applySettings, isDark, onSystemTheme, resetSize, settings } from "./settings";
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
/** 每份文件「上次看完」時的內容，關掉程式就清掉。 */
const baselines = new Map<string, Unit[]>();
/** 每次開檔加一，讓比較慢的舊工作知道自己過期了。 */
let turn = 0;

const marks = new ChangeMarks();
const finder = new Finder(article, (label) => ($("find-count").textContent = label));
const tree = new FileTree($("tree-list"), (path) => void openPath(path));
const folderFind = new FolderFind(
  { input: $<HTMLInputElement>("folder-find"), results: $("tree-results"), status: $("tree-status"), tree: $("tree-files") },
  (path, line, query) => void openHit(path, line, query),
);

const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const baseName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;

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
);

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
    const inside = root && `${target.path.toLowerCase()}`.startsWith(`${root.toLowerCase().replace(/\\$/, "")}\\`);
    // 先把文件顯示出來，資料夾大的話清單晚一點到沒關係。
    await showDoc(target.path, hash);
    // 在同一個資料夾裡換檔不必重啟監看，重啟的瞬間會漏掉變動。
    if (!inside) await setRoot(target.root);
    // 補上「讀完檔案到開始監看」之間可能漏掉的變動。
    void refreshDoc();
  } catch (e) {
    toast(String(e));
  }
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
  root = next;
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

async function showDoc(path: string, hash: string) {
  const mine = ++turn;
  const text = await invoke<string>("read_doc", { path });
  if (mine !== turn) return;
  if (!samePath(path, docPath)) clearImages();
  docPath = path;
  notice("");
  $("empty").hidden = true;
  article.hidden = false;
  $("doc-name").textContent = baseName(path);
  $("doc-name").title = path;
  void getCurrentWindow().setTitle(`${baseName(path)} - Markdown檢視器`);
  tree.setActive(path);
  draw(text);
  scroller.scrollTop = 0;
  scroller.focus({ preventScroll: true });
  if (hash) findAnchor(article, hash)?.scrollIntoView();
  spy();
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
    if (mine !== turn) return;
    notice("");
    if (text === docText && !force) return;
    const back = holdPlace();
    draw(text, back);
  } catch (e) {
    if (mine === turn) notice(`${e}。下面是最後一次讀到的內容。`);
  }
}

type Restore = (before: Unit[], after: Unit[]) => void;

/** 記住畫面最上方是哪一段，更新後讓同一段回到同一個高度。 */
function holdPlace(): Restore {
  const top = scroller.getBoundingClientRect().top;
  if (scroller.scrollTop < 8) return () => (scroller.scrollTop = 0);
  const at = units.findIndex((u) => u.el!.getBoundingClientRect().bottom > top);
  const oldTop = scroller.scrollTop;
  const offset = at < 0 ? 0 : units[at].el!.getBoundingClientRect().top - top;
  return (before, after) => {
    scroller.scrollTop = oldTop;
    if (at < 0) return;
    const { oldToNew } = diffUnits(before, after);
    let i = at;
    while (i < oldToNew.length && oldToNew[i] < 0) i++;
    const el = i < oldToNew.length ? after[oldToNew[i]].el! : after.at(-1)?.el;
    if (el) scroller.scrollTop += el.getBoundingClientRect().top - top - (i === at ? offset : 0);
  };
}

function draw(text: string, restore?: Restore) {
  const before = snapshot(units);
  const summary = (d: Element) => d.querySelector("summary")?.textContent ?? "";
  const opened = new Set(restore ? [...article.querySelectorAll("details[open]")].map(summary) : []);

  const fresh = renderMarkdown(text);
  docText = text;
  units = collectUnits(fresh);
  headings = assignHeadingIds(fresh);
  decorateImages(fresh, docPath);
  decorateCode(fresh);
  // 程式碼和圖表外面多包了一層，圖表畫好後裡面還會整個換掉，所以改標外框。
  for (const u of units) u.el = u.el!.closest<HTMLElement>(".codeblock, .mermaid") ?? u.el;
  article.replaceChildren(...fresh.childNodes);
  for (const d of article.querySelectorAll("details")) if (opened.has(summary(d))) d.open = true;

  const key = docPath.toLowerCase();
  const baseline = baselines.get(key);
  if (baseline) marks.apply(article, units, diffUnits(baseline, units));
  else {
    baselines.set(key, snapshot(units));
    marks.apply(article, units, { status: units.map(() => "same"), removed: new Map(), oldToNew: new Int32Array() });
  }
  showChangeCount();
  buildToc();
  void drawCharts(article, activePalette());
  restore?.(before, units);
  if (!$("find").hidden) finder.search($<HTMLInputElement>("find-text").value, true);
  spy();
}

// ── 修改標示 ──────────────────────────────────────────

function showChangeCount(position = "") {
  $("changes").hidden = marks.count === 0;
  $("changes-count").textContent = position ? `修改 ${position}` : `${marks.count} 處修改`;
}

function stepChange(by: number) {
  if (marks.count) showChangeCount(marks.step(by));
}

function clearChanges() {
  if (!marks.count) return;
  baselines.delete(docPath.toLowerCase());
  draw(docText, holdPlace());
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

let spying = false;
scroller.addEventListener("scroll", () => {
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
  const path = await pick({ filters: [{ name: "Markdown", extensions: ["md", "markdown", "mdown", "mkd"] }] });
  if (path) await openPath(path);
}
async function pickFolder() {
  const path = await pick({ directory: true });
  if (path) await openPath(path);
}
for (const id of ["open-file", "empty-file"]) $(id).addEventListener("click", () => void pickFile());
for (const id of ["open-folder", "empty-folder"]) $(id).addEventListener("click", () => void pickFolder());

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

function syncControls() {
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
  const back = docPath ? holdPlace() : undefined;
  change();
  syncControls();
  back?.(units, units);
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
  if (ctrl && (key === "=" || key === "+")) return run(() => relayout(() => applySettings({ size: settings.size + 1 })));
  if (ctrl && key === "-") return run(() => relayout(() => applySettings({ size: settings.size - 1 })));
  if (ctrl && key === "0") return run(() => relayout(resetSize));
  // 重新整理網頁會忘記修改標示，改成重讀檔案。
  if (key === "f5" || (ctrl && key === "r")) {
    return run(() => {
      clearImages();
      void refreshDoc(true);
      void refreshTree();
      folderFind.refresh();
    });
  }
  if (key === "f3") return run(() => ($("find").hidden ? showFind() : finder.step(e.shiftKey ? -1 : 1)));
  if (key === "escape" && !$("find").hidden) return run(hideFind);
  if ($<HTMLDialogElement>("news").open) return;
  if (ctrl || e.altKey || e.isComposing || (e.target as Element).closest("input")) return;
  if (key === "n") run(() => stepChange(1));
  if (key === "p") run(() => stepChange(-1));
  if (key === "x") run(clearChanges);
});

// ── 啟動 ──────────────────────────────────────────────

async function start() {
  placeIcons();
  applySettings();
  syncControls();
  await listen<string>("open-path", (e) => void openPath(e.payload));
  await listen<{ docs: string[]; tree: boolean }>("files-changed", (e) => {
    if (e.payload.docs.some((p) => samePath(p, docPath))) void refreshDoc();
    if (e.payload.tree) void refreshTree();
    folderFind.refresh();
  });
  await getCurrentWebview().onDragDropEvent(({ payload }) => {
    if (payload.type === "enter") $("drop").hidden = false;
    if (payload.type === "leave" || payload.type === "drop") $("drop").hidden = true;
    if (payload.type === "drop" && payload.paths[0]) void openPath(payload.paths[0]);
  });
  const path = await invoke<string | null>("startup_path");
  if (path) await openPath(path);
  const version = await getVersion();
  showNews($<HTMLDialogElement>("news"), version);
  await updater.start(version);
}
void start();
