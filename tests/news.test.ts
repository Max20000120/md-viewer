import { beforeEach, expect, it, vi } from "vitest";
import pkg from "../package.json";
import changelog from "../CHANGELOG.md?raw";
import { newsSince, parseChangelog, showNews } from "../src/news";

const all = parseChangelog("# 標題\n\n說明 `## 版本號`\n\n## 0.1.10\n\n- 丙\n\n## 0.1.9\r\n\r\n- 乙一\r\n- 乙二\r\n\n## 0.1.8\n\n- 甲\n");
const versions = (seen: string, current: string) => newsSince(all, seen, current).map((r) => r.version);

function dialog() {
  document.body.innerHTML = `<dialog><h2></h2><div class="news-list"></div></dialog>`;
  const el = document.querySelector("dialog")!;
  el.showModal = vi.fn();
  return el;
}
beforeEach(() => localStorage.clear());

it("讀出每一版的內容", () => {
  expect(all.map((r) => r.version)).toEqual(["0.1.10", "0.1.9", "0.1.8"]);
  expect(all[1].items).toEqual(["乙一", "乙二"]);
});

it("列出上次看過之後的每一版", () => {
  expect(versions("0.1.8", "0.1.10")).toEqual(["0.1.10", "0.1.9"]);
  expect(versions("0.1.8", "0.1.9")).toEqual(["0.1.9"]);
  expect(versions("", "0.1.9")).toEqual(["0.1.9"]);
  expect(versions("0.1.10", "0.1.9")).toEqual([]);
});

it("目前的版本有寫更新紀錄", () => {
  expect(parseChangelog(changelog).find((r) => r.version === pkg.version)?.items.length).toBeGreaterThan(0);
});

it("第一次安裝不跳出，之後也不會補跳", () => {
  const el = dialog();
  showNews(el, pkg.version);
  localStorage.setItem("update", "{}");
  showNews(el, pkg.version);
  expect(el.showModal).not.toHaveBeenCalled();
});

it("從舊版更新後跳出，看過就不再跳", () => {
  localStorage.setItem("update", "{}");
  const el = dialog();
  showNews(el, pkg.version);
  expect(el.showModal).toHaveBeenCalledTimes(1);
  expect(el.querySelector("h2")!.textContent).toBe(`已更新到 ${pkg.version}`);
  expect(el.querySelectorAll("li").length).toBeGreaterThan(0);
  el.dispatchEvent(new Event("close"));
  showNews(el, pkg.version);
  expect(el.showModal).toHaveBeenCalledTimes(1);
});
