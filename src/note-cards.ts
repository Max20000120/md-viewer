// 意見的畫面：平常完全不顯示，打開開關後，滑鼠移到段落上才出現按鈕。
import type { Unit } from "./diff";
import { lineOf } from "./lines";
import { button } from "./media";
import { type Anchor, anchorAt, compose, follow, loadNotes, type Note, place, type Place, prints, quote, saveNotes } from "./notes";
import { baseName, samePath } from "./tabs";

interface Draft {
  /** 正在修改的意見；寫新的時候沒有。 */
  note?: Note;
  anchor: Anchor;
  box: HTMLElement;
  area: HTMLTextAreaElement;
}

interface Parts {
  /** 滑鼠所在段落旁邊的按鈕。 */
  add: HTMLElement;
  toggle: HTMLElement;
  badge: HTMLElement;
  bar: HTMLElement;
  count: HTMLElement;
  copy: HTMLElement;
  clear: HTMLElement;
}

function div(className: string, ...inside: (Node | string)[]) {
  const el = document.createElement("div");
  el.className = className;
  el.append(...inside);
  return el;
}

/** 段落在原始檔的行號。程式碼和清單外面多包了一層，要往裡面或外面找。 */
function lineAt(el: Element): number | undefined {
  for (const e of [el, ...el.querySelectorAll("*")]) if (lineOf(e) !== undefined) return lineOf(e);
  for (let e = el.parentElement; e; e = e.parentElement) if (lineOf(e) !== undefined) return lineOf(e);
}

export class NoteCards {
  on = false;
  private path = "";
  private units: Unit[] = [];
  private keys: string[] = [];
  private list: Note[] = [];
  private places = new Map<Note, Place>();
  private draft: Draft | null = null;
  private owners = new Map<Element, number>();
  private target = -1;

  constructor(
    private article: HTMLElement,
    private scroller: HTMLElement,
    private parts: Parts,
    private toast: (message: string) => void,
  ) {
    scroller.addEventListener("pointermove", (e) => this.hover(e.target as Element));
    scroller.addEventListener("pointerleave", () => this.aim(-1));
    parts.add.addEventListener("click", () => this.target >= 0 && this.write(anchorAt(this.units, this.keys, this.target)));
    parts.copy.addEventListener("click", () => void this.copy());
    parts.clear.addEventListener("click", () => this.clear());
  }

  /** 正在打字時，畫面更新後要把游標放回去。 */
  get typing() {
    return !!this.draft?.box.contains(document.activeElement);
  }

  setOn(on: boolean) {
    // 寫到一半就關掉開關，先幫忙存起來。
    if (!on) this.commit();
    this.on = on;
    this.render();
  }

  /** 文件重畫或換成別份時呼叫。 */
  show(path: string, units: Unit[], typing = false) {
    if (!samePath(path, this.path)) {
      this.commit();
      this.draft = null;
      this.path = path;
      this.list = path ? loadNotes(path) : [];
    }
    this.units = units;
    this.keys = this.on || this.list.length ? prints(units) : [];
    this.owners = new Map(units.map((u, i) => [u.el!, i]));
    this.render(typing);
  }

  private save() {
    try {
      saveNotes(this.path, this.list);
    } catch {
      this.toast("意見存不下了，請先清除其他文件裡用不到的意見");
    }
  }

  private render(typing = this.typing) {
    this.aim(-1);
    this.article.querySelectorAll(".note").forEach((el) => el.remove());
    // 讀不到內容時，先不要動意見原本的位置。
    const ready = this.units.length > 0;
    this.places.clear();
    if (ready && this.keys.length !== this.units.length) this.keys = prints(this.units);
    if (ready && this.list.length) {
      let moved = false;
      for (const note of this.list) {
        const spot = place(note, this.units, this.keys);
        this.places.set(note, spot);
        moved = follow(note, spot, this.keys) || moved;
      }
      if (moved) this.save();
    }
    if (ready && this.on) {
      const last = new Map<Element, Element>();
      const put = (at: number, card: HTMLElement) => {
        const el = this.units[at].el!;
        const wrapped = this.wrap(el, card);
        (last.get(el) ?? el).after(wrapped);
        last.set(el, wrapped);
      };
      for (const note of this.list) {
        const spot = this.places.get(note)!;
        if (this.draft?.note === note) put(spot.at, this.draft.box);
        else put(spot.at, this.card(note, spot));
      }
      if (this.draft && !this.draft.note) put(place(this.draft.anchor, this.units, this.keys).at, this.draft.box);
      if (typing) this.draft?.area.focus({ preventScroll: true });
    }
    this.showCount();
  }

  /** 表格的列後面只能再接一列。 */
  private wrap(el: Element, card: HTMLElement): HTMLElement {
    if (!(el instanceof HTMLTableRowElement)) return div("ui note", card);
    const row = document.createElement("tr");
    row.className = "ui note";
    const cell = row.insertCell();
    cell.colSpan = [...el.cells].reduce((n, c) => n + c.colSpan, 0) || 1;
    cell.append(card);
    return row;
  }

  private card(note: Note, { state }: Place): HTMLElement {
    const remove = button("刪除", "", () => {
      this.list.splice(this.list.indexOf(note), 1);
      this.save();
      this.render();
    });
    if (state === "same") return div("note-card", div("note-text", note.note), button("修改", "", () => this.write(note, note)), remove);
    const was = `${state === "changed" ? "這段已經改了" : "這段已經不在了"}，原本是${quote(note.text)}`;
    const card = div("note-card done", div("note-text", div("note-was", was), note.note));
    if (state === "changed")
      card.append(button("還要改", "", () => {
        // 改成針對現在的內容，下次複製就會再帶上。
        Object.assign(note, anchorAt(this.units, this.keys, this.places.get(note)!.at));
        this.save();
        this.render();
      }));
    card.append(remove);
    return card;
  }

  private write(anchor: Anchor, note?: Note) {
    // 前一則寫到一半就換地方寫，先存起來。
    this.commit();
    const area = document.createElement("textarea");
    area.rows = 2;
    area.placeholder = "想請 AI 怎麼改？";
    area.setAttribute("aria-label", "意見");
    area.value = note?.note ?? "";
    const done = () => {
      if (!area.value.trim()) return area.focus();
      this.commit();
      this.render(false);
      this.scroller.focus({ preventScroll: true });
    };
    const cancel = () => {
      this.draft = null;
      this.render(false);
      this.scroller.focus({ preventScroll: true });
    };
    area.addEventListener("keydown", (e) => {
      // 選字時的 Enter 和 Esc 是給輸入法用的。
      if (e.isComposing) return;
      if (e.key === "Enter" && e.ctrlKey) {
        e.preventDefault();
        done();
      } else if (e.key === "Escape") {
        e.stopPropagation();
        cancel();
      }
    });
    const ok = button(note ? "改好了" : "加入", "note-ok", done);
    ok.title = "Ctrl+Enter";
    const box = div("note-card editing", area, div("note-buttons", ok, button("取消", "", cancel)));
    this.draft = { note, anchor: { ...anchor }, box, area };
    this.render(true);
    area.setSelectionRange(area.value.length, area.value.length);
    box.scrollIntoView({ block: "nearest" });
  }

  /** 把寫到一半的內容存起來；沒寫東西就當作取消。 */
  private commit() {
    const draft = this.draft;
    this.draft = null;
    const text = draft?.area.value.trim();
    if (!draft || !text || text === draft.note?.note) return;
    if (draft.note) draft.note.note = text;
    else this.list.push({ ...draft.anchor, note: text });
    this.save();
  }

  /** 還沒處理的意見，依照在文件裡的順序。 */
  private open() {
    return this.list
      .filter((n) => this.places.get(n)?.state === "same")
      .sort((a, b) => this.places.get(a)!.at - this.places.get(b)!.at);
  }

  private copied = 0;
  private async copy() {
    if (this.draft) {
      this.commit();
      this.render(false);
    }
    const open = this.open();
    if (!open.length) return this.toast("沒有要交給 AI 的意見");
    const text = compose(baseName(this.path), open.map((n) => ({ line: lineAt(this.units[this.places.get(n)!.at].el!), text: n.text, note: n.note })));
    try {
      await navigator.clipboard.writeText(text);
      const { copy } = this.parts;
      copy.textContent = "已複製，貼給 AI 就行";
      clearTimeout(this.copied);
      this.copied = window.setTimeout(() => (copy.textContent = "複製給 AI"), 2500);
    } catch {
      this.toast("複製失敗，請再試一次");
    }
  }

  private asking = 0;
  /** 刪掉就回不來了，要按兩次。 */
  private clear() {
    const stop = () => {
      clearTimeout(this.asking);
      this.asking = 0;
      this.parts.clear.textContent = "全部清除";
    };
    if (!this.asking) {
      this.parts.clear.textContent = "再按一次就清除";
      this.asking = window.setTimeout(stop, 3000);
      return;
    }
    stop();
    this.draft = null;
    this.list = [];
    this.save();
    this.render(false);
  }

  private showCount() {
    const { toggle, badge, bar, count, copy, clear } = this.parts;
    const total = this.list.length;
    const open = this.open().length;
    toggle.setAttribute("aria-pressed", String(this.on));
    badge.hidden = !total;
    badge.textContent = String(total);
    bar.hidden = !this.on || !this.units.length;
    copy.hidden = clear.hidden = !total;
    const parts = [open && `${open} 則意見`, total - open && `${total - open} 則已經改過`].filter(Boolean);
    count.textContent = parts.join("，") || "滑鼠移到段落上，按右邊的按鈕寫意見";
  }

  private hover(el: Element) {
    if (!this.on || this.parts.add.contains(el)) return;
    if (el.closest(".note")) return this.aim(-1);
    let e: Element | null = el;
    while (e && e !== this.article && !this.owners.has(e)) e = e.parentElement;
    const at = e ? this.owners.get(e) : undefined;
    // 滑過段落之間的空白時維持不變，才移得到按鈕那邊。
    if (at !== undefined && this.units[at].kind !== "HR") this.aim(at);
  }

  private aim(at: number) {
    if (at === this.target && at >= 0) return;
    this.article.querySelector(".note-target")?.classList.remove("note-target");
    this.target = at;
    const { add } = this.parts;
    add.hidden = at < 0;
    if (at < 0) return;
    const el = this.units[at].el!;
    el.classList.add("note-target");
    const view = this.scroller.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const page = this.article.getBoundingClientRect();
    const margin = parseFloat(getComputedStyle(this.article).paddingRight);
    // 段落開頭已經捲出畫面時，按鈕停在看得到的地方。
    add.style.top = `${Math.max(box.top, view.top + 6) - view.top + this.scroller.scrollTop}px`;
    add.style.left = `${page.right - margin / 2 - add.offsetWidth / 2 - view.left}px`;
  }
}
