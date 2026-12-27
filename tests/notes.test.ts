import { beforeEach, expect, it } from "vitest";
import { collectUnits } from "../src/diff";
import { anchorAt, compose, follow, loadNotes, type Note, place, prints, quote, saveNotes } from "../src/notes";
import { renderMarkdown } from "../src/render";

const page = (markdown: string) => {
  const units = collectUnits(renderMarkdown(markdown));
  return { units, keys: prints(units) };
};
/** 在 `before` 的第 i 段寫意見，看文件變成 `after` 後落在哪裡。 */
function move(before: string, i: number, after: string) {
  const a = page(before);
  const b = page(after);
  const { at, state } = place(anchorAt(a.units, a.keys, i), b.units, b.keys);
  return [state, b.units[at].text];
}
const paras = (...list: string[]) => list.join("\n\n");

it("前面多了內容，意見跟著原本那段走", () => {
  expect(move(paras("甲段", "乙段", "丙段"), 1, paras("新的一", "新的二", "甲段", "乙段", "丙段"))).toEqual(["same", "乙段"]);
  expect(move(paras("甲段", "乙段", "丙段"), 1, paras("乙段", "丙段", "甲段"))).toEqual(["same", "乙段"]);
});

it("內容一樣的段落有好幾個時，靠前後文分辨", () => {
  const { units, keys } = page(paras("一", "同樣", "二", "同樣", "三"));
  const after = page(paras("加", "加加", "一", "同樣", "二", "同樣", "三"));
  expect(place(anchorAt(units, keys, 1), after.units, after.keys)).toEqual({ at: 3, state: "same" });
  expect(place(anchorAt(units, keys, 3), after.units, after.keys)).toEqual({ at: 5, state: "same" });
});

it("那段改了就說改過，整段重寫也認得", () => {
  expect(move(paras("開頭", "三月在咖啡廳聚會", "結尾"), 1, paras("開頭", "三月在線上聚會", "結尾"))).toEqual(["changed", "三月在線上聚會"]);
  expect(move(paras("開頭", "三月在咖啡廳聚會", "結尾"), 1, paras("開頭", "完全不同", "結尾"))).toEqual(["changed", "完全不同"]);
  expect(move(paras("唯一一段"), 0, paras("換掉了"))).toEqual(["changed", "換掉了"]);
  // 前後也一起改了，靠相似度找。
  expect(move(paras("開頭", "三月在咖啡廳聚會", "結尾"), 1, paras("新開頭", "多一段", "三月在線上聚會", "新結尾"))).toEqual(["changed", "三月在線上聚會"]);
});

it("刪掉的段落不會誤認成長得像的下一項", () => {
  expect(move("- 第 1 步做好\n- 第 2 步做好\n- 第 3 步做好", 1, "- 第 1 步做好\n- 第 3 步做好")).toEqual(["gone", "第 1 步做好"]);
  expect(move(paras("甲段", "乙段"), 0, "乙段")).toEqual(["gone", "乙段"]);
  expect(move(paras("甲段", "乙段"), 1, "甲段")).toEqual(["gone", "甲段"]);
  expect(move(paras("甲段", "乙段", "丙段"), 1, "沒有關係的內容")[0]).toBe("gone");
});

it("表格的列、程式碼和清單項目都能寫", () => {
  const table = (place: string) => `| 月 | 地點 |\n|---|---|\n| 一月 | 線上 |\n| 三月 | ${place} |\n| 四月 | 線上 |`;
  expect(move(table("咖啡廳"), 2, table("圖書館"))[0]).toBe("changed");
  expect(move("```js\na()\n```\n\n結尾", 0, "```js\n  a()\n```\n\n結尾")[0]).toBe("changed");
});

it("改過的段落再次改動，仍然跟得上", () => {
  const a = page(paras("開頭", "原本的內容", "結尾"));
  const note: Note = { ...anchorAt(a.units, a.keys, 1), note: "改" };
  for (const text of ["第二版", "天差地別"]) {
    const b = page(paras("前言", "開頭", text, "結尾"));
    const spot = place(note, b.units, b.keys);
    expect([spot.state, b.units[spot.at].text]).toEqual(["changed", text]);
    follow(note, spot, b.keys);
  }
  expect(note.text).toBe("原本的內容");
});

it("複製的格式", () => {
  expect(compose("計畫.md", [
    { line: 41, text: "這是原本的第二段。", note: "太籠統\n請加例子" },
    { text: "", note: "換一張" },
  ])).toBe("計畫.md 有 2 個地方要改：\n\n1. 第 42 行「這是原本的第二段。」\n   → 太籠統\n     請加例子\n\n2. （圖片）\n   → 換一張\n");
  expect(quote("字".repeat(100))).toBe(`「${"字".repeat(80)}…」`);
});

beforeEach(() => localStorage.clear());
it("存取，路徑大小寫視為同一份；清空後不留東西", () => {
  const a = page("一段");
  const note: Note = { ...anchorAt(a.units, a.keys, 0), note: "意見" };
  saveNotes("C:\\A.md", [note]);
  expect(loadNotes("c:\\a.MD")).toEqual([note]);
  saveNotes("C:\\A.md", []);
  expect(localStorage.length).toBe(0);
  localStorage.setItem("notes:c:\\a.md", "壞掉");
  expect(loadNotes("C:\\A.md")).toEqual([]);
});
