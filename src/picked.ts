// 反白的範圍對應到哪幾段，寫意見時用。
import type { Unit } from "./diff";

export interface Picked {
  /** 從第幾段開始，總共幾段。 */
  at: number;
  span: number;
  /** 反白的文字；整段都選了，或只選到圖片時是空的。 */
  pick: string;
  /** 最後一段裡反白的部分，按鈕放在它後面。 */
  tail: Range;
}

/** 一次最多算幾段，免得全選時存一大堆。 */
const MAX_SPAN = 50;
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** 反白落在這一段裡的部分。只碰到邊緣、沒有選到東西時回傳 null。 */
function within(range: Range, el: Element): { part: Range; words: string } | null {
  if (!range.intersectsNode(el)) return null;
  const part = document.createRange();
  part.selectNodeContents(el);
  if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset);
  if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
  const copy = part.cloneContents();
  copy.querySelectorAll(".ui, style").forEach((e) => e.remove());
  const words = squash(copy.textContent ?? "");
  return words || hasPicture(part, el) ? { part, words } : null;
}

/** 整張圖都在反白裡才算。選到上一段結尾時，範圍常會伸進下一張圖的開頭。 */
function hasPicture(part: Range, el: Element) {
  const whole = document.createRange();
  return [...el.querySelectorAll("img, svg, .image-note")].some((picture) => {
    whole.selectNode(picture);
    return part.compareBoundaryPoints(Range.START_TO_START, whole) <= 0 && part.compareBoundaryPoints(Range.END_TO_END, whole) >= 0;
  });
}

export function pickedIn(range: Range, units: Unit[]): Picked | null {
  if (range.collapsed) return null;
  const from = range.commonAncestorContainer;
  // 選的是意見或程式碼標題列上的字，不是文件內容。
  if ((from instanceof Element ? from : from.parentElement)?.closest(".ui")) return null;
  let at = -1;
  let last = -1;
  let tail: Range | undefined;
  const words: string[] = [];
  for (let i = 0; i < units.length && (at < 0 || i < at + MAX_SPAN); i++) {
    const hit = within(range, units[i].el!);
    if (!hit) continue;
    if (at < 0) at = i;
    last = i;
    tail = hit.part;
    words.push(hit.words);
  }
  if (!tail) return null;
  const span = last - at + 1;
  const pick = squash(words.join(" "));
  const whole = squash(units.slice(at, at + span).map((u) => u.text).join(" "));
  return { at, span, pick: pick === whole ? "" : pick, tail };
}
