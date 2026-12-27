// 配色。每組給五個顏色，其餘的由這五個推算；程式碼的顏色可以另外指定。
type Rgb = [number, number, number];

export interface Palette {
  name: string;
  page: string;
  side: string;
  ink: string;
  accent: string;
  line: string;
  syntax?: Syntax;
}

/** 程式碼的顏色：註解、關鍵字、字串、數字、名稱、型別、參數。 */
interface Syntax {
  note: string;
  key: string;
  str: string;
  num: string;
  name: string;
  type: string;
  param: string;
}

const row = (name: string, page: string, side: string, ink: string, accent: string, line: string, syntax?: Syntax): Palette => ({
  name, page, side, ink, accent, line, syntax,
});

/** 依序是註解、關鍵字、字串、數字、名稱、型別、參數。 */
const code = (colors: string): Syntax => {
  const [note, key, str, num, name, type, param] = colors.split(" ");
  return { note, key, str, num, name, type, param };
};

// 名稱｜主背景｜次要區塊｜文字｜強調色｜框線｜程式碼
// 有名字的主題用官方色碼（來源和授權見 public/licenses/themes.txt），太淡的由 paletteVars 調整。
export const lightPalettes: Palette[] = [
  row("亮白", "#ffffff", "#f7f5f9", "#14181f", "#8100c2", "#e0dce5", code("#5f6570 #8100c2 #007900 #b34a00 #0051c2 #b34a00 #b34a00")),
  row("Catppuccin Latte", "#eff1f5", "#e6e9ef", "#4c4f69", "#8839ef", "#acb0be", code("#7c7f93 #8839ef #40a02b #fe640b #1e66f5 #8839ef #e64553")),
  row("GitHub Light", "#ffffff", "#f6f8fa", "#24292e", "#0366d6", "#e1e4e8", code("#6a737d #d73a49 #032f62 #005cc5 #6f42c1 #005cc5 #e36209")),
  row("GitHub Light High Contrast", "#ffffff", "#eff2f5", "#010409", "#023b95", "#d1d2d3", code("#59636e #a0111f #032563 #023b95 #512598 #023b95 #702c00")),
  row("Min Light", "#ffffff", "#f6f6f6", "#24292e", "#1976d2", "#e9e9e9", code("#c2c3c5 #d32f2f #22863a #1976d2 #6f42c1 #1976d2 #24292e")),
  row("One Light", "#fafafa", "#eaeaeb", "#383a42", "#4078f2", "#dbdbdc", code("#a0a1a7 #a626a4 #50a14f #986801 #4078f2 #0184bc #383a42")),
  row("Pierre Light", "#ffffff", "#f5f5f5", "#0a0a0a", "#009fff", "#e5e5e5", code("#737373 #d32a61 #199f43 #1ca1c7 #693acf #a631be #636363")),
  row("Rosé Pine Dawn", "#faf4ed", "#faf4ed", "#575279", "#907aa9", "#ddd7d8", code("#9893a5 #286983 #ea9d34 #d7827e #d7827e #56949f #907aa9")),
  row("Slack Ochin", "#ffffff", "#f5f6f7", "#002339", "#0991b6", "#dbdbdb", code("#357b42 #7b30d0 #a44185 #174781 #7eb233 #dc3eb7 #b1108e")),
  row("Solarized Light", "#fdf6e3", "#f7f1df", "#657b83", "#268bd2", "#ddd6c1", code("#93a1a1 #859900 #2aa198 #d33682 #268bd2 #859900 #657b83")),
  row("Vitesse Light", "#ffffff", "#ffffff", "#393a34", "#1c6b48", "#dbdcda", code("#a0ada0 #1e754f #b56959 #2f798a #59873a #2e8f82 #b07d48")),
  row("VS Code Light", "#ffffff", "#f3f3f3", "#000000", "#006ab1", "#d1d1d1", code("#008000 #0000ff #a31515 #098658 #795e26 #267f99 #001080")),
];

/** 深色。中文名稱的在前，照色系排；英文名稱的在後，照字母排。 */
export const palettes: Palette[] = [
  row("墨黑", "#191919", "#1f1f1f", "#eaecf0", "#cc7bf4", "#383838", code("#969696 #cc7bf4 #9be963 #fbad60 #70b8ff #fbad60 #fbad60")),
  row("石墨", "#25272a", "#2f3237", "#dde2eb", "#a4b9e5", "#44484f"),
  row("銀黑", "#25272a", "#2f3237", "#e1e3dd", "#d9dad7", "#45484f"),
  row("薰衣草夜", "#23202f", "#2d293d", "#dfd9e8", "#cdbbe7", "#423d57"),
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
  row("Ayu Dark", "#10141c", "#0d1017", "#bfbdb6", "#e6b450", "#303238", code("#5a6673 #ff8f40 #aad94c #d2a6ff #ffb454 #39bae6 #d2a6ff")),
  row("Catppuccin Mocha", "#1e1e2e", "#181825", "#cdd6f4", "#cba6f7", "#585b70", code("#9399b2 #cba6f7 #a6e3a1 #fab387 #89b4fa #cba6f7 #eba0ac")),
  row("Dracula", "#282a36", "#21222c", "#f8f8f2", "#bd93f9", "#4d4f58", code("#6272a4 #ff79c6 #f1fa8c #bd93f9 #50fa7b #8be9fd #ffb86c")),
  row("Dracula Soft", "#282a36", "#262626", "#f6f6f4", "#bf9eee", "#4d4f58", code("#7b7f8b #f286c4 #e7ee98 #bf9eee #62e884 #97e1f1 #ffb86c")),
  row("GitHub Dark", "#24292e", "#1f2428", "#e1e4e8", "#79b8ff", "#444d56", code("#6a737d #f97583 #9ecbff #79b8ff #b392f0 #79b8ff #ffab70")),
  row("GitHub Dark Dimmed", "#212830", "#151b23", "#d1d7e0", "#539bf5", "#353c44", code("#9198a1 #f47067 #96d0ff #6cb6ff #dcbdfb #6cb6ff #f69d50")),
  row("GitHub Dark High Contrast", "#010409", "#010409", "#ffffff", "#74b9ff", "#2f3135", code("#9198a1 #ff9492 #addcff #91cbff #dbb7ff #91cbff #ffb757")),
  row("Min Dark", "#1f1f1f", "#1a1a1a", "#cccccc", "#b392f0", "#3a3445", code("#6b737c #f97583 #ffab70 #f8f8f8 #b392f0 #79b8ff #b392f0")),
  row("Monokai", "#272822", "#1e1f1c", "#f8f8f2", "#a6e22e", "#4d4d47", code("#88846f #f92672 #e6db74 #ae81ff #a6e22e #66d9ef #fd971f")),
  row("Night Owl", "#011627", "#011627", "#d6deeb", "#82aaff", "#272b3b", code("#637777 #c792ea #ecc48d #f78c6c #82aaff #c5e478 #d7dbe0")),
  row("Nord", "#2e3440", "#2e3440", "#d8dee9", "#88c0d0", "#4d535e", code("#616e88 #81a1c1 #a3be8c #b48ead #88c0d0 #8fbcbb #d8dee9")),
  row("One Dark Pro", "#282c34", "#21252b", "#abb2bf", "#61afef", "#40444d", code("#7f848e #c678dd #98c379 #d19a66 #61afef #e5c07b #e06c75")),
  row("Pierre Dark", "#0a0a0a", "#171717", "#fafafa", "#009fff", "#353535", code("#737373 #ff678d #5ecc71 #68cdf2 #9d6afb #d568ea #a3a3a3")),
  row("Rosé Pine", "#1f1d2e", "#26233a", "#e0def4", "#c4a7e7", "#403d52", code("#6e6a86 #31748f #f6c177 #ebbcba #ebbcba #9ccfd8 #c4a7e7")),
  row("Slack Dark", "#222222", "#2a2a2a", "#e6e6e6", "#0077b5", "#454545", code("#6a9955 #569cd6 #ce9178 #b5cea8 #dcdcaa #4ec9b0 #9cdcfe")),
  row("Solarized Dark", "#002b36", "#00212b", "#839496", "#268bd2", "#183e47", code("#586e75 #859900 #2aa198 #d33682 #268bd2 #859900 #839496")),
  row("Tokyo Night", "#1a1b26", "#16161e", "#a9b1d6", "#7aa2f7", "#343646", code("#51597d #bb9af7 #9ece6a #ff9e64 #7aa2f7 #0db9d7 #e0af68")),
  row("Vitesse Dark", "#121212", "#121212", "#cecabe", "#4d9375", "#343331", code("#687668 #4d9375 #c98a7d #4c9a91 #80a665 #5da994 #bd976a")),
  row("VS Code Dark", "#1e1e1e", "#252526", "#d4d4d4", "#3794ff", "#3f3f3f", code("#6a9955 #569cd6 #ce9178 #b5cea8 #dcdcaa #4ec9b0 #9cdcfe")),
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
const LIGHT_SIGNAL = { add: "#208635", mod: "#b97700", del: "#b7214c" };
const SYNTAX: Syntax = { note: "", key: "#e3a6da", str: "#a3d6ab", num: "#ecb685", name: "#9cc6f5", type: "#9cc6f5", param: "" };

/** 對比不到 4.5 時，往黑或白調到每個底色上都看得清楚。 */
function readable(color: string, ...backs: string[]): string {
  const end = contrast("#000000", backs[0]) > contrast("#ffffff", backs[0]) ? "#000000" : "#ffffff";
  for (let share = 1; share > 0; share -= 0.04) {
    const c = mix(color, end, share);
    if (backs.every((b) => contrast(c, b) >= 4.5)) return c;
  }
  return end;
}

/** 一組配色對應到的 CSS 變數（不含前面的 --）；空字串表示不設。 */
export function paletteVars(p: Palette) {
  const signal = lightPalettes.includes(p) ? LIGHT_SIGNAL : SIGNAL;
  const syntax = p.syntax ?? SYNTAX;
  const { page, side, line } = p;
  const hover = mix(line, side, 0.55);
  const code = mix(side, page, 0.6);
  const [add, mod, del] = [signal.add, signal.mod, signal.del].map((c) => mix(c, page, 0.14));
  const ink = readable(p.ink, page, side, hover, add, mod);
  const word = (color: string) => color && readable(color, code);
  return {
    page,
    side,
    line,
    ink,
    accent: readable(p.accent, page, side, hover),
    soft: readable(mix(ink, page, 0.72), page, side, hover),
    hover,
    code,
    ...signal,
    del: readable(signal.del, del),
    "add-bg": add,
    "mod-bg": mod,
    "del-bg": del,
    "hl-note": word(syntax.note || mix(ink, page, 0.68)),
    "hl-key": word(syntax.key),
    "hl-str": word(syntax.str),
    "hl-num": word(syntax.num),
    "hl-name": word(syntax.name),
    "hl-type": word(syntax.type),
    "hl-param": word(syntax.param),
  };
}

/** 讓 Mermaid 圖表用同一組顏色。 */
export function chartTheme(p: Palette) {
  const v = paletteVars(p);
  return {
    darkMode: !lightPalettes.includes(p),
    background: v.page,
    primaryColor: v.side,
    primaryTextColor: v.ink,
    primaryBorderColor: v.accent,
    secondaryColor: v.hover,
    tertiaryColor: v.code,
    lineColor: v.soft,
    textColor: v.ink,
    titleColor: v.ink,
    edgeLabelBackground: v.page,
    noteBkgColor: v.hover,
    noteTextColor: v.ink,
    noteBorderColor: v.line,
  };
}
