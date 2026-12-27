// 圖示來自 Lucide（授權見 public/licenses/lucide.txt）。
const files = import.meta.glob<string>("./icons/*.svg", { query: "?raw", import: "default", eager: true });

/** 在元素最前面放上圖示。 */
export function addIcon(el: HTMLElement, name: string) {
  el.insertAdjacentHTML("afterbegin", files[`./icons/${name}.svg`]);
  el.querySelector("svg")!.setAttribute("aria-hidden", "true");
}

/** 把有 data-icon 的按鈕補上圖示；文字說明由 title 和 aria-label 提供。 */
export function placeIcons() {
  for (const el of document.querySelectorAll<HTMLElement>("[data-icon]")) addIcon(el, el.dataset.icon!);
}
