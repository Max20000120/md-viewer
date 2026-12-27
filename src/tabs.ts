// 開啟的分頁。清單和閱讀位置會存起來，下次開啟時復原。
import type { Unit } from "./diff";
import { addIcon } from "./icons";

const KEY = "tabs";
/** 移動超過這個距離才算拖曳，手抖一下仍然是點選。 */
const DRAG_START = 5;
/** 拖到離兩端這麼近時，自動捲動。 */
const EDGE = 40;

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
  /** 有還沒看的修改。不存檔，重開時重新比對。 */
  unseen?: boolean;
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
  /** 正在拖的分頁，以及按下的位置離它左緣多遠。 */
  private drag: { tab: Tab; grab: number; x: number } | null = null;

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

  /** 標上或拿掉橘點。只改那一點，不重畫，免得按到一半的分頁被換掉。 */
  setUnseen(tab: Tab, unseen: boolean) {
    tab.unseen = unseen;
    const dot = this.host.children[this.list.indexOf(tab)]?.querySelector<HTMLElement>(".dot");
    if (dot) dot.hidden = !unseen;
  }

  /** 往右或往左數的下一頁，到底就繞回來。 */
  beside(by: number): Tab | undefined {
    const at = this.list.findIndex((t) => samePath(t.path, this.active));
    return this.list[(at + by + this.list.length) % this.list.length];
  }

  /** 按住分頁時先等等看，真的移動了才開始拖。 */
  private press(tab: Tab, box: HTMLElement, down: PointerEvent) {
    if (down.button !== 0 || (down.target as Element).closest(".close")) return;
    const grab = down.clientX - box.getBoundingClientRect().left;
    const held = new AbortController();
    const { signal } = held;
    const release = () => {
      held.abort();
      this.drop();
    };
    // 監聽整個視窗，滑鼠離開分頁列或視窗時也跟得到。
    addEventListener("pointermove", (e) => {
      // 在別處放開、沒收到通知時，不要一直黏著滑鼠。
      if (!(e.buttons & 1)) return release();
      if (this.drag) {
        this.drag.x = e.clientX;
        return;
      }
      if (Math.abs(e.clientX - down.clientX) < DRAG_START || !this.list.includes(tab)) return;
      this.drag = { tab, grab, x: e.clientX };
      // 重畫後原本按住的按鈕已經換掉，放開時就不會又變成點選。
      if (samePath(tab.path, this.active)) this.render();
      else this.onPick(tab);
      this.follow();
    }, { signal });
    for (const type of ["pointerup", "pointercancel", "blur"]) addEventListener(type, release, { signal });
  }

  private follow() {
    if (!this.drag) return;
    const { left, right } = this.host.getBoundingClientRect();
    if (this.drag.x < left + EDGE) this.host.scrollLeft -= 8;
    if (this.drag.x > right - EDGE) this.host.scrollLeft += 8;
    this.place();
    requestAnimationFrame(() => this.follow());
  }

  /** 讓分頁跟著滑鼠；蓋過隔壁的一半就交換位置。 */
  private place() {
    const { tab, grab, x } = this.drag!;
    let at = this.list.indexOf(tab);
    const boxes = [...this.host.children] as HTMLElement[];
    const box = boxes[at];
    if (!box) return;
    const width = box.offsetWidth;
    const end = boxes.at(-1)!.offsetLeft + boxes.at(-1)!.offsetWidth;
    const wanted = x - grab - this.host.getBoundingClientRect().left + this.host.scrollLeft;
    const left = Math.max(0, Math.min(wanted, end - width));
    const middle = (b: Element | null) => (b as HTMLElement).offsetLeft + (b as HTMLElement).offsetWidth / 2;
    const from = at;
    while (box.nextElementSibling && left + width > middle(box.nextElementSibling)) {
      box.nextElementSibling.after(box);
      at++;
    }
    while (box.previousElementSibling && left < middle(box.previousElementSibling)) {
      box.previousElementSibling.before(box);
      at--;
    }
    if (at !== from) {
      this.list.splice(from, 1);
      this.list.splice(at, 0, tab);
    }
    box.style.transform = `translateX(${left - box.offsetLeft}px)`;
  }

  private drop() {
    if (!this.drag) return;
    this.place();
    this.drag = null;
    this.update();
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
    box.classList.toggle("dragging", tab === this.drag?.tab);
    box.addEventListener("pointerdown", (e) => this.press(tab, box, e));
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.title = "有還沒看的修改";
    dot.setAttribute("role", "img");
    dot.setAttribute("aria-label", dot.title);
    dot.hidden = !tab.unseen;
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
    box.append(pick, dot, close);
    return box;
  }
}
