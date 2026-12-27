// 打包並簽章目前的版本。加上 --publish 才會公開到 GitHub Releases。
import { execFileSync, execSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const REPO = "Max20000120/md-viewer";
const KEY = join(homedir(), ".tauri", "md-viewer.key");
const OUT = "release";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const { productName } = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const tag = `v${version}`;
const publish = process.argv.includes("--publish");

const run = (command, env = {}) => execSync(command, { stdio: "inherit", env: { ...process.env, ...env } });
const ask = (file, ...args) => execFileSync(file, args, { encoding: "utf8" }).trim();
const stop = (message) => {
  console.error(`\n停止：${message}`);
  process.exit(1);
};

if (!existsSync(KEY)) stop(`找不到簽章金鑰 ${KEY}，請從備份放回來`);
// 更新後的小視窗會顯示這一段，發佈說明也用同一段。
const section = readFileSync("CHANGELOG.md", "utf8").split(/^## /m).find((part) => part.split(/\r?\n/)[0].trim() === version);
const notes = section?.split(/\r?\n/).slice(1).join("\n").trim();
if (!notes) stop(`CHANGELOG.md 還沒寫 ${version} 改了什麼`);
if (publish) {
  // 公開的安裝檔要跟 GitHub 上的原始碼一致。
  if (ask("git", "status", "--porcelain")) stop("還有沒存進 git 的修改");
  ask("git", "fetch", "origin", "main");
  if (ask("git", "rev-parse", "HEAD") !== ask("git", "rev-parse", "origin/main")) stop("本機和 GitHub 的 main 不一致，請先推上去");
  const used = JSON.parse(ask("gh", "release", "list", "--repo", REPO, "--limit", "100", "--json", "tagName"));
  if (used.some((r) => r.tagName === tag)) stop(`${tag} 已經發佈過，請先用 npm version 換新的版本號`);
}

run("npm test");
run("cargo test --manifest-path src-tauri/Cargo.toml");
// 平常的 tauri build 不需要金鑰，只有發版才產生簽章。
const signing = join("src-tauri", "target", "signing.json");
writeFileSync(signing, JSON.stringify({ bundle: { createUpdaterArtifacts: true } }));
run(`npm run tauri build -- --config ${signing}`, {
  TAURI_SIGNING_PRIVATE_KEY: KEY,
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD: process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? "",
});

// GitHub 會改掉中文檔名，所以下載用的檔名一律用英文。
const built = join("src-tauri", "target", "release", "bundle", "nsis", `${productName}_${version}_x64-setup.exe`);
const name = `md-viewer_${version}_x64-setup.exe`;
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);
copyFileSync(built, join(OUT, name));
writeFileSync(
  join(OUT, "latest.json"),
  JSON.stringify(
    {
      version,
      pub_date: new Date().toISOString(),
      platforms: {
        "windows-x86_64": {
          signature: readFileSync(`${built}.sig`, "utf8").trim(),
          url: `https://github.com/${REPO}/releases/download/${tag}/${name}`,
        },
      },
    },
    null,
    2,
  ),
);

if (!publish) {
  console.log(`\n${version} 已打包到 ${OUT}/，還沒有公開。要公開請執行：npm run release -- --publish`);
} else {
  const head = ask("git", "rev-parse", "HEAD");
  const files = [name, "latest.json"].map((f) => join(OUT, f));
  console.log(ask("gh", "release", "create", tag, ...files, "--repo", REPO, "--target", head, "--title", version, "--notes", notes));
}
