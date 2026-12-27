// 深色配色。每組給五個顏色，其餘的由這五個推算。
type Rgb = [number, number, number];

export interface Palette {
  name: string;
  page: string;
  side: string;
  ink: string;
  accent: string;
  line: string;
}

const row = (name: string, page: string, side: string, ink: string, accent: string, line: string): Palette => ({
  name, page, side, ink, accent, line,
});

// 名稱｜主背景｜次要區塊｜文字｜強調色｜框線
export const palettes: Palette[] = [
  row("薰衣草夜", "#23202f", "#2d293d", "#dfd9e8", "#cdbbe7", "#423d57"),
  row("Rosé Pine", "#1f1d2e", "#26233a", "#e0def4", "#c4a7e7", "#403d52"),
  row("粉紫霧", "#2a202f", "#36293d", "#e8d9e5", "#deb3d3", "#4e3d57"),
  row("絲絨玫瑰水", "#25212e", "#302b3b", "#e8d9e0", "#dfafc6", "#463e56"),
  row("絲絨波爾多", "#2f2024", "#3d292f", "#eadcdf", "#dfafba", "#573d44"),
  row("珊瑚", "#24242b", "#2f2f37", "#eadcde", "#e29aa3", "#444450"),
  row("日落", "#20242f", "#31293d", "#e9dcd7", "#d7988e", "#573d4d"),
  row("暖桃", "#2d2224", "#3a2c2f", "#e7ddd7", "#e6bea8", "#544044"),
  row("黎明", "#20252f", "#292f3d", "#e8ddd4", "#ddb288", "#3e3d57"),
  row("琥珀黃昏", "#2f2520", "#3d3029", "#e9e1da", "#dfc3af", "#57463d"),
  row("星夜", "#20232f", "#292d3d", "#e2ddcd", "#e6d9a9", "#3d4257"),
  row("香檳石板", "#292826", "#353431", "#e8e3d9", "#dfcfaf", "#4d4b47"),
  row("墨綠金", "#202f28", "#293d33", "#ece9df", "#dacc9a", "#3d574a"),
  row("京都抹茶", "#2a2f20", "#363d29", "#eaede1", "#d5dfaf", "#4e573d"),
  row("黑曜松", "#202f2d", "#293d3a", "#dfecea", "#afdfd6", "#3d5753"),
  row("青瓷微風", "#20292f", "#29353d", "#d9e6e8", "#afd8df", "#3d4d57"),
  row("深海", "#20262f", "#29313d", "#d9e1e8", "#a9cce6", "#3d4757"),
  row("石墨", "#25272a", "#2f3237", "#dde2eb", "#a4b9e5", "#44484f"),
  row("銀黑", "#25272a", "#2f3237", "#e1e3dd", "#d9dad7", "#45484f"),
];

export const DEFAULT_PALETTE = "石墨";
export const findPalette = (name: string): Palette =>
  palettes.find((p) => p.name === name) ?? palettes.find((p) => p.name === DEFAULT_PALETTE)!;

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** 取 a 的 share 份、b 的其餘份，混成一個顏色。 */
export function mix(a: string, b: string, share: number): string {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v * share + y[i] * (1 - share)).toString(16).padStart(2, "0")).join("")}`;
}

/** WCAG 對比度，1 到 21。 */
export function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, b] = rgb(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const SIGNAL = { add: "#6cc58a", mod: "#e2ad4a", del: "#f39a8f" };

/** 一組配色對應到的 CSS 變數（不含前面的 --）。 */
export function paletteVars(p: Palette) {
  return {
    page: p.page,
    side: p.side,
    line: p.line,
    ink: p.ink,
    accent: p.accent,
    soft: mix(p.ink, p.page, 0.72),
    hover: mix(p.line, p.side, 0.55),
    code: mix(p.side, p.page, 0.6),
    ...SIGNAL,
    "add-bg": mix(SIGNAL.add, p.page, 0.14),
    "mod-bg": mix(SIGNAL.mod, p.page, 0.14),
    "del-bg": mix(SIGNAL.del, p.page, 0.14),
    "hl-note": mix(p.ink, p.page, 0.68),
    "hl-key": "#e3a6da",
    "hl-str": "#a3d6ab",
    "hl-num": "#ecb685",
    "hl-name": "#9cc6f5",
  };
}

/** 讓 Mermaid 圖表用同一組顏色。 */
export function chartTheme(p: Palette) {
  const v = paletteVars(p);
  return {
    darkMode: true,
    background: p.page,
    primaryColor: p.side,
    primaryTextColor: p.ink,
    primaryBorderColor: p.accent,
    secondaryColor: v.hover,
    tertiaryColor: v.code,
    lineColor: v.soft,
    textColor: p.ink,
    titleColor: p.ink,
    edgeLabelBackground: p.page,
    noteBkgColor: v.hover,
    noteTextColor: p.ink,
    noteBorderColor: p.line,
  };
}
