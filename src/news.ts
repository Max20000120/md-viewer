import changelog from "../CHANGELOG.md?raw";

const KEY = "seen-version";

export interface Release {
  version: string;
  items: string[];
}

export function parseChangelog(text: string): Release[] {
  return text.split(/^## /m).slice(1).map((part) => {
    const [version, ...lines] = part.split(/\r?\n/);
    return { version: version.trim(), items: lines.filter((l) => l.startsWith("- ")).map((l) => l.slice(2).trim()) };
  });
}

const compare = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

/** 從上次看過的版本到現在，中間每一版改了什麼。不知道上次是哪一版時，只列現在這版。 */
export function newsSince(all: Release[], seen: string, current: string): Release[] {
  return all.filter(({ version }) =>
    seen ? compare(version, seen) > 0 && compare(version, current) <= 0 : version === current,
  );
}

/** 更新後第一次開啟時，說明改了什麼。 */
export function showNews(dialog: HTMLDialogElement, current: string) {
  const seen = localStorage.getItem(KEY) ?? "";
  if (seen === current) return;
  const remember = () => localStorage.setItem(KEY, current);
  // 0.1.6 以前沒有記版本，但檢查過更新就會留下紀錄；兩個都沒有才是第一次安裝。
  const updated = seen || localStorage.getItem("update");
  const news = updated ? newsSince(parseChangelog(changelog), seen, current) : [];
  if (!news.length) return remember();

  dialog.querySelector("h2")!.textContent = `已更新到 ${current}`;
  dialog.querySelector(".news-list")!.replaceChildren(
    ...news.flatMap(({ version, items }) => {
      const list = document.createElement("ul");
      list.append(...items.map((item) => Object.assign(document.createElement("li"), { textContent: item })));
      return news.length > 1 ? [Object.assign(document.createElement("h3"), { textContent: version }), list] : [list];
    }),
  );
  dialog.addEventListener("close", remember, { once: true });
  dialog.showModal();
}
