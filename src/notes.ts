// 寫給 AI 的意見：存檔、文件改了之後找回原本那一段，以及複製時的格式。
import { similarity, type Unit } from "./diff";
import { docKey } from "./seen";

/** 記住意見是寫給哪一段的。 */
export interface Anchor {
  kind: string;
  /** 那一段和前後段內容的指紋；空字串表示前面或後面沒有東西了。 */
  key: string;
  before: string;
  after: string;
  index: number;
  /** 當時的文字，改過之後拿來對照。 */
  text: string;
}

export interface Note extends Anchor {
  note: string;
}

export interface Place {
  /** 意見要放在第幾段下面。 */
  at: number;
  /** same：那段沒變；changed：改過了；gone：找不到了。 */
  state: "same" | "changed" | "gone";
}

const MAX_TEXT = 2000;
/** 那段改過時，在原本位置前後幾段內找。 */
const NEARBY = 40;

/** 內容的指紋，不必把整段程式碼存三份。 */
function print(s: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

export const prints = (units: Unit[]) => units.map((u) => print(u.key));

const around = (keys: string[], i: number) => ({ before: keys[i - 1] ?? "", after: keys[i + 1] ?? "", index: i });

export const anchorAt = (units: Unit[], keys: string[], i: number): Anchor => ({
  kind: units[i].kind,
  key: keys[i],
  text: units[i].text.slice(0, MAX_TEXT),
  ...around(keys, i),
});

/** 在目前的文件裡找出那一段。文件不能是空的。 */
export function place(a: Anchor, units: Unit[], keys: string[]): Place {
  // 一模一樣的段落可能有好幾個，先看前後文，再看誰離原本的位置近。
  const find = (key: string, score = (_: number) => 0) => {
    let best = -1;
    let top = -Infinity;
    keys.forEach((k, i) => {
      if (k !== key) return;
      const s = score(i) * keys.length - Math.abs(i - a.index);
      if (s > top) [best, top] = [i, s];
    });
    return best;
  };
  const same = find(a.key, (i) => +((keys[i - 1] ?? "") === a.before) + +((keys[i + 1] ?? "") === a.after));
  if (same >= 0) return { at: same, state: "same" };

  // 前後兩段還在的話，看它們中間剩下什麼就知道了。
  const p = a.before ? find(a.before) : -1;
  const n = a.after ? find(a.after) : units.length;
  const knowBefore = p >= 0 || !a.before;
  const knowAfter = n >= 0;
  if (knowBefore && knowAfter && n === p + 2) return { at: p + 1, state: "changed" };
  const last = units.length - 1;
  const clamp = (i: number) => Math.min(Math.max(i, 0), last);
  if (knowBefore && knowAfter && n === p + 1) return { at: clamp(p), state: "gone" };

  const expected = knowBefore ? p + 1 : knowAfter ? n - 1 : a.index;
  let best = -1;
  let top = 0.4;
  for (let i = clamp(expected - NEARBY); i <= clamp(expected + NEARBY); i++) {
    if (units[i].kind !== a.kind) continue;
    const s = similarity(a.text, units[i].text.slice(0, MAX_TEXT));
    if (s > top || (s === top && best < 0)) [best, top] = [i, s];
  }
  if (best >= 0) return { at: best, state: "changed" };
  return { at: clamp(expected - 1), state: "gone" };
}

/** 記下現在的位置，下次才從這裡找起。有變動時回傳 true。 */
export function follow(note: Note, { at, state }: Place, keys: string[]): boolean {
  if (state === "gone") return false;
  const now = around(keys, at);
  if (now.index === note.index && now.before === note.before && now.after === note.after) return false;
  Object.assign(note, now);
  return true;
}

export function quote(text: string, max = 80): string {
  const chars = [...text];
  return chars.length ? `「${chars.length > max ? `${chars.slice(0, max).join("")}…` : text}」` : "（圖片）";
}

/** 貼給 AI 的文字。行號從 0 起算，直接寫 HTML 的部分沒有行號。 */
export function compose(name: string, items: { line?: number; text: string; note: string }[]): string {
  const list = items.map(({ line, text, note }, i) => {
    const where = line === undefined ? "" : `第 ${line + 1} 行`;
    return `${i + 1}. ${where}${quote(text)}\n   → ${note.replace(/\n/g, "\n     ")}`;
  });
  return `${name} 有 ${items.length} 個地方要改：\n\n${list.join("\n\n")}\n`;
}

const slot = (path: string) => `notes:${docKey(path)}`;

export function loadNotes(path: string): Note[] {
  try {
    const list = JSON.parse(localStorage.getItem(slot(path)) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** 空間滿了會丟出錯誤，由呼叫的人告訴使用者。 */
export function saveNotes(path: string, notes: Note[]) {
  if (notes.length) localStorage.setItem(slot(path), JSON.stringify(notes));
  else localStorage.removeItem(slot(path));
}
