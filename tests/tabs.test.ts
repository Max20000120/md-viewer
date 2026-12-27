import { beforeEach, expect, it, vi } from "vitest";
import { type Tab, Tabs } from "../src/tabs";

const setup = () => {
  const host = document.createElement("nav");
  const pick = vi.fn<(tab: Tab) => void>();
  const close = vi.fn<(tab: Tab) => void>();
  return { host, pick, close, tabs: new Tabs(host, pick, close) };
};
const names = (host: HTMLElement) => [...host.querySelectorAll(".pick")].map((b) => b.textContent);
const open = (tabs: Tabs, ...paths: string[]) => paths.forEach((p) => tabs.activate(tabs.add(p, "C:\\x")));

beforeEach(() => localStorage.clear());

it("同一份檔案只開一頁，不分大小寫", () => {
  const { tabs, host } = setup();
  expect(host.hidden).toBe(true);
  open(tabs, "C:\\x\\a.md", "C:\\x\\b.md", "c:\\X\\A.md");
  expect(names(host)).toEqual(["a.md", "b.md"]);
  expect(host.querySelector(".active .pick")!.textContent).toBe("a.md");
});

it("檔名一樣時加上資料夾", () => {
  const { tabs, host } = setup();
  open(tabs, "C:\\x\\README.md", "C:\\y\\README.md", "C:\\x\\b.md");
  expect(names(host)).toEqual(["README.md x", "README.md y", "b.md"]);
});

it("關掉目前這頁時換到右邊，沒有就換左邊", () => {
  const { tabs } = setup();
  open(tabs, "C:\\a.md", "C:\\b.md", "C:\\c.md");
  tabs.activate(tabs.list[1]);
  tabs.remove(tabs.list[1]);
  expect(tabs.active).toBe("C:\\c.md");
  tabs.remove(tabs.list[1]);
  expect(tabs.active).toBe("C:\\a.md");
  tabs.remove(tabs.list[0]);
  expect(tabs.active).toBe("");
  expect(tabs.current).toBeUndefined();
  expect(tabs.beside(1)).toBeUndefined();
});

it("關掉別頁時留在目前這頁", () => {
  const { tabs } = setup();
  open(tabs, "C:\\a.md", "C:\\b.md");
  tabs.remove(tabs.list[0]);
  expect(tabs.active).toBe("C:\\b.md");
});

it("左右切換會繞回來", () => {
  const { tabs } = setup();
  open(tabs, "C:\\a.md", "C:\\b.md", "C:\\c.md");
  expect(tabs.beside(1)!.path).toBe("C:\\a.md");
  expect(tabs.beside(-1)!.path).toBe("C:\\b.md");
});

it("點分頁、按叉叉、按中鍵", () => {
  const { tabs, host, pick, close } = setup();
  open(tabs, "C:\\a.md", "C:\\b.md");
  host.querySelector<HTMLElement>(".pick")!.click();
  expect(pick).toHaveBeenCalledWith(tabs.list[0]);
  host.querySelector<HTMLElement>(".close")!.click();
  host.querySelectorAll(".tab")[1].dispatchEvent(new MouseEvent("auxclick", { button: 1 }));
  expect(close.mock.calls.map(([t]) => t.path)).toEqual(["C:\\a.md", "C:\\b.md"]);
});

it("重開後復原順序、目前這頁、資料夾和閱讀位置", () => {
  const { tabs } = setup();
  open(tabs, "C:\\a.md", "C:\\b.md", "C:\\c.md");
  tabs.activate(tabs.list[1]);
  tabs.root = "C:\\x";
  const view = { top: 900, at: 12, offset: -5, open: ["細節"] };
  tabs.list[1].view = view;
  tabs.list[1].last = { text: "內容不該存進去", units: [] };
  tabs.save();
  expect(localStorage.getItem("tabs")).not.toContain("內容不該存進去");

  const { tabs: next, host } = setup();
  expect(names(host)).toEqual(["a.md", "b.md", "c.md"]);
  expect(next.active).toBe("C:\\b.md");
  expect(next.root).toBe("C:\\x");
  expect(next.current!.view).toEqual(view);
});

it("存的內容壞掉也能啟動", () => {
  for (const bad of ["{", "null", "[]", '{"list":5}', '{"list":[null,{"path":1},{"path":"C:\\\\a.md","root":"C:\\\\","view":{"top":"x"}}],"active":7}']) {
    localStorage.setItem("tabs", bad);
    const { tabs } = setup();
    expect(tabs.list.length).toBeLessThanOrEqual(1);
    if (tabs.list.length) expect([tabs.active, tabs.list[0].view]).toEqual(["C:\\a.md", undefined]);
  }
});
