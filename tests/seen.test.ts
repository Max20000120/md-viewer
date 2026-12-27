import { expect, it } from "vitest";
import { stale, when } from "../src/seen";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date(2026, 11, 27, 9, 0).getTime();

it("超過 30 天沒開的才清掉", () => {
  const rows = [{ path: "新", used: now - DAY }, { path: "剛好", used: now - 30 * DAY }, { path: "舊", used: now - 31 * DAY }];
  expect(stale(rows, now)).toEqual(["舊"]);
});

it("超過 200 份時，從最久沒開的開始清", () => {
  const rows = Array.from({ length: 203 }, (_, i) => ({ path: `${i}`, used: now - (203 - i) * 1000 }));
  expect(stale(rows, now).sort()).toEqual(["0", "1", "2"]);
  expect(stale(rows.slice(3), now)).toEqual([]);
});

it("比較時間的寫法", () => {
  expect(when(new Date(2026, 11, 27, 0, 5).getTime(), now)).toBe("今天 00:05");
  expect(when(new Date(2026, 11, 26, 23, 59).getTime(), now)).toBe("昨天 23:59");
  expect(when(new Date(2026, 11, 3, 9, 30).getTime(), now)).toBe("12月3日 09:30");
  expect(when(new Date(2025, 11, 27, 9, 0).getTime(), now)).toBe("2025年12月27日 09:00");
});
