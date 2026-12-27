// 匯出 PDF 用的版面：複製一份文件專門拿去列印，正在看的畫面不受影響。
import { invoke } from "@tauri-apps/api/core";
import { drawCharts } from "./media";
import { findAnchor } from "./render";

const IMAGE_WAIT = 10_000;

/** 做出要列印的內容：拿掉只在畫面上有用的東西，連結改成 PDF 裡點得動的。 */
export function printCopy(article: HTMLElement): HTMLElement {
  const sheet = article.cloneNode(true) as HTMLElement;
  sheet.id = "sheet";
  sheet.hidden = false;
  sheet.querySelectorAll(".removed, .copy, .note").forEach((el) => el.remove());
  sheet.querySelectorAll(".note-target").forEach((el) => el.classList.remove("note-target"));
  sheet.querySelectorAll(".changed").forEach((el) => el.classList.remove("changed", "added", "modified", "flash"));
  // 沒標語言的程式碼，拿掉複製按鈕後標題列就空了。
  sheet.querySelectorAll(".codehead").forEach((el) => el.textContent || el.remove());
  // 還沒按下載入的網路圖片，在紙上留一句說明。
  sheet.querySelectorAll("button.image-note").forEach((el) => (el.textContent = `未${el.textContent}`));
  // 紙上點不開，收起來的內容要全部展開。
  sheet.querySelectorAll("details").forEach((el) => (el.open = true));

  let count = 0;
  const targets = new Map<Element, string>();
  for (const a of sheet.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href")!;
    if (/^(https?:|mailto:)/i.test(href)) continue;
    const target = href.startsWith("#") ? findAnchor(sheet, href) : null;
    // 連到其他檔案的，在 PDF 裡會變成打不開的網址。
    if (!target) {
      a.removeAttribute("href");
      continue;
    }
    if (!targets.has(target)) targets.set(target, `sheet-${++count}`);
    a.setAttribute("href", `#${targets.get(target)}`);
  }
  // 跟畫面上那份同名的 id 全部拿掉，連結才不會指到別份去。
  sheet.querySelectorAll("[id]").forEach((el) => el.closest("svg") || el.removeAttribute("id"));
  for (const [el, id] of targets) el.id = id;
  return sheet;
}

/** 圖表內部靠 id 找箭頭和樣式，兩份同時存在時要改名。 */
function renameCharts(sheet: HTMLElement) {
  for (const box of sheet.querySelectorAll(".mermaid")) {
    const id = box.querySelector("svg")?.id;
    if (id) box.innerHTML = box.innerHTML.replaceAll(id, `sheet-${id}`);
  }
}

const loaded = (img: HTMLImageElement) =>
  Promise.race([img.decode().catch(() => {}), new Promise((r) => setTimeout(r, IMAGE_WAIT))]);

/** 選好位置後匯出。取消時回傳 null，成功時回傳檔名和沒放進去的網路圖片數量。 */
export async function exportPdf(article: HTMLElement, docPath: string, busy: () => void): Promise<{ name: string; missing: number } | null> {
  const name = await invoke<string | null>("choose_pdf", { doc: docPath });
  if (!name) return null;
  busy();
  const sheet = printCopy(article);
  const title = document.title;
  document.body.append(sheet);
  document.body.classList.add("exporting");
  document.title = name.replace(/\.pdf$/i, "");
  try {
    // 紙是白的，圖表一律用淺色重畫。中途被畫面那邊打斷就再來一次。
    while (!(await drawCharts(sheet, null)));
    renameCharts(sheet);
    await Promise.all([...sheet.querySelectorAll("img")].map(loaded));
    await invoke("write_pdf");
    return { name, missing: sheet.querySelectorAll("button.image-note").length };
  } finally {
    document.title = title;
    document.body.classList.remove("exporting");
    sheet.remove();
  }
}
