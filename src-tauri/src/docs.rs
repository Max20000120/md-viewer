//! 讀取 Markdown 檔與列出資料夾。這裡只讀不寫。

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use serde::Serialize;

const MAX_DOC_BYTES: u64 = 20 * 1024 * 1024;
const MAX_DEPTH: usize = 16;
const MAX_FILES: usize = 5000;
const TIME_BUDGET: Duration = Duration::from_secs(3);
const SKIP_DIRS: &[&str] = &[
    ".git", "node_modules", "target", "__pycache__", ".venv", "venv",
    "$recycle.bin", "system volume information",
];

pub fn is_md(path: &Path) -> bool {
    path.extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .is_some_and(|e| matches!(e.as_str(), "md" | "markdown" | "mdown" | "mkd"))
}

pub fn skipped_dir(name: &str) -> bool {
    SKIP_DIRS.contains(&name.to_lowercase().as_str())
}

/// 統一路徑寫法，讓檔案樹、監看事件和目前文件能互相比對。
pub fn clean(path: &Path) -> PathBuf {
    let full = path
        .canonicalize()
        .or_else(|_| std::path::absolute(path))
        .unwrap_or_else(|_| path.to_path_buf());
    let text = full.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        full
    }
}

/// UTF-8、UTF-16（有 BOM）都認得；都不是就當成舊的 Big5 檔。
pub fn decode(bytes: &[u8]) -> String {
    if let Some((enc, skip)) = encoding_rs::Encoding::for_bom(bytes) {
        return enc.decode_without_bom_handling(&bytes[skip..]).0.into_owned();
    }
    match std::str::from_utf8(bytes) {
        Ok(text) => text.to_owned(),
        Err(_) => {
            let (text, bad) = encoding_rs::BIG5.decode_without_bom_handling(bytes);
            if bad { String::from_utf8_lossy(bytes).into_owned() } else { text.into_owned() }
        }
    }
}

pub fn read(path: &Path) -> Result<String, String> {
    if !is_md(path) {
        return Err("只能開啟 Markdown 檔".into());
    }
    let meta = fs::metadata(path).map_err(|_| "找不到這個檔案，可能已被移動或刪除".to_string())?;
    if meta.len() > MAX_DOC_BYTES {
        return Err("檔案超過 20 MB，無法開啟".into());
    }
    fs::read(path).map(|b| decode(&b)).map_err(|e| format!("無法讀取檔案：{e}"))
}

#[derive(Serialize, Debug)]
pub struct Node {
    pub name: String,
    pub path: String,
    pub dir: bool,
    pub children: Vec<Node>,
}

#[derive(Serialize, Debug)]
pub struct Tree {
    pub nodes: Vec<Node>,
    /// 資料夾太大，只列出一部分。
    pub partial: bool,
}

struct Walk {
    deadline: Instant,
    files: usize,
    partial: bool,
}

pub fn list_tree(root: &Path) -> Tree {
    let mut walk = Walk { deadline: Instant::now() + TIME_BUDGET, files: 0, partial: false };
    let nodes = walk.list(root, 0);
    Tree { nodes, partial: walk.partial }
}

impl Walk {
    fn list(&mut self, dir: &Path, depth: usize) -> Vec<Node> {
        let Ok(entries) = fs::read_dir(dir) else { return Vec::new() };
        let (mut dirs, mut files) = (Vec::new(), Vec::new());
        for entry in entries.flatten() {
            let Ok(kind) = entry.file_type() else { continue };
            let name = entry.file_name().to_string_lossy().into_owned();
            // 捷徑型資料夾（symlink、junction）不跟進去，避免繞圈。
            if kind.is_dir() && !skipped_dir(&name) {
                dirs.push((name, entry.path()));
            } else if !kind.is_dir() && is_md(&entry.path()) {
                files.push((name, entry.path()));
            }
        }
        let by_name = |a: &(String, PathBuf), b: &(String, PathBuf)| {
            a.0.to_lowercase().cmp(&b.0.to_lowercase())
        };
        dirs.sort_by(by_name);
        files.sort_by(by_name);

        // 先收這一層的檔案，額度用完時淺層的檔案才不會被深層的擠掉。
        let mut file_nodes = Vec::new();
        for (name, path) in files {
            if self.files >= MAX_FILES {
                self.partial = true;
                break;
            }
            self.files += 1;
            file_nodes.push(node(name, &path, false, Vec::new()));
        }
        let mut nodes = Vec::new();
        for (name, path) in dirs {
            if depth >= MAX_DEPTH || self.files >= MAX_FILES || Instant::now() >= self.deadline {
                self.partial = true;
                break;
            }
            let children = self.list(&path, depth + 1);
            if !children.is_empty() {
                nodes.push(node(name, &path, true, children));
            }
        }
        nodes.extend(file_nodes);
        nodes
    }
}

fn node(name: String, path: &Path, dir: bool, children: Vec<Node>) -> Node {
    Node { name, path: path.to_string_lossy().into_owned(), dir, children }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_common_encodings() {
        assert_eq!(decode("中文".as_bytes()), "中文");
        assert_eq!(decode(b"\xEF\xBB\xBF# hi"), "# hi");
        assert_eq!(decode(b"\xFF\xFE\x2D\x4E\x87\x65"), "中文");
        assert_eq!(decode(b"\xA4\xA4\xA4\xE5"), "中文"); // Big5
    }

    #[test]
    fn tree_keeps_only_markdown() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        for d in ["docs/deep", "empty", "node_modules/pkg", ".claude"] {
            fs::create_dir_all(root.join(d)).unwrap();
        }
        for f in ["b.md", "A.MD", "x.txt", "docs/deep/說明.md", "empty/a.png",
                  "node_modules/pkg/README.md", ".claude/plan.md"] {
            fs::write(root.join(f), "x").unwrap();
        }
        let tree = list_tree(root);
        let names: Vec<_> = tree.nodes.iter().map(|n| n.name.as_str()).collect();
        assert_eq!(names, [".claude", "docs", "A.MD", "b.md"]);
        assert_eq!(tree.nodes[1].children[0].children[0].name, "說明.md");
        assert!(!tree.partial);
    }

    #[test]
    fn refuses_non_markdown() {
        let tmp = tempfile::tempdir().unwrap();
        let secret = tmp.path().join("secret.txt");
        fs::write(&secret, "x").unwrap();
        assert!(read(&secret).is_err());
    }

    #[test]
    fn clean_strips_verbatim_prefix() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(!clean(tmp.path()).to_string_lossy().starts_with(r"\\?\"));
    }
}
