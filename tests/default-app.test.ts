import { beforeEach, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
import { DefaultApp } from "../src/default-app";

let yes = false;
const toast = vi.fn();
function setup(doc = "C:\\a.md") {
  document.body.innerHTML = `<dialog></dialog><button id="go"></button><span></span><button id="set"></button>`;
  const dialog = document.querySelector("dialog")!;
  dialog.showModal = vi.fn();
  dialog.close = () => dialog.dispatchEvent(new Event("close"));
  const [go, set] = [document.querySelector<HTMLElement>("#go")!, document.querySelector<HTMLElement>("#set")!];
  const status = document.querySelector<HTMLElement>("span")!;
  return { dialog, go, set, status, app: new DefaultApp({ dialog, go, set, status }, () => doc, toast) };
}
beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  yes = false;
  invoke.mockImplementation(async (name: string) => (name === "is_default_app" ? yes : undefined));
});

it("只問一次，不管選了什麼", async () => {
  const { app, dialog } = setup();
  await app.ask();
  expect(dialog.showModal).toHaveBeenCalledTimes(1);
  dialog.close();
  await app.ask();
  expect(dialog.showModal).toHaveBeenCalledTimes(1);
});

it("已經是預設程式就不問", async () => {
  yes = true;
  const { app, dialog, status, set } = setup();
  await app.ask();
  expect(dialog.showModal).not.toHaveBeenCalled();
  await app.refresh();
  expect([status.textContent, set.hidden]).toEqual(["已經是預設程式", true]);
});

it("設好之後才說設好了", async () => {
  vi.useFakeTimers();
  const { go } = setup("");
  go.click();
  await vi.advanceTimersByTimeAsync(0);
  expect(invoke).toHaveBeenCalledWith("choose_default_app", { doc: null });
  dispatchEvent(new Event("focus"));
  await vi.advanceTimersByTimeAsync(600);
  expect(toast).not.toHaveBeenCalled();
  yes = true;
  for (let i = 0; i < 2; i++) {
    dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(600);
  }
  expect(toast).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});
