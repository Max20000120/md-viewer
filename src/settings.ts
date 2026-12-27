import { DEFAULT_PALETTE, findPalette, lightPalettes, type Palette, paletteVars } from "./palettes";

export interface Settings {
  /** 選過主題之前是 system，跟著 Windows 的深淺色。 */
  theme: "system" | "light" | "dark";
  /** 深色時用哪一組配色。 */
  palette: string;
  /** 淺色時用哪一組配色。 */
  light: string;
  size: number;
  width: number;
  tree: boolean;
  toc: boolean;
  /** 自動檢查更新。 */
  updates: boolean;
  /** 關掉程式後，記住每份文件看過的版本。 */
  remember: boolean;
}

const KEY = "settings";
const defaults: Settings = { theme: "system", palette: DEFAULT_PALETTE, light: lightPalettes[0].name, size: 17, width: 46, tree: true, toc: true, updates: true, remember: true };
const systemDark = matchMedia("(prefers-color-scheme: dark)");

export const settings: Settings = { ...defaults, ...load() };

function load(): Partial<Settings> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

const clamp = (n: number, lo: number, hi: number, or: number) =>
  Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : or;

export const isDark = () => (settings.theme === "system" ? systemDark.matches : settings.theme === "dark");

/** 目前的配色。 */
export const activePalette = (): Palette =>
  isDark() ? findPalette(settings.palette) : (lightPalettes.find((p) => p.name === settings.light) ?? lightPalettes[0]);

export function applySettings(change: Partial<Settings> = {}) {
  Object.assign(settings, change);
  settings.size = clamp(settings.size, 12, 28, defaults.size);
  settings.width = clamp(settings.width, 30, 90, defaults.width);
  const root = document.documentElement;
  root.dataset.theme = isDark() ? "dark" : "light";
  for (const [name, color] of Object.entries(paletteVars(activePalette()))) {
    if (color) root.style.setProperty(`--${name}`, color);
    else root.style.removeProperty(`--${name}`);
  }
  root.style.setProperty("--size", `${settings.size}px`);
  root.style.setProperty("--measure", `${settings.width}em`);
  document.body.classList.toggle("no-tree", !settings.tree);
  document.body.classList.toggle("no-toc", !settings.toc);
  localStorage.setItem(KEY, JSON.stringify(settings));
}

export const resetSize = () => applySettings({ size: defaults.size });
export const onSystemTheme = (fn: () => void) => systemDark.addEventListener("change", fn);
