# Markdown檢視器

專門用來**看** Markdown 的 Windows 程式，不會改動你的檔案。適合看 AI 產生、會一直更新的文件：檔案一變畫面就更新，並標出改了哪裡。

## 操作

| 動作 | 方法 |
|---|---|
| 開啟 | 雙擊 `.md`、拖進視窗，或按 `Ctrl+O` |
| 搜尋這份文件 | `Ctrl+F`，`Enter` 下一個，`Shift+Enter` 上一個 |
| 搜尋整個資料夾 | `Ctrl+Shift+F`，找檔名和內文，點結果跳到那一行，`Esc` 清除 |
| 下一處／上一處修改 | `N`／`P` |
| 看完了，清除標示 | `X` |
| 字級 | `Ctrl` 加 `+`、`-`、`0` |
| 重新讀取檔案和圖片 | `F5` |
| 換主題和配色 | 右上角的「AA」，深色有 19 組配色 |

綠色是新增，橘色是修改，紅色小標籤是刪除（滑鼠移上去看原文）。標示是跟「上次按看完了」時比較，關掉程式後重新計算。

## 更新

開啟後會自動檢查新版，一天最多一次；有新版時上方會提醒，按「更新」才會下載安裝，完成後回到原本的文件。安裝會關閉程式，修改標示會重新計算，所以想看完再更新也可以。

檢查時會連到 GitHub，不會送出你的文件或檔名。不想要的話，在右上角的「AA」關掉「自動檢查更新」，需要時再按「檢查更新」。

## 開發

需要 Node.js、Rust 和 Visual Studio C++ 編譯工具。

```powershell
npm install
npm run tauri dev
npm test
npm run tauri build
```

安裝檔會在 `src-tauri/target/release/bundle/nsis/`。

- `src/render.ts`：Markdown 轉換與安全過濾
- `src/diff.ts`、`src/changes.ts`：比對與標示修改
- `src/palettes.ts`：深色配色，加一行就多一組
- `src/find.ts`、`src/folder-find.ts`：文件內搜尋、資料夾搜尋
- `src/update.ts`、`src-tauri/src/update.rs`：檢查和安裝更新
- `src/main.ts`：視窗操作
- `src-tauri/src/`：讀檔、檔案樹、資料夾搜尋、圖片、監看變動

### 發佈新版

版本號只寫在 `package.json`。需要登入過的 `gh`，以及放在使用者資料夾 `.tauri/md-viewer.key` 的簽章金鑰。

```powershell
npm version 0.1.4 --no-git-tag-version
npm run release
```

這樣只會在 `release/` 產生安裝檔。試過沒問題，把修改存進 git 並推上去後，再公開：

```powershell
npm run release -- --publish
```

金鑰要另外備份，而且不能放進 git。弄丟的話，已經安裝的程式就無法再自動更新。
