import { expect, it } from "vitest";
import { collectUnits } from "../src/diff";
import { pickedIn } from "../src/picked";
import { renderMarkdown } from "../src/render";

const page = (markdown: string) => {
  const root = renderMarkdown(markdown);
  return { root, units: collectUnits(root) };
};
function pick(markdown: string, from: [string, number], to: [string, number]) {
  const { root, units } = page(markdown);
  const text = (s: string) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (walker.currentNode.textContent!.includes(s)) return walker.currentNode;
    throw new Error(s);
  };
  const range = document.createRange();
  range.setStart(text(from[0]), from[1]);
  range.setEnd(text(to[0]), to[1]);
  const found = pickedIn(range, units);
  return found && [found.at, found.span, found.pick];
}

it("只選幾個字，跨過粗體也可以", () => {
  expect(pick("甲段\n\n前面**粗體**後面", ["前面", 1], ["後面", 1])).toEqual([1, 1, "面粗體後"]);
});

it("整段都選了就不另外記，尾巴碰到下一段也不算進去", () => {
  expect(pick("甲段\n\n乙段\n\n丙段", ["乙段", 0], ["乙段", 2])).toEqual([1, 1, ""]);
  expect(pick("甲段\n\n乙段\n\n丙段", ["乙段", 0], ["丙段", 0])).toEqual([1, 1, ""]);
});

it("跨好幾段", () => {
  expect(pick("甲段\n\n- 一項\n- 二項\n\n丙段", ["甲段", 1], ["二項", 1])).toEqual([0, 3, "段 一項 二"]);
  expect(pick("甲段\n\n乙段\n\n丙段", ["甲段", 0], ["乙段", 2])).toEqual([0, 2, ""]);
});

it("尾巴伸進下一張圖的開頭，不算選到那張圖", () => {
  const { root, units } = page("甲段\n\n乙段");
  units[1].el!.innerHTML = "<svg><style>x</style><g></g><text>字</text></svg>";
  const range = document.createRange();
  range.setStart(units[0].el!, 0);
  range.setEnd(root.querySelector("svg text")!.firstChild!, 0);
  expect(pickedIn(range, units)).toMatchObject({ at: 0, span: 1, pick: "" });
});

it("只選到圖片也能寫，沒選到東西就沒有", () => {
  const { root, units } = page("甲段\n\n![](a.png)");
  const range = document.createRange();
  range.selectNodeContents(root.querySelector("img")!.parentElement!);
  expect(pickedIn(range, units)).toMatchObject({ at: 1, span: 1, pick: "" });
  range.collapse();
  expect(pickedIn(range, units)).toBeNull();
});
