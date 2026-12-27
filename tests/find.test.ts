import { describe, expect, it } from "vitest";
import { collectUnits, diffUnits } from "../src/diff";
import { findRanges, locate } from "../src/find";
import { renderMarkdown } from "../src/render";

/** 回傳跳到的那個字後面接著什麼，用來確認跳對地方。 */
function jump(source: string, query: string, line: number) {
  const root = renderMarkdown(source);
  collectUnits(root);
  const ranges = findRanges(root, query);
  const { index, block } = locate(root, ranges, query, source, line);
  const range = ranges[index];
  return { index, after: range?.endContainer.textContent!.slice(range.endOffset, range.endOffset + 1), block: block?.textContent };
}

describe("從原始檔的行號跳到畫面上的結果", () => {
  it("段落、巢狀清單、表格、程式碼", () => {
    const source = "字1\n\n- 字2\n  - 字3\n- 字4\n\n|a|\n|-|\n|字5|\n|字6|\n\n```\n字7\n字8\n```\n\n> 字9";
    const lines = source.split("\n");
    for (let n = 1; n <= 9; n++) expect(jump(source, "字", lines.findIndex((l) => l.includes(`字${n}`))).after).toBe(String(n));
  });
  it("YAML 設定區後面的行號不會差一行", () => {
    const source = "---\nname: 字0\n---\n字1\n\n字2\n";
    expect([1, 3, 5].map((l) => jump(source, "字", l).after)).toEqual(["0", "1", "2"]);
  });
  it("直接寫 HTML 的部分", () => {
    const source = "- 字1\n- 字2\n\n<details>\n<summary>字3</summary>\n\n字4\n\n</details>";
    expect([0, 1, 4, 6].map((l) => jump(source, "字", l).after)).toEqual(["1", "2", "3", "4"]);
  });
  it("只出現在網址裡時，停在那一段", () => {
    const hit = jump("abc 一\n\n[連結](https://example.com/abc)", "abc", 2);
    expect(hit).toMatchObject({ index: -1, block: "連結" });
  });
});

it("上方多一行時，下面的段落不算改過", () => {
  const body = "- 甲\n\n  乙\n\n```js\nlet a = 1\n```\n\n|a|\n|-|\n|b|\n";
  const before = collectUnits(renderMarkdown(body));
  const after = collectUnits(renderMarkdown(`新的一行\n\n${body}`));
  expect(diffUnits(before, after).status.filter((s) => s !== "same")).toEqual(["added"]);
});
