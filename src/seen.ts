// 每份文件「上次看完」時的內容。存在這台電腦的 IndexedDB，重開程式後才標得出中間改了什麼。

export interface Seen {
  /** 存原始文字而不是轉換後的結果，程式改版調整了顯示方式，也不會被當成文件有修改。 */
  text: string;
  /** 什麼時候的內容。 */
  at: number;
}

interface Row extends Seen {
  path: string;
  /** 最近一次開啟的時間，用來決定先清掉哪些。 */
  used: number;
}

const STORE = "docs";
const DAY = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 30;
const KEEP_DOCS = 200;
const MAX_BYTES = 2 * 1024 * 1024;

export const docKey = (path: string) => path.toLowerCase();

/** 太久沒開的，以及超過份數上限的，回傳它們的路徑。 */
export function stale(rows: { path: string; used: number }[], now: number): string[] {
  return [...rows]
    .sort((a, b) => b.used - a.used)
    .filter((row, i) => i >= KEEP_DOCS || now - row.used > KEEP_DAYS * DAY)
    .map((row) => row.path);
}

/** 「今天 14:05」「昨天 22:14」「12月3日 09:30」 */
export function when(at: number, now = Date.now()): string {
  const then = new Date(at);
  const time = `${String(then.getHours()).padStart(2, "0")}:${String(then.getMinutes()).padStart(2, "0")}`;
  const today = new Date(now);
  const isDay = (back: number) =>
    then.toDateString() === new Date(today.getFullYear(), today.getMonth(), today.getDate() - back).toDateString();
  if (isDay(0)) return `今天 ${time}`;
  if (isDay(1)) return `昨天 ${time}`;
  const year = then.getFullYear() === today.getFullYear() ? "" : `${then.getFullYear()}年`;
  return `${year}${then.getMonth() + 1}月${then.getDate()}日 ${time}`;
}

let opening: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  return (opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open("seen", 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "path" }).createIndex("used", "used");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}

/** 跑一次讀寫，全部寫完才算結束。存不了也不該影響看文件，所以失敗時只回傳 undefined。 */
async function run<T>(work: (store: IDBObjectStore, done: (value: T) => void) => void): Promise<T | undefined> {
  try {
    const db = await open();
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      let value: T | undefined;
      tx.oncomplete = () => resolve(value);
      tx.onabort = () => reject(tx.error);
      work(tx.objectStore(STORE), (v) => (value = v));
    });
  } catch (e) {
    console.warn("記不住看過的版本", e);
    return undefined;
  }
}

/** 讀出上次的內容，順便記下今天開過。 */
export const loadSeen = (path: string) =>
  run<Seen>((store, done) => {
    const r = store.get(docKey(path));
    r.onsuccess = () => {
      const row = r.result as Row | undefined;
      if (!row) return;
      store.put({ ...row, used: Date.now() });
      done({ text: row.text, at: row.at });
    };
  });

export const saveSeen = (path: string, { text, at }: Seen) =>
  run<void>((store) => {
    // 太大的不記；以前記過的也要刪，免得下次拿很舊的內容來比。
    if (new Blob([text]).size > MAX_BYTES) store.delete(docKey(path));
    else store.put({ path: docKey(path), text, at, used: Date.now() } satisfies Row);
  });

export const clearSeen = () => run<void>((store) => void store.clear());

export const pruneSeen = () =>
  run<void>((store) => {
    const rows: { path: string; used: number }[] = [];
    // 只走索引，不必把每一份內容都讀出來。
    const r = store.index("used").openKeyCursor();
    r.onsuccess = () => {
      const cursor = r.result;
      if (cursor) {
        rows.push({ path: String(cursor.primaryKey), used: Number(cursor.key) });
        cursor.continue();
      } else for (const path of stale(rows, Date.now())) store.delete(path);
    };
  });
