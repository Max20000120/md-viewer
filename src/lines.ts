// 記住每個段落在原始檔的第幾行（從 0 起算）。
// 不寫在 DOM 屬性上，否則上方多一行，比對時整份文件都會被當成改過。
const lines = new WeakMap<Element, number>();

export const lineOf = (el: Element) => lines.get(el);

export function setLine(el: Element, line: number | undefined) {
  if (line !== undefined) lines.set(el, line);
}
