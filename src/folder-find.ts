// 整個資料夾的搜尋：輸入框和結果清單。實際找檔案在 src-tauri/src/search.rs。
import { invoke } from "@tauri-apps/api/core";

interface LineHit {
  line: number;
  before: string;
  hit: string;
  after: string;
}

interface FileHit {
  name: string;
  path: string;
  folder: string;
  count: number;
  lines: LineHit[];
}

interface Found {
  files: FileHit[];
  more: boolean;
  partial: boolean;
}

interface Parts {
  input: HTMLInputElement;
  results: HTMLElement;
  status: HTMLElement;
  /** 沒在搜尋時顯示的檔案清單。 */
  tree: HTMLElement;
}

/** line 是 null 代表只有檔名符合，開檔就好。 */
type Pick = (path: string, line: number | null, query: string) => void;

function span(className: string, ...content: (string | Node)[]) {
  const el = document.createElement("span");
  el.className = className;
  el.append(...content);
  return el;
}

function mark(text: string) {
  const el = document.createElement("mark");
  el.textContent = text;
  return el;
}

export class FolderFind {
  private root = "";
  private files: FileHit[] = [];
  private shown = "";
  private picked = "";
  private timer = 0;
  /** 每次搜尋加一，比較慢的舊結果回來時就不理它。 */
  private run = 0;

  constructor(private ui: Parts, private onPick: Pick) {
    ui.input.addEventListener("input", (e) => {
      // 注音還沒選完字時先不找。
      if (!(e as InputEvent).isComposing) this.later();
    });
    ui.input.addEventListener("compositionend", () => this.later());
    ui.input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter") {
        e.preventDefault();
        void this.openFirst();
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        this.clear();
      }
    });
  }

  private get query() {
    return this.ui.input.value.trim();
  }

  setRoot(root: string) {
    if (root.toLowerCase() !== this.root.toLowerCase()) this.clear();
    this.root = root;
  }

  focus(text = "") {
    if (text) this.ui.input.value = text;
    this.ui.input.focus();
    this.ui.input.select();
    if (text) void this.search();
  }

  clear() {
    this.ui.input.value = "";
    void this.search();
  }

  /** 檔案有變動時重找一次。 */
  refresh() {
    if (this.query && !this.timer) void this.search(true);
  }

  private later() {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.search(), 200);
  }

  private async openFirst() {
    if (this.timer) await this.search();
    const first = this.files[0];
    if (first) this.pick(first, first.lines[0]);
  }

  private async search(quiet = false) {
    clearTimeout(this.timer);
    this.timer = 0;
    const mine = ++this.run;
    const { query, root } = this;
    this.ui.tree.hidden = !!query;
    this.ui.results.hidden = this.ui.status.hidden = !query;
    if (!query) {
      this.files = [];
      this.shown = this.picked = "";
      this.ui.results.replaceChildren();
      this.ui.status.textContent = "";
      return;
    }
    if (!quiet) this.ui.status.textContent = "搜尋中…";
    try {
      const found = await invoke<Found | null>("search_tree", { root, query });
      if (mine !== this.run || !found) return;
      this.files = found.files;
      this.ui.status.textContent = summary(found);
      const key = JSON.stringify([query, found.files]);
      if (key === this.shown) return;
      this.shown = key;
      const top = quiet ? this.ui.results.scrollTop : 0;
      this.render(query);
      this.ui.results.scrollTop = top;
    } catch (e) {
      if (mine === this.run) this.ui.status.textContent = String(e);
    }
  }

  private pick(file: FileHit, line?: LineHit) {
    this.picked = `${file.path}|${line?.line ?? ""}`;
    this.showPicked();
    this.onPick(file.path, line?.line ?? null, this.query);
  }

  private showPicked() {
    for (const b of this.ui.results.querySelectorAll<HTMLElement>(".line")) {
      if (b.dataset.key === this.picked) b.setAttribute("aria-current", "true");
      else b.removeAttribute("aria-current");
    }
  }

  private render(query: string) {
    const list = document.createElement("ul");
    for (const file of this.files) {
      const item = document.createElement("li");
      const head = this.button("hit-file", file.path, () => this.pick(file, file.lines[0]));
      const at = file.name.toLowerCase().indexOf(query.toLowerCase());
      const end = at + query.length;
      const name = at < 0 ? [file.name] : [file.name.slice(0, at), mark(file.name.slice(at, end)), file.name.slice(end)];
      head.append(span("name", ...name), span("folder", file.folder));
      if (file.count) head.append(span("count", String(file.count)));
      item.append(head);
      for (const line of file.lines) {
        const text = line.before + line.hit + line.after;
        const row = this.button("line", text, () => this.pick(file, line));
        row.dataset.key = `${file.path}|${line.line}`;
        row.append(span("text", line.before, mark(line.hit), line.after));
        item.append(row);
      }
      list.append(item);
    }
    this.ui.results.replaceChildren(list);
    this.showPicked();
  }

  private button(className: string, title: string, onClick: () => void) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = className;
    b.title = title;
    b.addEventListener("click", onClick);
    return b;
  }
}

function summary({ files, more, partial }: Found): string {
  const total = files.reduce((sum, f) => sum + f.count, 0);
  const main = !files.length ? "找不到" : total ? `${files.length} 個檔案，${total} 處` : `${files.length} 個檔案`;
  if (more) return `${main}（結果太多，只列出一部分）`;
  return partial ? `${main}（資料夾太大，只找了一部分）` : main;
}
