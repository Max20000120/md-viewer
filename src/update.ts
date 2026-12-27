import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

const KEY = "update";
const HOUR = 60 * 60 * 1000;
const FIRST_CHECK = 3000;

interface Memory {
  /** 上次確認「沒有要提醒的新版」的時間。 */
  checkedAt: number;
  /** 使用者按過「這版略過」的版本。 */
  skipped: string;
}

function load(): Memory {
  try {
    return { checkedAt: 0, skipped: "", ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return { checkedAt: 0, skipped: "" };
  }
}
const save = (change: Partial<Memory>) => localStorage.setItem(KEY, JSON.stringify({ ...load(), ...change }));

interface Elements {
  box: HTMLElement;
  text: HTMLElement;
  install: HTMLButtonElement;
  skip: HTMLButtonElement;
  version: HTMLElement;
  status: HTMLElement;
  check: HTMLButtonElement;
}

/** 檢查新版並提醒；要使用者按了才會下載安裝。 */
export class Updater {
  private busy = false;
  /** 正在提醒的版本。 */
  private offered = "";

  constructor(
    private els: Elements,
    private enabled: () => boolean,
    private fail: (message: string) => void,
    /** 裝完重開後要回到哪一份文件。 */
    private reopen: () => string | null,
  ) {
    els.install.addEventListener("click", () => void this.install());
    els.skip.addEventListener("click", () => this.skip());
    els.check.addEventListener("click", () => void this.checkNow());
  }

  async start(version: string) {
    this.els.version.textContent = `版本 ${version}`;
    await listen<number>("update-progress", (e) => {
      if (this.busy) this.els.text.textContent = e.payload < 100 ? `下載中 ${e.payload}%` : "準備安裝…";
    });
    // 等文件先顯示出來再檢查；程式常常開著好幾天，所以之後也定時看一下。
    setTimeout(() => void this.checkQuietly(), FIRST_CHECK);
    setInterval(() => void this.checkQuietly(), HOUR);
  }

  /** 自動檢查，一天最多一次。連不上就算了，不打擾閱讀。 */
  async checkQuietly() {
    const { checkedAt, skipped } = load();
    // 用絕對值，電腦時間被調回去時才不會很久都不檢查。
    const recent = Math.abs(Date.now() - checkedAt) < 24 * HOUR;
    if (!this.enabled() || this.busy || this.offered || recent) return;
    this.busy = true;
    try {
      const version = await invoke<string | null>("check_update");
      if (version && version !== skipped) this.offer(version);
      else save({ checkedAt: Date.now() });
    } catch {
      /* 下次再試 */
    } finally {
      this.busy = false;
    }
  }

  /** 使用者自己按的檢查：不管略過過哪一版，結果都要說。 */
  async checkNow() {
    if (this.busy) return;
    this.busy = true;
    this.els.check.disabled = true;
    this.els.status.textContent = "檢查中…";
    try {
      const version = await invoke<string | null>("check_update");
      if (version) this.offer(version);
      else save({ checkedAt: Date.now() });
      this.els.status.textContent = version ? `有新版 ${version}` : "已經是最新版";
    } catch {
      this.els.status.textContent = "無法檢查，請稍後再試";
    } finally {
      this.busy = false;
      this.els.check.disabled = false;
    }
  }

  private offer(version: string) {
    this.offered = version;
    this.els.text.textContent = `有新版 ${version}`;
    this.els.install.hidden = this.els.skip.hidden = false;
    this.els.box.hidden = false;
  }

  private skip() {
    save({ checkedAt: Date.now(), skipped: this.offered });
    this.offered = "";
    this.els.box.hidden = true;
    this.els.status.textContent = "";
  }

  private async install() {
    if (this.busy) return;
    this.busy = true;
    this.els.check.disabled = true;
    this.els.install.hidden = this.els.skip.hidden = true;
    this.els.text.textContent = "下載中…";
    try {
      // 成功的話程式會關閉，由安裝程式重新開啟，不會走到下一行。
      await invoke("install_update", { reopen: this.reopen() });
    } catch (e) {
      this.offer(this.offered);
      this.fail(`更新失敗：${e}`);
    } finally {
      this.busy = false;
      this.els.check.disabled = false;
    }
  }
}
