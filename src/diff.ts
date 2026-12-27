// 以「段落」為單位比較兩個版本：一般段落、每個清單項目、表格的每一列、整塊程式碼。

export interface Unit {
  /** 要上色的元素。只留文字給基準版本用時不需要。 */
  el?: HTMLElement;
  kind: string;
  key: string;
  text: string;
}

export type Status = "same" | "added" | "modified";

export interface Diff {
  status: Status[];
  /** 新版第 i 個段落「之前」被刪掉的內容；i 等於段落數表示在文件最後。 */
  removed: Map<number, string[]>;
  /** 舊段落對應到新版的位置，-1 表示已刪除。 */
  oldToNew: Int32Array;
}

const CONTAINERS = new Set(["BLOCKQUOTE", "DETAILS", "DIV", "SECTION", "ARTICLE", "CENTER", "MAIN"]);
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

export function collectUnits(root: HTMLElement): Unit[] {
  const units: Unit[] = [];
  const add = (el: HTMLElement, kind = el.tagName) => {
    // 程式碼的縮排也算內容，不能把空白併掉。
    const html = kind === "PRE" ? el.innerHTML : squash(el.innerHTML);
    units.push({ el, kind, key: `${kind}|${el.getAttribute("align") ?? ""}|${html}`, text: squash(el.textContent ?? "") });
  };

  const list = (el: Element) => {
    for (const li of [...el.children] as HTMLElement[]) {
      if (li.tagName !== "LI") continue;
      // 把項目自己的內容包起來，標示時才不會連子清單一起上色。
      const own = document.createElement("div");
      own.className = "item";
      const isList = (n: Node) => n.nodeName === "UL" || n.nodeName === "OL";
      while (li.firstChild && !isList(li.firstChild)) own.append(li.firstChild);
      li.prepend(own);
      add(own, "LI");
      for (const child of [...li.children] as HTMLElement[]) {
        if (child === own) continue;
        if (isList(child)) list(child);
        else add(child);
      }
    }
  };

  const walk = (el: Element) => {
    for (const child of [...el.children] as HTMLElement[]) {
      const looseText = [...child.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      if (child.tagName === "UL" || child.tagName === "OL") list(child);
      else if (child.tagName === "TABLE") child.querySelectorAll("tr").forEach((tr) => add(tr));
      else if (CONTAINERS.has(child.tagName) && child.children.length && !looseText) walk(child);
      else add(child);
    }
  };
  walk(root);
  return units;
}

/** 去掉元素參照，讓舊版畫面可以被回收。 */
export const snapshot = (units: Unit[]): Unit[] => units.map(({ kind, key, text }) => ({ kind, key, text }));

export const sameUnits = (a: Unit[], b: Unit[]) => a.length === b.length && a.every((u, i) => u.key === b[i].key);

const MAX_TABLE = 16_000_000;
/** 找「改過的」段落時最多往後看幾段，免得整份換掉的大文件算太久。 */
const LOOKAHEAD = 40;

/** 找出兩邊沒變的段落，回傳遞增的 [舊, 新] 配對。 */
function matches(a: string[], b: string[]): [number, number][] {
  const out: [number, number][] = [];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) out.push([start, start++]);
  let endA = a.length;
  let endB = b.length;
  const tail: [number, number][] = [];
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) tail.push([--endA, --endB]);

  const n = endA - start;
  const m = endB - start;
  if (n && m && n * m <= MAX_TABLE && Math.min(n, m) < 65535) {
    const w = m + 1;
    const lcs = new Uint16Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        lcs[i * w + j] =
          a[start + i] === b[start + j]
            ? lcs[(i + 1) * w + j + 1] + 1
            : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
    for (let i = 0, j = 0; i < n && j < m; ) {
      if (a[start + i] === b[start + j]) out.push([start + i++, start + j++]);
      else if (lcs[(i + 1) * w + j] >= lcs[i * w + j + 1]) i++;
      else j++;
    }
  } else if (n && m) {
    // 改動大到不適合精算時，依序往後找第一個相同的段落。
    const where = new Map<string, number[]>();
    for (let j = endB - 1; j >= start; j--) {
      const at = where.get(b[j]);
      if (at) at.push(j);
      else where.set(b[j], [j]);
    }
    let last = start - 1;
    for (let i = start; i < endA; i++) {
      const at = where.get(a[i]);
      while (at?.length && at[at.length - 1] <= last) at.pop();
      if (at?.length) out.push([i, (last = at.pop()!)]);
    }
  }
  return out.concat(tail.reverse());
}

/** 兩段文字的相似度（0–1），用相鄰兩字比較，中英文都適用。 */
export function similarity(a: string, b: string): number {
  a = a.slice(0, 2000);
  b = b.slice(0, 2000);
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const seen = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const g = a.slice(i, i + 2);
    seen.set(g, (seen.get(g) ?? 0) + 1);
  }
  let hit = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.slice(i, i + 2);
    const left = seen.get(g) ?? 0;
    if (left) {
      hit++;
      seen.set(g, left - 1);
    }
  }
  return (2 * hit) / (a.length + b.length - 2);
}

export function diffUnits(before: Unit[], after: Unit[]): Diff {
  const status: Status[] = new Array(after.length).fill("same");
  const removed = new Map<number, string[]>();
  const oldToNew = new Int32Array(before.length).fill(-1);
  const drop = (at: number, unit: Unit) => {
    const list = removed.get(at);
    if (list) list.push(unit.text);
    else removed.set(at, [unit.text]);
  };

  const same = matches(before.map((u) => u.key), after.map((u) => u.key));
  let i = 0;
  let j = 0;
  for (const [mi, mj] of [...same, [before.length, after.length] as [number, number]]) {
    // 兩個相同段落之間的部分：先配對「改過的」，剩下的才算新增或刪除。
    for (; j < mj; j++) {
      const limit = Math.min(mi, i + LOOKAHEAD);
      let k = i;
      while (k < limit && !(before[k].kind === after[j].kind && similarity(before[k].text, after[j].text) >= 0.4)) k++;
      if (k < limit) {
        for (; i < k; i++) drop(j, before[i]);
        status[j] = "modified";
        oldToNew[i++] = j;
      } else {
        status[j] = "added";
      }
    }
    for (; i < mi; i++) drop(mj, before[i]);
    if (mi < before.length) {
      oldToNew[mi] = mj;
      i = mi + 1;
      j = mj + 1;
    }
  }
  return { status, removed, oldToNew };
}
