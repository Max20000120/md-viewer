import { describe, expect, it } from "vitest";
import { ChangeMarks } from "../src/changes";
import { collectUnits, diffUnits, similarity } from "../src/diff";
import { findRanges } from "../src/find";
import { renderMarkdown } from "../src/render";

function compare(before: string, after: string) {
  const old = collectUnits(renderMarkdown(before));
  const root = renderMarkdown(after);
  const units = collectUnits(root);
  const diff = diffUnits(old, units);
  const marks = new ChangeMarks();
  marks.apply(root, units, diff);
  const changed = units.flatMap((u, i) => (diff.status[i] === "same" ? [] : [`${diff.status[i]}:${u.text}`]));
  return { root, units, diff, marks, changed, removed: [...diff.removed].map(([i, t]) => [i, ...t]) };
}

describe("修改比對", () => {
  it("沒變就沒有標示", () => {
    const r = compare("# a\n\nb\n\n- c", "# a\n\nb\n\n- c");
    expect([r.changed, r.removed, r.marks.count]).toEqual([[], [], 0]);
  });
  it("分得出新增、修改、刪除", () => {
    const r = compare("第一段的內容在這裡\n\n要刪掉的\n\n結尾", "第一段的內容改在這裡\n\n結尾\n\n全新的一段");
    expect(r.changed).toEqual(["modified:第一段的內容改在這裡", "added:全新的一段"]);
    expect(r.removed).toEqual([[1, "要刪掉的"]]);
  });
  it("清單只標改到的項目，不連累子清單", () => {
    const r = compare("- 甲項目\n  - 子項目一\n- 乙項目", "- 甲項目改了\n  - 子項目一\n- 乙項目");
    expect(r.changed).toEqual(["modified:甲項目改了"]);
    expect(r.root.querySelector(".changed")!.textContent).not.toContain("子項目");
  });
  it("表格只標改到的列", () => {
    const r = compare("|a|b|\n|-|-|\n|蘋果|10|\n|香蕉|20|", "|a|b|\n|-|-|\n|蘋果|10|\n|香蕉|25|");
    expect(r.changed).toHaveLength(1);
    expect(r.root.querySelector("tr.changed")!.textContent).toContain("25");
  });
  it("粗體、連結、勾選、縮排的改變也算", () => {
    expect(compare("重要的事", "**重要的事**").changed).toHaveLength(1);
    expect(compare("[a](b.md)", "[a](c.md)").changed).toHaveLength(1);
    expect(compare("- [ ] 事情", "- [x] 事情").changed).toHaveLength(1);
    expect(compare("```\na\n```", "```\n  a\n```").changed).toHaveLength(1);
  });
  it("刪在最後面、整份清空都不會壞", () => {
    const tail = compare("甲\n\n乙", "甲");
    expect(tail.removed).toEqual([[1, "乙"]]);
    expect(tail.root.lastElementChild!.className).toContain("removed");
    expect(compare("甲\n\n乙", "").removed).toEqual([[0, "甲", "乙"]]);
    expect(compare("", "甲").changed).toEqual(["added:甲"]);
  });
  it("連在一起的修改算同一處", () => {
    const r = compare("頭\n\n尾", "頭\n\n新一\n\n新二\n\n尾\n\n新三");
    expect(r.changed).toHaveLength(3);
    expect(r.marks.count).toBe(2);
  });
  it("段落對應用來保持閱讀位置", () => {
    expect([...compare("a\n\nb\n\nc", "x\n\na\n\nc").diff.oldToNew]).toEqual([1, -1, 2]);
  });
  it("隨機改動後，對應關係保持遞增且帳目正確", () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const word = () => `段落${rnd(12)}`;
    const unit = (text: string) => ({ kind: "P", key: text, text });
    for (let round = 0; round < 300; round++) {
      const a = Array.from({ length: rnd(14) }, word);
      const b = a.flatMap((x) => (rnd(4) === 0 ? [] : rnd(4) === 0 ? [x, word()] : [x]));
      const d = diffUnits(a.map(unit), b.map(unit));
      const mapped = [...d.oldToNew].filter((x) => x >= 0);
      expect(mapped).toEqual([...new Set(mapped)].sort((x, y) => x - y));
      const removed = [...d.removed.values()].flat().length;
      expect(mapped.length + removed).toBe(a.length);
      expect(mapped.length + d.status.filter((s) => s === "added").length).toBe(b.length);
      d.oldToNew.forEach((j, i) => j >= 0 && d.status[j] === "same" && expect(b[j]).toBe(a[i]));
    }
  });
  it("大文件全部改寫也夠快", () => {
    const big = (tag: string) =>
      Array.from({ length: 6000 }, (_, i) => ({ kind: "P", key: `${tag}${i}`, text: tag.repeat(60) }));
    const from = performance.now();
    diffUnits(big("甲"), big("乙"));
    expect(performance.now() - from).toBeLessThan(3000);
  }, 20000);
  it("相似度", () => {
    expect(similarity("今天天氣很好", "今天天氣不好")).toBeGreaterThan(0.4);
    expect(similarity("今天天氣很好", "完全不同內容")).toBeLessThan(0.2);
  });
});

describe("搜尋", () => {
  const find = (source: string, q: string) => findRanges(renderMarkdown(source), q).map(String);
  it("不分大小寫、可跨過粗體", () => {
    expect(find("Hello **wor**ld hello", "hello")).toEqual(["Hello", "hello"]);
    expect(find("這是**重**點", "重點")).toEqual(["重點"]);
  });
  it("不會跨段落誤中", () => {
    expect(find("甲\n\n乙", "甲乙")).toEqual([]);
    expect(find("|甲|乙|\n|-|-|", "甲乙")).toEqual([]);
  });
});
