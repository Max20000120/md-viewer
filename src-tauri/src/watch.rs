//! 監看目前的文件和資料夾，把短時間內的多次變動併成一次通知。

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use notify::event::{EventKind, ModifyKind};
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::docs;

const QUIET: Duration = Duration::from_millis(150);
const MAX_WAIT: Duration = Duration::from_millis(1000);

#[derive(Default)]
pub struct Watching(Mutex<Option<RecommendedWatcher>>);

#[derive(Serialize, Clone, Default, Debug, PartialEq)]
pub struct Changes {
    /// 內容可能變了的 Markdown 檔。
    pub docs: BTreeSet<String>,
    /// 有檔案或資料夾新增、刪除、改名。
    pub tree: bool,
}

impl Changes {
    /// `root` 是使用者開的資料夾；只忽略它底下的 node_modules 等，它自己的上層路徑不算。
    fn add(&mut self, event: &Event, root: Option<&Path>) {
        if event.kind.is_access() {
            return;
        }
        let structural = matches!(
            event.kind,
            EventKind::Create(_) | EventKind::Remove(_) | EventKind::Modify(ModifyKind::Name(_))
        );
        for path in &event.paths {
            let inside = root.and_then(|r| path.strip_prefix(r).ok());
            let ignored = inside
                .unwrap_or(Path::new(""))
                .components()
                .any(|c| docs::skipped_dir(&c.as_os_str().to_string_lossy()));
            if ignored {
                continue;
            }
            if docs::is_md(path) {
                self.docs.insert(path.to_string_lossy().into_owned());
                self.tree |= structural;
            } else if path.extension().is_none() || path.is_dir() {
                self.tree |= structural;
            }
        }
    }

    fn is_empty(&self) -> bool {
        self.docs.is_empty() && !self.tree
    }
}

pub fn start(
    app: AppHandle,
    state: &Watching,
    doc: Option<PathBuf>,
    root: Option<PathBuf>,
) -> Result<(), String> {
    let (tx, rx) = mpsc::channel::<Event>();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
        if let Ok(event) = res {
            let _ = tx.send(event);
        }
    })
    .map_err(|e| format!("無法監看檔案：{e}"))?;

    // 復原分頁時資料夾可能已經不在；畫面上會說明檔案找不到，這裡不必再報一次錯。
    let mut result = Ok(());
    if let Some(root) = root.as_ref().filter(|r| r.is_dir()) {
        result = result.and(watcher.watch(root, RecursiveMode::Recursive));
    }
    // 監看所在資料夾而不是檔案本身：很多程式存檔是「寫新檔再改名」，只盯檔案會跟丟。
    if let Some(dir) = doc.as_deref().and_then(Path::parent).filter(|d| d.is_dir()) {
        if !root.as_deref().is_some_and(|r| dir.starts_with(r)) {
            result = result.and(watcher.watch(dir, RecursiveMode::NonRecursive));
        }
    }

    // 換掉舊的監看器，它的通道跟著關閉，舊執行緒就會結束。
    *state.0.lock().unwrap() = Some(watcher);
    std::thread::spawn(move || {
        while let Ok(first) = rx.recv() {
            let started = Instant::now();
            let mut changes = Changes::default();
            changes.add(&first, root.as_deref());
            let mut closed = false;
            while started.elapsed() < MAX_WAIT {
                match rx.recv_timeout(QUIET) {
                    Ok(event) => changes.add(&event, root.as_deref()),
                    Err(RecvTimeoutError::Timeout) => break,
                    Err(RecvTimeoutError::Disconnected) => {
                        closed = true;
                        break;
                    }
                }
            }
            // 就算監看器剛被換掉，已經收到的變動也要送出去。
            if !changes.is_empty() {
                let _ = app.emit("files-changed", changes);
            }
            if closed {
                return;
            }
        }
    });
    result.map_err(|e| format!("無法監看檔案變動：{e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use notify::event::{CreateKind, DataChange};

    fn event(kind: EventKind, path: &str) -> Event {
        Event::new(kind).add_path(PathBuf::from(path))
    }

    #[test]
    fn sorts_events_into_docs_and_tree() {
        let edit = EventKind::Modify(ModifyKind::Data(DataChange::Any));
        let create = EventKind::Create(CreateKind::Any);

        let root = Some(Path::new(r"C:\target\n"));
        let mut c = Changes::default();
        c.add(&event(edit, r"C:\target\n\a.txt"), root);
        c.add(&event(create, r"C:\target\n\a.png"), root);
        c.add(&event(create, r"C:\target\n\node_modules\p\README.md"), root);
        assert!(c.is_empty());

        c.add(&event(edit, r"C:\target\n\a.md"), root);
        assert_eq!(c.docs.len(), 1);
        assert!(!c.tree);

        c.add(&event(create, r"C:\target\n\b.md"), root);
        assert!(c.tree);
    }
}
