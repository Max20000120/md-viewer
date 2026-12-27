import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.1.0" }));

import { Updater } from "../src/update";

const HOUR = 60 * 60 * 1000;
const settle = () => new Promise((r) => setTimeout(r));

function setup(enabled = true) {
  const make = <T extends HTMLElement>(tag: string) => document.createElement(tag) as T;
  const els = {
    box: make("div"), text: make("span"), version: make("span"), status: make("span"),
    install: make<HTMLButtonElement>("button"), skip: make<HTMLButtonElement>("button"), check: make<HTMLButtonElement>("button"),
  };
  els.box.hidden = true;
  const fail = vi.fn();
  return { els, fail, updater: new Updater(els, () => enabled, fail) };
}

beforeEach(() => {
  localStorage.clear();
  invoke.mockReset();
  vi.restoreAllMocks();
});

describe("自動檢查", () => {
  it("有新版時提醒，還沒處理前每次開啟都會再提醒", async () => {
    invoke.mockResolvedValue("0.2.0");
    for (let i = 0; i < 2; i++) {
      const { els, updater } = setup();
      await updater.checkQuietly();
      expect(els.box.hidden).toBe(false);
      expect(els.text.textContent).toBe("有新版 0.2.0");
    }
  });

  it("沒有新版時，一天內不再檢查", async () => {
    invoke.mockResolvedValue(null);
    const { els, updater } = setup();
    const now = Date.now();
    await updater.checkQuietly();
    await updater.checkQuietly();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(els.box.hidden).toBe(true);
    vi.spyOn(Date, "now").mockReturnValue(now + 25 * HOUR);
    await updater.checkQuietly();
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it("關掉後不連網", async () => {
    await setup(false).updater.checkQuietly();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("連不上時不出聲，之後會再試", async () => {
    invoke.mockRejectedValue("沒有網路");
    const { els, fail, updater } = setup();
    await updater.checkQuietly();
    await updater.checkQuietly();
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(els.box.hidden).toBe(true);
    expect(fail).not.toHaveBeenCalled();
  });

  it("略過的版本不再提醒，更新的版本才會", async () => {
    invoke.mockResolvedValue("0.2.0");
    const first = setup();
    await first.updater.checkQuietly();
    first.els.skip.click();
    expect(first.els.box.hidden).toBe(true);

    const later = Date.now() + 25 * HOUR;
    vi.spyOn(Date, "now").mockReturnValue(later);
    const second = setup();
    await second.updater.checkQuietly();
    expect(second.els.box.hidden).toBe(true);

    vi.spyOn(Date, "now").mockReturnValue(later + 25 * HOUR);
    invoke.mockResolvedValue("0.3.0");
    await second.updater.checkQuietly();
    expect(second.els.text.textContent).toBe("有新版 0.3.0");
  });
});

describe("手動檢查", () => {
  it("就算關掉自動檢查、略過過這一版，也會說結果", async () => {
    localStorage.setItem("update", JSON.stringify({ checkedAt: Date.now(), skipped: "0.2.0" }));
    invoke.mockResolvedValue("0.2.0");
    const { els } = setup(false);
    els.check.click();
    await settle();
    expect(els.box.hidden).toBe(false);
    expect(els.status.textContent).toBe("有新版 0.2.0");
  });

  it("連不上時說明", async () => {
    invoke.mockRejectedValue("沒有網路");
    const { els } = setup();
    els.check.click();
    await settle();
    expect(els.status.textContent).toBe("無法檢查，請稍後再試");
    expect(els.check.disabled).toBe(false);
  });
});

it("安裝失敗時說明原因，可以再按一次", async () => {
  invoke.mockResolvedValueOnce("0.2.0").mockRejectedValueOnce("下載中斷");
  const { els, fail, updater } = setup();
  await updater.checkQuietly();
  els.install.click();
  expect(els.install.hidden).toBe(true);
  await settle();
  expect(fail).toHaveBeenCalledWith("更新失敗：下載中斷");
  expect(els.install.hidden).toBe(false);
  expect(els.text.textContent).toBe("有新版 0.2.0");
});
