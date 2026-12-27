//! 在整個資料夾裡找字：檔名和內文都找，不分大小寫。

use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;

use crate::docs::{self, Node};

const TIME_BUDGET: Duration = Duration::from_secs(10);
const MAX_FILES: usize = 200;
/// 每份文件最多列幾行，其餘只算數量；點進去可以用文件內搜尋看完。
const MAX_LINES: usize = 5;
const CHARS_BEFORE: usize = 12;
const CHARS_AFTER: usize = 80;

/// 最新一次搜尋的編號。使用者繼續打字時，舊的搜尋看到編號變了就停下來。
#[derive(Default)]
pub struct Latest(AtomicU64);

impl Latest {
    pub fn begin(&self) -> u64 {
        self.0.fetch_add(1, Ordering::SeqCst) + 1
    }

    pub fn is_current(&self, id: u64) -> bool {
        self.0.load(Ordering::SeqCst) == id
    }
}

#[derive(Serialize, Debug)]
pub struct Line {
    /// 從 0 起算的行號，跟前端 Markdown 轉換用的行號一致。
    pub line: usize,
    pub before: String,
    pub hit: String,
    pub after: String,
}

#[derive(Serialize, Debug)]
pub struct FileHit {
    pub name: String,
    pub path: String,
    /// 相對於搜尋資料夾的位置，在最上層時是空的。
    pub folder: String,
    /// 內文裡有幾處；只有檔名符合時是 0。
    pub count: usize,
    pub lines: Vec<Line>,
}

#[derive(Serialize, Debug, Default)]
pub struct Found {
    pub files: Vec<FileHit>,
    /// 結果太多，只列出一部分。
    pub more: bool,
    /// 資料夾太大，沒有全部找完。
    pub partial: bool,
}

/// 逐字轉小寫，字數不變，才能從小寫版的位置對回原文。
fn fold(text: &str) -> String {
    text.chars()
        .map(|c| {
            let mut lower = c.to_lowercase();
            match (lower.next(), lower.next()) {
                (Some(one), None) => one,
                _ => c,
            }
        })
        .collect()
}

/// 去掉粗體、行內程式碼、刪除線的符號，被它們隔開的字才找得到。
fn strip_marks(line: &str) -> String {
    line.replace("**", "").replace("~~", "").replace('`', "")
}

fn find_in_line(line: &str, needle: &str, number: usize) -> Option<(usize, Line)> {
    let lower = fold(line);
    let at = lower.find(needle)?;
    let count = lower.matches(needle).count();
    let start = lower[..at].chars().count();
    let size = needle.chars().count();
    let chars: Vec<char> = line.chars().collect();
    let text = |from: usize, to: usize| chars[from..to].iter().collect::<String>();

    let from = start.saturating_sub(CHARS_BEFORE);
    let to = (start + size + CHARS_AFTER).min(chars.len());
    let lead = text(from, start);
    let mut after = text(start + size, to);
    if to < chars.len() {
        after.push('…');
    }
    let before = if from > 0 { format!("…{lead}") } else { lead.trim_start().to_string() };
    Some((count, Line { line: number, before, hit: text(start, start + size), after }))
}

fn find_in_text(text: &str, needle: &str) -> (usize, Vec<Line>) {
    let (mut count, mut lines) = (0, Vec::new());
    for (number, line) in text.lines().enumerate() {
        let found = find_in_line(line, needle, number).or_else(|| {
            let plain = strip_marks(line);
            (plain.len() != line.len()).then(|| find_in_line(&plain, needle, number)).flatten()
        });
        if let Some((n, hit)) = found {
            count += n;
            if lines.len() < MAX_LINES {
                lines.push(hit);
            }
        }
    }
    (count, lines)
}

/// 依檔案清單的順序攤平，結果的順序才會跟左邊看到的一樣。
fn flatten<'a>(nodes: &'a [Node], out: &mut Vec<&'a Node>) {
    for node in nodes {
        if node.dir {
            flatten(&node.children, out);
        } else {
            out.push(node);
        }
    }
}

/// `keep_going` 回傳 false 就放棄，這時回傳 None。
pub fn search(root: &Path, query: &str, keep_going: impl Fn() -> bool) -> Option<Found> {
    let needle = fold(query.trim());
    if needle.is_empty() {
        return Some(Found::default());
    }
    let deadline = Instant::now() + TIME_BUDGET;
    let tree = docs::list_tree(root);
    let mut nodes = Vec::new();
    flatten(&tree.nodes, &mut nodes);

    let mut found = Found { partial: tree.partial, ..Found::default() };
    for node in nodes {
        if !keep_going() {
            return None;
        }
        if Instant::now() >= deadline {
            found.partial = true;
            break;
        }
        let path = Path::new(&node.path);
        // 讀不到的檔案略過，檔名符合的話還是列出來。
        let (count, lines) =
            docs::read(path).map(|text| find_in_text(&text, &needle)).unwrap_or_default();
        if count == 0 && !fold(&node.name).contains(&needle) {
            continue;
        }
        if found.files.len() >= MAX_FILES {
            found.more = true;
            break;
        }
        let folder = path.parent().and_then(|p| p.strip_prefix(root).ok()).unwrap_or(Path::new(""));
        found.files.push(FileHit {
            name: node.name.clone(),
            path: node.path.clone(),
            folder: folder.to_string_lossy().into_owned(),
            count,
            lines,
        });
    }
    Some(found)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn folder() -> tempfile::TempDir {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        for d in ["docs/deep", "node_modules/pkg"] {
            fs::create_dir_all(root.join(d)).unwrap();
        }
        fs::write(root.join("a.md"), "# Title\r\n\r\n說明 Apple 和 apple\r\n").unwrap();
        fs::write(root.join("docs/deep/apple.md"), "沒有這個字").unwrap();
        fs::write(root.join("docs/b.md"), "這是**重點**說明").unwrap();
        fs::write(root.join("node_modules/pkg/README.md"), "apple").unwrap();
        fs::write(root.join("x.txt"), "apple").unwrap();
        tmp
    }

    #[test]
    fn finds_names_and_text() {
        let tmp = folder();
        let found = search(tmp.path(), " APPLE ", || true).unwrap();
        let names: Vec<_> = found.files.iter().map(|f| (f.name.as_str(), f.count)).collect();
        assert_eq!(names, [("apple.md", 0), ("a.md", 2)]);
        assert_eq!(found.files[0].folder, r"docs\deep");
        assert_eq!(found.files[1].folder, "");
        let line = &found.files[1].lines[0];
        assert_eq!((line.line, line.before.as_str(), line.hit.as_str()), (2, "說明 ", "Apple"));
        assert!(!found.more && !found.partial);
    }

    #[test]
    fn looks_past_bold_marks() {
        let tmp = folder();
        let found = search(tmp.path(), "重點說明", || true).unwrap();
        assert_eq!(found.files.len(), 1);
        assert_eq!(found.files[0].lines[0].before, "這是");
    }

    #[test]
    fn trims_long_lines_without_splitting_characters() {
        // İ 轉小寫會變成兩個字，位置不能因此跑掉。
        let line = format!("{}İ目標{}", "前".repeat(50), "後".repeat(200));
        let (_, hit) = find_in_line(&line, "目標", 0).unwrap();
        assert_eq!(hit.hit, "目標");
        assert_eq!(hit.before, format!("…{}İ", "前".repeat(11)));
        assert_eq!(hit.after, format!("{}…", "後".repeat(80)));
    }

    #[test]
    fn limits_lines_but_counts_all() {
        let (count, lines) = find_in_text(&"x\n".repeat(20), "x");
        assert_eq!((count, lines.len()), (20, MAX_LINES));
    }

    #[test]
    fn stops_when_replaced_and_ignores_blank() {
        let tmp = folder();
        assert!(search(tmp.path(), "apple", || false).is_none());
        assert!(search(tmp.path(), "  ", || true).unwrap().files.is_empty());
        let latest = Latest::default();
        let first = latest.begin();
        assert!(latest.is_current(first));
        latest.begin();
        assert!(!latest.is_current(first));
    }
}
