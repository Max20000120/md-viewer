import { describe, expect, it } from "vitest";
import { contrast, findPalette, paletteVars, palettes } from "../src/palettes";

it("收錄 19 組，名稱不重複，色碼格式正確", () => {
  expect(palettes).toHaveLength(19);
  expect(new Set(palettes.map((p) => p.name)).size).toBe(19);
  for (const { name: _, ...colors } of palettes) for (const c of Object.values(colors)) expect(c).toMatch(/^#[0-9a-f]{6}$/);
});

it("不認得的名稱退回預設", () => expect(findPalette("沒有這組").name).toBe("石墨"));

describe("每組配色的文字都看得清楚（對比 4.5 以上）", () => {
  it.each(palettes.map((p) => [p.name, p] as const))("%s", (_name, p) => {
    const v = paletteVars(p);
    const pairs: [string, string, string][] = [
      ["內文", v.ink, v.page], ["內文/新增", v.ink, v["add-bg"]], ["內文/修改", v.ink, v["mod-bg"]],
      ["內文/停留", v.ink, v.hover], ["次要/頁面", v.soft, v.page], ["次要/側欄", v.soft, v.side], ["次要/停留", v.soft, v.hover],
      ["連結", v.accent, v.page], ["選取項目", v.accent, v.hover], ["按鈕", v.accent, v.side],
      ["刪除", v.del, v["del-bg"]],
      ...(["hl-note", "hl-key", "hl-str", "hl-num", "hl-name"] as const).map((k) => [k, v[k], v.code] as [string, string, string]),
    ];
    const weak = pairs.map(([what, a, b]) => [what, +contrast(a, b).toFixed(2)] as const).filter(([, c]) => c < 4.5);
    expect(weak).toEqual([]);
  });
});
