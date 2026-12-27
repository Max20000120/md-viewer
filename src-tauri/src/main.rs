#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod docs;
mod images;
mod search;
mod update;
mod watch;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{ipc::Response, AppHandle, Emitter, Manager, State, WebviewWindowBuilder};

/// 最近一次要求開啟的路徑。前端啟動時會來拿，所以前端還沒準備好也不會漏接。
#[derive(Default)]
struct Pending(Mutex<Option<String>>);

#[derive(Serialize)]
struct Target {
    dir: bool,
    path: String,
    root: String,
}

#[tauri::command]
fn startup_path(pending: State<Pending>) -> Option<String> {
    pending.0.lock().unwrap().clone()
}

#[tauri::command(async)]
fn open_target(path: String, pending: State<Pending>) -> Result<Target, String> {
    let path = docs::clean(Path::new(&path));
    let meta = std::fs::metadata(&path).map_err(|_| format!("找不到：{}", path.display()))?;
    if !meta.is_dir() && !docs::is_md(&path) {
        return Err("這不是 Markdown 檔（.md、.markdown、.mdown、.mkd）".into());
    }
    let root = if meta.is_dir() { path.as_path() } else { path.parent().unwrap_or(&path) };
    let text = path.to_string_lossy().into_owned();
    *pending.0.lock().unwrap() = Some(text.clone());
    Ok(Target { dir: meta.is_dir(), root: root.to_string_lossy().into_owned(), path: text })
}

#[tauri::command(async)]
fn read_doc(path: String) -> Result<String, String> {
    docs::read(Path::new(&path))
}

#[tauri::command(async)]
fn list_tree(root: String) -> docs::Tree {
    docs::list_tree(Path::new(&root))
}

/// 搜尋到一半又有新的搜尋時回傳 None。
#[tauri::command(async)]
fn search_tree(root: String, query: String, latest: State<search::Latest>) -> Option<search::Found> {
    let id = latest.begin();
    search::search(Path::new(&root), &query, || latest.is_current(id))
}

#[tauri::command(async)]
fn read_image(doc: String, src: String) -> Result<Response, String> {
    images::read_local(Path::new(&doc), &src).map(Response::new)
}

#[tauri::command(async)]
fn fetch_image(url: String) -> Result<Response, String> {
    images::fetch_remote(&url).map(Response::new)
}

#[tauri::command(async)]
fn watch_paths(
    app: AppHandle,
    state: State<watch::Watching>,
    doc: Option<String>,
    root: Option<String>,
) -> Result<(), String> {
    watch::start(app, &state, doc.map(PathBuf::from), root.map(PathBuf::from))
}

#[tauri::command]
async fn check_update(app: AppHandle) -> Result<Option<String>, String> {
    update::check(&app).await
}

#[tauri::command]
async fn install_update(app: AppHandle, pending: State<'_, Pending>) -> Result<(), String> {
    let reopen = pending.0.lock().unwrap().clone();
    update::install(&app, reopen).await
}

/// 從命令列參數找出第一個檔案或資料夾（雙擊 .md 時 Windows 就是這樣傳進來的）。
fn path_from_args(args: &[String], cwd: &Path) -> Option<String> {
    args.iter()
        .skip(1)
        .find(|a| !a.starts_with("--"))
        .map(|a| docs::clean(&cwd.join(a)).to_string_lossy().into_owned())
}

fn main() {
    tauri::Builder::default()
        // 必須第一個註冊：第二次開啟時把檔案交給已經開著的視窗。
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            if let Some(path) = path_from_args(&args, Path::new(&cwd)) {
                *app.state::<Pending>().0.lock().unwrap() = Some(path.clone());
                let _ = app.emit("open-path", path);
            }
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Pending::default())
        .manage(watch::Watching::default())
        .manage(search::Latest::default())
        .invoke_handler(tauri::generate_handler![
            startup_path,
            open_target,
            read_doc,
            list_tree,
            search_tree,
            read_image,
            fetch_image,
            watch_paths,
            check_update,
            install_update
        ])
        .setup(|app| {
            let args: Vec<String> =
                std::env::args_os().map(|a| a.to_string_lossy().into_owned()).collect();
            let cwd = std::env::current_dir().unwrap_or_default();
            *app.state::<Pending>().0.lock().unwrap() = path_from_args(&args, &cwd);

            // 視窗只能停在程式自己的頁面，文件裡的連結帶不走它。
            let config = app.config().app.windows[0].clone();
            WebviewWindowBuilder::from_config(app.handle(), &config)?
                .on_navigation(|url| {
                    url.scheme() == "tauri"
                        || url.host_str() == Some("tauri.localhost")
                        || (cfg!(debug_assertions) && url.host_str() == Some("localhost"))
                })
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("程式啟動失敗");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_first_path_argument() {
        let cwd = Path::new(r"C:\work");
        let args = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(path_from_args(&args(&["app.exe"]), cwd), None);
        assert_eq!(
            path_from_args(&args(&["app.exe", "--flag", "說明 1.md"]), cwd).unwrap(),
            r"C:\work\說明 1.md"
        );
        assert_eq!(
            path_from_args(&args(&["app.exe", r"D:\x\a.md"]), cwd).unwrap(),
            r"D:\x\a.md"
        );
    }
}
