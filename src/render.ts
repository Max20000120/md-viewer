// Markdown → 已過濾的 DOM。文件內容一律視為不可信任。
import createDOMPurify from "dompurify";
import hljs from "highlight.js/lib/common";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import dos from "highlight.js/lib/languages/dos";
import nginx from "highlight.js/lib/languages/nginx";
import powershell from "highlight.js/lib/languages/powershell";
import MarkdownIt from "markdown-it";
import cjkFriendly from "markdown-it-cjk-friendly";

import { setLine } from "./lines";

hljs.registerLanguage("dockerfile", dockerfile);
hljs.registerLanguage("dos", dos);
hljs.registerLanguage("nginx", nginx);
hljs.registerLanguage("powershell", powershell);

const md = new MarkdownIt({
  html: true,
  linkify: true,
  highlight(code, lang) {
    if (!lang || !hljs.getLanguage(lang)) return "";
    return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
  },
});
// 中文標點旁的 **粗體** 照標準會失效，AI 寫的中文文件常碰到。
md.use(cjkFriendly);
// 只認完整網址，否則 README.md 會被當成 .md 網域的網站。
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false });

const CJK = /[\u2e80-\u9fff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]/;

// 中文段落裡的換行不該變成空格。
md.renderer.rules.softbreak = (tokens, i) => {
  const before = tokens[i - 1]?.content.slice(-1) ?? "";
  const after = tokens[i + 1]?.content.charAt(0) ?? "";
  return CJK.test(before) && CJK.test(after) ? "" : "\n";
};

md.core.ruler.push("viewer-tweaks", (state) => {
  state.tokens.forEach((token, i) => {
    if (token.type === "th_open" || token.type === "td_open") {
      const align = /text-align:\s*(\w+)/.exec(String(token.attrGet("style") ?? ""));
      if (align) token.attrs = [["align", align[1]]];
    }
    if (token.map && token.nesting >= 0 && token.type !== "inline") token.attrSet("data-line", String(token.map[0]));
    const first = token.type === "inline" ? token.children?.[0] : undefined;
    if (first?.type === "text" && state.tokens[i - 2]?.type === "list_item_open") {
      const task = /^\[([ xX])\]\s+/.exec(first.content);
      if (task) {
        first.content = first.content.slice(task[0].length);
        const box = new state.Token("html_inline", "", 0);
        const done = task[1] !== " ";
        box.content = `<span class="task${done ? " done" : ""}" role="img" aria-label="${done ? "已完成" : "未完成"}"></span>`;
        token.children!.unshift(box);
        state.tokens[i - 2].attrJoin("class", "task-item");
      }
    }
  });
});

const purify = createDOMPurify(window);
purify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName !== "IMG") return;
  // 先不給 src，由程式決定哪些圖可以載入。
  const src = node.getAttribute("src");
  node.removeAttribute("src");
  if (src) node.setAttribute("data-src", src);
});

const PURIFY = {
  USE_PROFILES: { html: true },
  FORBID_TAGS: [
    "style", "form", "input", "button", "select", "textarea", "option", "dialog",
    "audio", "video", "source", "track", "picture", "map", "area",
  ],
  FORBID_ATTR: ["style", "srcset", "background", "popover", "popovertarget", "popovertargetaction", "autofocus", "tabindex", "contenteditable"],
  ALLOW_DATA_ATTR: false,
  ADD_ATTR: ["data-line"],
  // 文件自帶的 id 加上前綴，不會撞到程式介面。
  SANITIZE_NAMED_PROPS: true,
  // 預設規則外多放行 Windows 路徑（C:\圖.png）。
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|[a-z]:(?:[\\/]|%5c)|[^a-z]|[a-z+.-]+(?:[^a-z+.:-]|$))/i,
};

/** 開頭的 YAML 設定區改用程式碼區塊顯示，不然會變成一個大標題。 */
function frontMatter(source: string): string {
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  if (!m || !/^[\w-]+\s*:/m.test(m[1])) return source;
  // 行數要跟原始檔一樣，搜尋結果才跳得到正確的地方。
  return `~~~~~~yaml\n${m[1]}\n~~~~~~\n${source.slice(m[0].length)}`;
}

export function renderMarkdown(source: string): HTMLElement {
  const root = document.createElement("div");
  const clean = purify.sanitize(md.render(frontMatter(source)), { ...PURIFY, RETURN_DOM_FRAGMENT: true });
  if (clean) root.append(clean);
  for (const el of root.querySelectorAll("[data-line]")) {
    setLine(el, Number(el.getAttribute("data-line")));
    el.removeAttribute("data-line");
  }
  return root;
}

/** 幫標題加上 id，規則跟 GitHub 相同，文件內的 #連結 才對得上。 */
export function assignHeadingIds(root: ParentNode): HTMLElement[] {
  const used = new Map<string, number>();
  const headings = [...root.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6")];
  for (const h of headings) {
    const slug = (h.textContent ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
      .replace(/ /g, "-");
    const n = used.get(slug) ?? 0;
    used.set(slug, n + 1);
    h.id = `doc-${slug}${n ? `-${n}` : ""}`;
  }
  return headings;
}

export function findAnchor(root: ParentNode, hash: string): Element | null {
  let name = hash.replace(/^#/, "");
  try {
    name = decodeURIComponent(name);
  } catch {
    /* 不是合法編碼就照原樣找 */
  }
  for (const id of [`doc-${name}`, `doc-${name.toLowerCase()}`, `user-content-${name}`]) {
    const hit = root.querySelector(`[id="${CSS.escape(id)}"], [name="${CSS.escape(id)}"]`);
    if (hit) return hit;
  }
  return null;
}
