import { expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
import { printCopy } from "../src/pdf";
import { assignHeadingIds, renderMarkdown } from "../src/render";
import { decorateCode } from "../src/media";

function page(markdown: string) {
  const article = renderMarkdown(markdown);
  assignHeadingIds(article);
  decorateCode(article);
  document.body.replaceChildren(article);
  return article;
}

it("文件內的連結指到複製出來的那一份", () => {
  const article = page("[去](#第二節)\n\n[沒有](#不存在)\n\n[別份](b.md)\n\n[網站](https://example.com/)\n\n## 第一節\n\n## 第二節\n");
  const sheet = printCopy(article);
  const links = [...sheet.querySelectorAll("a")].map((a) => a.getAttribute("href"));
  expect(sheet.querySelector(links[0]!)?.textContent).toBe("第二節");
  expect(links.slice(1)).toEqual([null, null, "https://example.com/"]);
  // 沒被連到的標題不能跟畫面上那份同名。
  const ids = [...sheet.querySelectorAll("[id]")].map((el) => el.id);
  expect(ids).toHaveLength(1);
  expect(article.querySelector(`#${ids[0]}`)).toBeNull();
});

it("拿掉畫面上才用得到的東西，原本的文件不變", () => {
  const article = page("一段\n\n<details><summary>收起</summary>\n\n內容\n\n</details>\n\n```js\na\n```\n\n```\nb\n```\n");
  article.querySelector("p")!.classList.add("changed", "modified");
  article.insertAdjacentHTML("beforeend", '<span class="ui removed">刪除 1 處</span><button class="ui image-note">載入網路圖片（a.com）</button><div class="ui note">意見</div>');
  const before = article.outerHTML;
  const sheet = printCopy(article);
  expect(sheet.querySelector(".changed, .modified, .removed, .copy, .note")).toBeNull();
  expect(sheet.querySelector("details")!.open).toBe(true);
  expect([...sheet.querySelectorAll(".codehead")].map((el) => el.textContent)).toEqual(["js"]);
  expect(sheet.querySelector(".image-note")!.textContent).toBe("未載入網路圖片（a.com）");
  expect(article.outerHTML).toBe(before);
});
