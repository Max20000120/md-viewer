// 檔案內搜尋。用瀏覽器的 Highlight 功能上色，不改動文件的 DOM。
import { lineOf } from "./lines";

const BLOCKS = "p,li,.item,h1,h2,h3,h4,h5,h6,pre,td,th,summary,blockquote,div,dt,dd";
const SKIP = ".ui,.mermaid,svg";

export function findRanges(root: HTMLElement, query: string, limit = 5000): Range[] {
  const needle = query.toLowerCase();
  if (!needle) return [];
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let block: Element | null = null;
  let nodes: Text[] = [];

  // 同一段的文字接起來找，跨過粗體或連結也找得到。
  const flush = () => {
    const raw = nodes.map((n) => n.data).join("");
    const lower = raw.toLowerCase();
    const text = lower.length === raw.length ? lower : raw;
    for (let at = text.indexOf(needle); at >= 0 && ranges.length < limit; at = text.indexOf(needle, at + needle.length)) {
      const range = document.createRange();
      let pos = 0;
      for (const node of nodes) {
        const end = pos + node.length;
        if (at >= pos && at < end) range.setStart(node, at - pos);
        if (at + needle.length > pos && at + needle.length <= end) {
          range.setEnd(node, at + needle.length - pos);
          break;
        }
        pos = end;
      }
      ranges.push(range);
    }
    nodes = [];
  };

  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    const parent = n.parentElement!;
    if (parent.closest(SKIP)) continue;
    const owner = parent.closest(BLOCKS);
    if (owner !== block) {
      flush();
      block = owner;
    }
    nodes.push(n);
  }
  flush();
  return ranges;
}

export interface Spot {
  /** 對應到第幾個搜尋結果；-1 表示那個字沒有顯示在畫面上，例如在連結網址或圖表原始碼裡。 */
  index: number;
  /** 原始檔那一行所在的段落。 */
  block: Element | null;
}

/** 把原始檔的行號對應到畫面上的搜尋結果。 */
export function locate(root: HTMLElement, ranges: Range[], query: string, source: string, line: number): Spot {
  const blocks = [...root.querySelectorAll("*")].filter((el) => lineOf(el) !== undefined);
  let start = -1;
  let block: Element | null = null;
  for (const el of blocks) {
    const at = lineOf(el)!;
    if (at <= line && at >= start) [start, block] = [at, el];
  }

  // 每個結果屬於它前面最近的那個段落；直接寫 HTML 的部分沒有行號，也算在前一段。
  const same: number[] = [];
  let next = 0;
  ranges.forEach((range, i) => {
    while (next < blocks.length && !(range.startContainer.compareDocumentPosition(blocks[next]) & Node.DOCUMENT_POSITION_FOLLOWING)) next++;
    if ((next ? lineOf(blocks[next - 1])! : -1) === start) same.push(i);
  });

  // 同一段有好幾個時，看這一行之前已經出現過幾次。
  const earlier = source.split(/\r\n?|\n/).slice(Math.max(start, 0), line).join("\n");
  const skip = earlier.toLowerCase().split(query.toLowerCase()).length - 1;
  return { index: same.length ? same[Math.min(skip, same.length - 1)] : -1, block };
}

export class Finder {
  private ranges: Range[] = [];
  private index = -1;

  constructor(private root: HTMLElement, private onChange: (label: string) => void) {}

  search(query: string, keepIndex = false) {
    this.ranges = findRanges(this.root, query);
    this.index = this.ranges.length ? (keepIndex ? Math.min(Math.max(this.index, 0), this.ranges.length - 1) : this.firstVisible()) : -1;
    this.paint();
    if (!keepIndex) this.reveal();
    this.onChange(query ? (this.ranges.length ? `${this.index + 1} / ${this.ranges.length}` : "找不到") : "");
  }

  /** 跳到原始檔某一行的結果。那個字沒有顯示在畫面上時，停在那一段並回傳 false。 */
  goToLine(query: string, source: string, line: number): boolean {
    const ranges = findRanges(this.root, query);
    const { index, block } = locate(this.root, ranges, query, source, line);
    if (index < 0) {
      this.clear();
      if (block) {
        openAncestors(block);
        block.scrollIntoView({ block: "center" });
      }
      return false;
    }
    this.ranges = ranges;
    this.index = index;
    this.paint();
    this.reveal();
    this.onChange(`${index + 1} / ${ranges.length}`);
    return true;
  }

  step(by: number) {
    if (!this.ranges.length) return;
    this.index = (this.index + by + this.ranges.length) % this.ranges.length;
    this.paint();
    this.reveal();
    this.onChange(`${this.index + 1} / ${this.ranges.length}`);
  }

  clear() {
    this.ranges = [];
    this.index = -1;
    this.paint();
    this.onChange("");
  }

  private firstVisible() {
    const top = this.root.parentElement!.getBoundingClientRect().top;
    const i = this.ranges.findIndex((r) => r.getBoundingClientRect().top >= top);
    return i < 0 ? 0 : i;
  }

  private paint() {
    CSS.highlights.set("find", new Highlight(...this.ranges));
    const now = this.ranges[this.index];
    CSS.highlights.set("find-now", now ? new Highlight(now) : new Highlight());
    CSS.highlights.get("find-now")!.priority = 1;
  }

  private reveal() {
    const range = this.ranges[this.index];
    const el = range?.startContainer.parentElement;
    if (!el) return;
    openAncestors(el);
    el.scrollIntoView({ block: "center" });
    // 段落或程式碼比畫面還長時，置中的是整段，要再捲到那個字。
    const view = this.root.parentElement!;
    const box = view.getBoundingClientRect();
    const at = range.getBoundingClientRect();
    if (at.top < box.top || at.bottom > box.bottom) view.scrollTop += at.top - box.top - box.height / 2;
  }
}

/** 目標若藏在收合的 <details> 裡，先把它展開。 */
export function openAncestors(el: Element) {
  for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
}
