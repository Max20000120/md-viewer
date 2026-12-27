# Markdown檢視器

專案結構、建置和發佈方式見 `docs/開發說明.md`。

## 測試

- 每次修改只做必要測試：只跑跟這次改動有關的，不用全部跑。
- 發佈前才做完整測試：`npx tsc --noEmit`、`npm test`，以及下面三組操作測試。

操作測試會啟動真正的程式，要先用 `npx tauri build --no-bundle` 建置。輸出資料夾放在專案外面：

```
node tests/e2e.mjs <md-viewer.exe> <samples 資料夾> <輸出資料夾>
node tests/notes-e2e.mjs <md-viewer.exe> <輸出資料夾>
node tests/pdf-e2e.mjs <md-viewer.exe> <輸出資料夾>
```

## 注意

- 程式同時只能開一個，操作測試要一組一組跑，不能同時跑。
- 建置和操作測試前，先看 `md-viewer.exe` 有沒有開著。開著的是使用者在用的，不要自己關掉，請使用者關。
- 找不到 `cargo` 時，把 `~/.cargo/bin` 加進 PATH。
- 這台電腦已經把本程式設成 `.md` 的預設程式，所以 `e2e.mjs` 有 3 項會失敗：「第一次開啟時提醒設成預設程式」「接著問預設程式」「齒輪裡可以設為預設」。其他項目失敗才是問題。
- 配色的文字對比要在 4.5 以上，`tests/palettes.test.ts` 會檢查。
