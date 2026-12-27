// 文件裡的圖片、Mermaid 圖表、程式碼區塊外框。
import { invoke } from "@tauri-apps/api/core";
import { lineOf, setLine } from "./lines";
import { chartTheme, type Palette } from "./palettes";

const images = new Map<string, string>();
const charts = new Map<string, string>();
let chartId = 0;
let chartRun = 0;

export function clearImages() {
  for (const url of images.values()) URL.revokeObjectURL(url);
  images.clear();
}

function toBlobUrl(data: ArrayBuffer): string {
  const head = new TextDecoder().decode(data.slice(0, 64)).trimStart();
  return URL.createObjectURL(new Blob([data], head.startsWith("<") ? { type: "image/svg+xml" } : {}));
}

export function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = `ui ${className}`;
  b.textContent = label;
  b.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick();
  });
  return b;
}

export function decorateImages(root: ParentNode, docPath: string) {
  for (const img of root.querySelectorAll<HTMLImageElement>("img[data-src]")) {
    const src = img.dataset.src!;
    const remote = /^(https?:)?\/\//i.test(src);
    const key = remote ? src : `${docPath}|${src}`;
    const load = async () => {
      let url = images.get(key);
      if (!url) {
        const data = remote
          ? await invoke<ArrayBuffer>("fetch_image", { url: src.startsWith("//") ? `https:${src}` : src })
          : await invoke<ArrayBuffer>("read_image", { doc: docPath, src: localPath(src) });
        url = images.get(key) ?? toBlobUrl(data);
        images.set(key, url);
      }
      img.src = url;
    };
    const broken = (why: string) => {
      const note = document.createElement("span");
      note.className = "ui image-note";
      note.textContent = `${why}：${img.alt || src}`;
      img.replaceWith(note);
    };

    if (/^data:/i.test(src)) img.src = src;
    else if (!remote || images.has(key)) load().catch((e) => broken(String(e)));
    else {
      const host = /^(?:https?:)?\/\/([^/]+)/i.exec(src)?.[1] ?? src;
      const ask = button(`載入網路圖片${img.alt ? `「${img.alt}」` : ""}（${host}）`, "image-note", () => {
        ask.disabled = true;
        load().then(() => ask.replaceWith(img), (e) => {
          ask.disabled = false;
          ask.textContent = `${e}，點一下重試`;
        });
      });
      img.replaceWith(ask);
    }
  }
}

function localPath(src: string): string {
  const bare = src.replace(/[?#].*$/, "");
  try {
    return decodeURIComponent(bare);
  } catch {
    return bare;
  }
}

export function decorateCode(root: ParentNode) {
  for (const pre of root.querySelectorAll("pre")) {
    const code = pre.querySelector("code");
    const lang = /language-(\S+)/.exec(code?.className ?? "")?.[1] ?? "";
    const text = pre.textContent ?? "";
    const box = document.createElement("div");
    box.className = "codeblock";
    pre.replaceWith(box);
    if (lang === "mermaid") {
      box.className = "mermaid";
      box.dataset.source = text;
      // 畫好後原始碼會被圖取代，行號改記在外框上。
      if (code) setLine(box, lineOf(code));
      box.append(pre);
      continue;
    }
    const head = document.createElement("div");
    head.className = "ui codehead";
    head.append(lang);
    const copy = button("複製", "copy", () => {
      navigator.clipboard.writeText(text.replace(/\n$/, "")).then(
        () => (copy.textContent = "已複製"),
        () => (copy.textContent = "複製失敗"),
      );
      setTimeout(() => (copy.textContent = "複製"), 1500);
    });
    head.append(copy);
    box.append(head, pre);
  }
  for (const table of root.querySelectorAll("table")) {
    const box = document.createElement("div");
    box.className = "table";
    table.replaceWith(box);
    box.append(table);
  }
}

/** 畫過的圖直接沿用，檔案更新時才不會閃爍或跳動。中途被新的一輪取代時回傳 false。 */
export async function drawCharts(root: ParentNode, palette: Palette | null): Promise<boolean> {
  const run = ++chartRun;
  const boxes = [...root.querySelectorAll<HTMLElement>(".mermaid[data-source]")];
  const keyOf = (box: HTMLElement) => `${palette?.name}|${box.dataset.source}`;
  const todo = boxes.filter((box) => {
    const svg = charts.get(keyOf(box));
    if (svg) box.innerHTML = svg;
    return !svg;
  });
  if (!todo.length) return true;

  const { default: mermaid } = await import("mermaid");
  if (run !== chartRun) return false;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    suppressErrorRendering: true,
    theme: palette ? "base" : "default",
    themeVariables: palette ? chartTheme(palette) : {},
    fontFamily: '"Segoe UI", "Microsoft JhengHei UI", sans-serif',
  });
  for (const box of todo) {
    if (!box.isConnected) continue;
    try {
      const { svg } = await mermaid.render(`chart-${++chartId}`, box.dataset.source!);
      // 畫到一半換了配色，就讓新的那一輪接手。
      if (run !== chartRun) return false;
      if (charts.size > 200) charts.clear();
      charts.set(keyOf(box), svg);
      box.innerHTML = svg;
    } catch {
      if (run !== chartRun) return false;
      if (box.querySelector(".chart-error")) continue;
      const note = document.createElement("div");
      note.className = "ui chart-error";
      note.textContent = "這張圖表的語法有誤，先顯示原始內容";
      box.prepend(note);
    }
  }
  return true;
}
