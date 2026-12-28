// 意見的畫面：反白文字後，旁邊會出現寫意見的按鈕。寫好的意見放在那一段下面。
import type { Unit } from "./diff";
import { lineOf } from "./lines";
import { button } from "./media";
import { type Anchor, anchorAt, compose, follow, loadNotes, type Note, place, type Place, prints, quote, saveNotes, source } from "./notes";
import { type Picked, pickedIn } from "./picked";
import { samePath } from "./tabs";

interface Draft {
  /** 正在修改的意見；寫新的時候沒有。 */
  note?: Note;
  anchor: Anchor;
  box: HTMLElement;
  area: HTMLTextAreaElement;
}

interface Parts {
  /** 反白後出現在旁邊的按鈕。 */
  add: HTMLElement;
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

/** 按鈕離文字和畫面邊緣多遠。 */
const GAP = 6;

/** 段落在原始檔的行號。程式碼和清單外面多包了一層，要往裡面或外面找。 */
function lineAt(el: Element): number | undefined {
  for (const e of [el, ...el.querySelectorAll("*")]) if (lineOf(e) !== undefined) return lineOf(e);
  for (let e = el.parentElement; e; e = e.parentElement) if (lineOf(e) !== undefined) return lineOf(e);
}

export class NoteCards {
  private path = "";
  private units: Unit[] = [];
  private keys: string[] = [];
  private list: Note[] = [];
  private places = new Map<Note, Place>();
  private draft: Draft | null = null;
  private picked: Picked | null = null;
  /** 滑鼠還按著，可能還在選。 */
  private dragging = false;

  constructor(
    private article: HTMLElement,
    private scroller: HTMLElement,
    private parts: Parts,
    private toast: (message: string) => void,
  ) {
    // 選完放開滑鼠才出現，拖曳途中不會一直跳。點一下取消反白時，放開之後選取才會消失，所以晚一步再看。
    const release = () => {
      this.dragging = false;
      setTimeout(() => this.aim());
    };
    document.addEventListener("pointerdown", () => (this.dragging = true));
    document.addEventListener("pointerup", release);
    document.addEventListener("pointercancel", release);
    // 按捲軸時收不到放開的通知。
    document.addEventListener("pointermove", (e) => this.dragging && !e.buttons && release());
    document.addEventListener("selectionchange", () => this.aim());
    // 改行寬、圖表畫好之後，反白的字會換位置。
    new ResizeObserver(() => this.picked && this.aim()).observe(article);
    // 按下去時不要讓反白消失。
    parts.add.addEventListener("mousedown", (e) => e.preventDefault());
    parts.add.addEventListener("click", () => this.start());
    parts.copy.addEventListener("click", () => void this.copy());
    parts.clear.addEventListener("click", () => this.clear());
  }

  /** 正在打字時，畫面更新後要把游標放回去。 */
  get typing() {
    return !!this.draft?.box.contains(document.activeElement);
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
    this.keys = prints(units);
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
    this.article.querySelectorAll(".note").forEach((el) => el.remove());
    // 讀不到內容時，先不要動意見原本的位置。
    const ready = this.units.length > 0;
    this.places.clear();
    if (ready && this.list.length) {
      let moved = false;
      for (const note of this.list) {
        const spot = place(note, this.units, this.keys);
        this.places.set(note, spot);
        moved = follow(note, spot, this.keys) || moved;
      }
      if (moved) this.save();
    }
    if (ready) {
      const last = new Map<Element, Element>();
      const put = ({ at, span }: Place, card: HTMLElement) => {
        const el = this.units[at + span - 1].el!;
        const wrapped = this.wrap(el, card);
        (last.get(el) ?? el).after(wrapped);
        last.set(el, wrapped);
      };
      for (const note of this.list) {
        const spot = this.places.get(note)!;
        put(spot, this.draft?.note === note ? this.draft.box : this.card(note, spot));
      }
      if (this.draft && !this.draft.note) put(place(this.draft.anchor, this.units, this.keys), this.draft.box);
      if (typing) this.draft?.area.focus({ preventScroll: true });
    }
    this.showCount();
    this.aim();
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
    if (state === "same") return div("note-card", div("note-text", ...this.about(note), note.note), button("修改", "", () => this.write(note, note)), remove);
    const was = `${state === "changed" ? "這段已經改了" : "這段已經不在了"}，原本是${source(note)}`;
    const card = div("note-card done", div("note-text", div("note-was", was), note.note));
    if (state === "changed")
      card.append(button("還要改", "", () => {
        // 改成針對現在的內容，下次複製就會再帶上。
        const { at, span } = this.places.get(note)!;
        Object.assign(note, anchorAt(this.units, this.keys, at, span));
        this.save();
        this.render();
      }));
    card.append(remove);
    return card;
  }

  /** 只針對段落裡的幾個字，或一次選了好幾段時，要看得出是在說哪裡。 */
  private about({ text, pick, span }: Anchor) {
    return pick || span ? [div("note-was", quote(pick || text))] : [];
  }

  /** 對反白的地方寫意見。 */
  private start() {
    const { picked } = this;
    if (!picked) return;
    getSelection()?.removeAllRanges();
    this.write(anchorAt(this.units, this.keys, picked.at, picked.span, picked.pick));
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
    const box = div("note-card editing", ...this.about(anchor), area, div("note-buttons", ok, button("取消", "", cancel)));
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
    const text = compose(
      open.map((n) => {
        const { at, span } = this.places.get(n)!;
        return { ...n, line: lineAt(this.units[at].el!), to: lineAt(this.units[at + span - 1].el!) };
      }),
    );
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
    const { bar, count } = this.parts;
    const total = this.list.length;
    const open = this.open().length;
    bar.hidden = !total || !this.units.length;
    const parts = [open && `${open} 則意見`, total - open && `${total - open} 則已經改過`].filter(Boolean);
    count.textContent = parts.join("，");
  }

  /** 反白了文件裡的字，就在後面放上按鈕；沒有就收起來。 */
  private aim() {
    const { add } = this.parts;
    const selection = getSelection();
    this.picked = !this.dragging && selection?.rangeCount ? pickedIn(selection.getRangeAt(0), this.units) : null;
    const end = this.picked && [...this.picked.tail.getClientRects()].filter((r) => r.width > 1).at(-1);
    add.hidden = !end;
    if (!end) return;
    const view = this.scroller.getBoundingClientRect();
    // 反白的尾端不在畫面上時，按鈕停在看得到的地方。
    const clamp = (n: number, size: number) => Math.max(GAP, Math.min(n, size - GAP));
    const top = clamp(end.bottom + GAP - view.top, this.scroller.clientHeight - add.offsetHeight);
    const left = clamp(end.right - add.offsetWidth / 2 - view.left, this.scroller.clientWidth - add.offsetWidth);
    add.style.top = `${top + this.scroller.scrollTop}px`;
    add.style.left = `${left + this.scroller.scrollLeft}px`;
  }
}
