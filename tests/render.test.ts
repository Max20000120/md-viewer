import { describe, expect, it } from "vitest";
import { assignHeadingIds, renderMarkdown } from "../src/render";

const html = (s: string) => renderMarkdown(s).innerHTML;

describe("安全過濾", () => {
  it.each([
    ["腳本", "<script>alert(1)</script>"],
    ["事件", '<img src="x.png" onerror="alert(1)"><p onclick="alert(1)">a</p>'],
    ["javascript 連結", '<a href="javascript:alert(1)">a</a> [b](javascript:alert(1))'],
    ["內嵌頁面", '<iframe src="https://evil.test"></iframe><object data="x"></object><embed src="x">'],
    ["SVG 腳本", '<svg><script>alert(1)</script><image href="https://evil.test/a.png"/></svg>'],
    ["表單", '<form action="https://evil.test"><input name="a"><button>送出</button></form>'],
    ["樣式", '<style>*{display:none}</style><p style="background:url(https://evil.test/a)">a</p>'],
    ["影音", '<video src="https://evil.test/a"></video><picture><source srcset="https://evil.test/b"></picture>'],
    ["轉址", '<meta http-equiv="refresh" content="0;url=https://evil.test"><base href="https://evil.test"><link rel="stylesheet" href="https://evil.test/c">'],
  ])("擋下%s", (_name, source) => {
    const root = renderMarkdown(source);
    expect(root.querySelector("script,iframe,object,embed,svg,form,input,button,style,video,source,meta,base,link")).toBeNull();
    for (const el of root.querySelectorAll("*"))
      for (const a of el.attributes) {
        expect(a.name).not.toMatch(/^(on|style$|srcset$)/);
        if (a.name === "href") expect(a.value).not.toMatch(/^javascript:/i);
      }
  });

  it("圖片一律先不載入", () => {
    const root = renderMarkdown('![a](https://x.test/a.png) <img src="b.png"> ![c](C:/圖/c.png)');
    const imgs = [...root.querySelectorAll("img")];
    expect(imgs.map((i) => i.getAttribute("src"))).toEqual([null, null, null]);
    expect(imgs.map((i) => decodeURI(i.dataset.src!))).toEqual(["https://x.test/a.png", "b.png", "C:/圖/c.png"]);
  });

  it("文件的 id 不會撞到程式介面", () => {
    expect(renderMarkdown('<div id="toc">x</div>').querySelector("#toc")).toBeNull();
  });
});

describe("排版", () => {
  it("中文標點旁的粗體有效", () => {
    expect(html("**重點：**後面的字")).toContain("<strong>重點：</strong>後面");
    expect(html("這是**「引號」**的例子")).toContain("<strong>「引號」</strong>");
  });
  it("中文換行不產生空格，英文保留", () => {
    expect(html("第一行\n第二行")).toContain("第一行第二行");
    expect(html("first\nsecond")).toContain("first\nsecond");
  });
  it("待辦清單", () => {
    const root = renderMarkdown("- [x] 完成\n- [ ] 未完成\n- 一般");
    expect([...root.querySelectorAll(".task")].map((t) => t.classList.contains("done"))).toEqual([true, false]);
    expect(root.querySelectorAll("li")[1].textContent).toBe("未完成");
  });
  it("表格對齊", () => {
    expect(renderMarkdown("|a|b|\n|--|--:|\n|1|2|").querySelectorAll("td")[1].getAttribute("align")).toBe("right");
  });
  it("README.md 不會變成網站連結", () => {
    const root = renderMarkdown("看 README.md 和 https://example.com/a");
    expect([...root.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual(["https://example.com/a"]);
  });
  it("程式碼上色", () => {
    expect(renderMarkdown("```powershell\nGet-Item a\n```").querySelector("[class^=hljs-]")).not.toBeNull();
  });
  it("YAML 設定區變成程式碼", () => {
    const root = renderMarkdown("---\nname: a\n---\n\n# 標題");
    expect(root.querySelector("code.language-yaml")?.textContent).toContain("name: a");
    expect(root.querySelector("h1")?.textContent).toBe("標題");
    expect(renderMarkdown("---\n\n內文\n\n---").querySelectorAll("hr")).toHaveLength(2);
  });
  it("標題 id 重複時加編號", () => {
    const root = renderMarkdown("# 安裝 Guide!\n## 安裝 Guide!");
    expect(assignHeadingIds(root).map((h) => h.id)).toEqual(["doc-安裝-guide", "doc-安裝-guide-1"]);
  });
});
