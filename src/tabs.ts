// 開啟的分頁。清單和閱讀位置會存起來，下次開啟時復原。
import type { Unit } from "./diff";
import { addIcon } from "./icons";

const KEY = "tabs";

/** 看到哪裡：畫面最上方是第幾段（-1 表示不在任何一段）、離上緣多遠，以及展開了哪些摺疊區塊。 */
export interface View {
  top: number;
  at: number;
  offset: number;
  open: string[];
}

export interface Tab {
  path: string;
  /** 切到這一頁時，左邊要列出的資料夾。 */
  root: string;
  view?: View;
  /** 離開這一頁時的內容，用來對回閱讀位置，或在檔案不見時顯示。不存檔。 */
  last?: { text: string; units: Unit[] };
}

export const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const baseName = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
const parentName = (path: string) => baseName(path.replace(/[\\/][^\\/]*$/, ""));

function readView(v: any): View | undefined {
  if (![v?.top, v?.at, v?.offset].every(Number.isFinite) || !Array.isArray(v.open)) return undefined;
  return { top: v.top, at: v.at, offset: v.offset, open: v.open.map(String) };
}

export class Tabs {
  list: Tab[] = [];
  /** 目前這一頁的路徑；沒有分頁時是空字串。 */
  active = "";
  /** 左邊列出的資料夾。 */
  root = "";
  private shown = "";

  constructor(
    private host: HTMLElement,
    private onPick: (tab: Tab) => void,
    private onClose: (tab: Tab) => void,
  ) {
    // 分頁太多排不下時，用滾輪左右捲。
    host.addEventListener("wheel", (e) => {
      if (!e.deltaY || e.shiftKey) return;
      e.preventDefault();
      host.scrollLeft += e.deltaY;
    }, { passive: false });
    this.load();
    this.render();
  }

  get current() {
    return this.find(this.active);
  }

  find(path: string) {
    return this.list.find((t) => samePath(t.path, path));
  }

  /** 同一份檔案只會有一頁，已經開著就用原本那頁。 */
  add(path: string, root: string): Tab {
    let tab = this.find(path);
    if (!tab) {
      tab = { path, root };
      this.list.push(tab);
      this.update();
    }
    return tab;
  }

  activate(tab: Tab) {
    this.active = tab.path;
    this.update();
  }

  /** 關掉一頁。關的是目前這頁時，換到右邊那頁，沒有就換左邊。 */
  remove(tab: Tab) {
    const at = this.list.indexOf(tab);
    if (at < 0) return;
    this.list.splice(at, 1);
    if (samePath(tab.path, this.active)) this.active = (this.list[at] ?? this.list[at - 1])?.path ?? "";
    this.update();
  }

  /** 往右或往左數的下一頁，到底就繞回來。 */
  beside(by: number): Tab | undefined {
    const at = this.list.findIndex((t) => samePath(t.path, this.active));
    return this.list[(at + by + this.list.length) % this.list.length];
  }

  save() {
    const list = this.list.map(({ path, root, view }) => ({ path, root, view }));
    localStorage.setItem(KEY, JSON.stringify({ list, active: this.active, root: this.root }));
  }

  private load() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
      for (const t of saved.list ?? []) {
        if (typeof t?.path !== "string" || typeof t.root !== "string" || this.find(t.path)) continue;
        this.list.push({ path: t.path, root: t.root, view: readView(t.view) });
      }
      if (typeof saved.root === "string") this.root = saved.root;
      this.active = (this.find(String(saved.active)) ?? this.list.at(-1))?.path ?? "";
    } catch {
      /* 存的內容壞了，就用讀到的部分 */
    }
  }

  private update() {
    this.save();
    this.render();
  }

  private render() {
    const left = this.host.scrollLeft;
    this.host.hidden = !this.list.length;
    this.host.replaceChildren(...this.list.map((tab) => this.draw(tab)));
    this.host.scrollLeft = left;
    if (this.shown !== this.active) this.host.querySelector(".active")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    this.shown = this.active;
  }

  private draw(tab: Tab) {
    const name = baseName(tab.path);
    const box = document.createElement("div");
    box.className = "tab";
    box.title = tab.path;
    const pick = document.createElement("button");
    pick.type = "button";
    pick.className = "pick";
    pick.append(name);
    // 檔名一樣時，加上資料夾才分得出來。
    if (this.list.some((t) => t !== tab && samePath(baseName(t.path), name))) {
      const folder = document.createElement("span");
      folder.textContent = parentName(tab.path);
      pick.append(" ", folder);
    }
    if (samePath(tab.path, this.active)) {
      box.classList.add("active");
      pick.setAttribute("aria-current", "page");
    }
    pick.addEventListener("click", () => this.onPick(tab));
    const close = document.createElement("button");
    close.type = "button";
    close.className = "close";
    close.title = "關閉（Ctrl+W）";
    close.setAttribute("aria-label", `關閉 ${name}`);
    addIcon(close, "x");
    close.addEventListener("click", () => this.onClose(tab));
    // 中鍵關閉；擋掉按下時的自動捲動。
    box.addEventListener("mousedown", (e) => e.button === 1 && e.preventDefault());
    box.addEventListener("auxclick", (e) => e.button === 1 && this.onClose(tab));
    box.append(pick, close);
    return box;
  }
}
