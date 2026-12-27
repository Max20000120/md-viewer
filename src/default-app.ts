// 提醒把這裡設成 .md 的預設程式。真正的選擇在 Windows 的視窗裡，程式不能代勞。
import { invoke } from "@tauri-apps/api/core";

const KEY = "asked-default";
const isDefault = () => invoke<boolean>("is_default_app").catch(() => false);

export class DefaultApp {
  private waiting = false;

  constructor(
    private parts: { dialog: HTMLDialogElement; go: HTMLElement; status: HTMLElement; set: HTMLElement },
    private doc: () => string,
    private toast: (message: string) => void,
  ) {
    parts.go.addEventListener("click", () => void this.choose());
    parts.set.addEventListener("click", () => parts.dialog.showModal());
    // 不管選了什麼都算問過，之後要改就到齒輪裡。
    parts.dialog.addEventListener("close", () => localStorage.setItem(KEY, "1"));
    addEventListener("focus", () => {
      // 從 Windows 的視窗回來後，等設定寫好再看。
      if (this.waiting) setTimeout(() => void this.confirm(), 500);
    });
  }

  /** 只在第一次開啟時問；已經是預設程式就不用問。 */
  async ask() {
    if (localStorage.getItem(KEY) || (await isDefault())) return;
    this.parts.dialog.showModal();
  }

  /** 更新齒輪裡的狀態。 */
  async refresh() {
    const yes = await isDefault();
    this.parts.status.textContent = yes ? "已經是預設程式" : "";
    this.parts.set.hidden = yes;
  }

  private async choose() {
    this.parts.dialog.close();
    this.waiting = true;
    await invoke("choose_default_app", { doc: this.doc() || null }).catch((e) => {
      this.waiting = false;
      this.toast(String(e));
    });
  }

  private async confirm() {
    if (!this.waiting || !(await isDefault()) || !this.waiting) return;
    this.waiting = false;
    this.toast("設好了，以後雙擊 .md 檔就會在這裡開啟");
    void this.refresh();
  }
}
