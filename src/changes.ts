// 把比對結果畫到文件上，並提供「下一處修改」。
import type { Diff, Unit } from "./diff";
import { openAncestors } from "./find";

export class ChangeMarks {
  /** 每一處修改的第一個元素；連在一起的修改算同一處。 */
  private spots: HTMLElement[] = [];
  private index = -1;

  get count() {
    return this.spots.length;
  }

  apply(root: HTMLElement, units: Unit[], diff: Diff) {
    this.spots = [];
    this.index = -1;
    let previousChanged = false;
    for (let i = 0; i <= units.length; i++) {
      const gone = diff.removed.get(i);
      const marker = gone && this.placeRemoved(root, units, i, gone);
      const changed = i < units.length && diff.status[i] !== "same";
      if (changed) units[i].el!.classList.add("changed", diff.status[i]);
      if ((marker || changed) && !previousChanged) this.spots.push(marker || units[i].el!);
      // 刪除記號後面若接著沒改的段落，這一處就到此為止。
      previousChanged = changed;
    }
  }

  step(by: number): string {
    if (!this.spots.length) return "";
    this.index = this.index < 0 ? this.nearest(by) : (this.index + by + this.spots.length) % this.spots.length;
    const el = this.spots[this.index];
    openAncestors(el);
    el.scrollIntoView({ block: "center" });
    el.classList.remove("flash");
    void el.offsetWidth;
    el.classList.add("flash");
    return `${this.index + 1} / ${this.spots.length}`;
  }

  private nearest(by: number) {
    const middle = innerHeight / 2;
    const tops = this.spots.map((el) => el.getBoundingClientRect().top);
    if (by > 0) {
      const i = tops.findIndex((t) => t > middle);
      return i < 0 ? 0 : i;
    }
    const i = tops.findLastIndex((t) => t < middle);
    return i < 0 ? tops.length - 1 : i;
  }

  private placeRemoved(root: HTMLElement, units: Unit[], at: number, texts: string[]): HTMLElement {
    const mark = document.createElement("span");
    mark.className = "ui removed";
    mark.textContent = `刪除 ${texts.length} 處`;
    mark.title = texts.map((t) => (t.length > 200 ? `${t.slice(0, 200)}…` : t) || "（圖片或分隔線）").join("\n\n");
    const next = units[at];
    if (!next) root.append(mark);
    else if (next.kind === "LI") (next.el!.querySelector(":scope > p") ?? next.el!).prepend(mark);
    else if (next.kind === "TR") ((next.el as HTMLTableRowElement).cells[0] ?? next.el!).prepend(mark);
    else next.el!.before(mark);
    if (!next || (next.kind !== "LI" && next.kind !== "TR")) mark.classList.add("block");
    return mark;
  }
}
