#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod default_app;
mod docs;
mod images;
mod pdf;
mod search;
mod update;
mod watch;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{ipc::Response, AppHandle, Emitter, Manager, State, WebviewWindow, WebviewWindowBuilder};

/// 畫面準備好之前要求開啟的路徑，先排隊等前端來拿。拿走之後變成 None，改成直接通知前端。
struct Waiting(Mutex<Option<Vec<String>>>);

#[derive(Serialize)]
struct Target {
    dir: bool,
    path: String,
    root: String,
}

#[tauri::command]
fn startup_paths(waiting: State<Waiting>) -> Vec<String> {
    waiting.0.lock().unwrap().take().unwrap_or_default()
}

#[tauri::command(async)]
fn open_target(path: String) -> Result<Target, String> {
    let path = docs::clean(Path::new(&path));
    let meta = std::fs::metadata(&path).map_err(|_| format!("找不到：{}", path.display()))?;
    if !meta.is_dir() && !docs::is_md(&path) {
        return Err("這不是 Markdown 檔（.md、.markdown、.mdown、.mkd）".into());
    }
    let root = if meta.is_dir() { path.as_path() } else { path.parent().unwrap_or(&path) };
    let text = |p: &Path| p.to_string_lossy().into_owned();
    Ok(Target { dir: meta.is_dir(), root: text(root), path: text(&path) })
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

#[tauri::command(async)]
fn choose_pdf(window: WebviewWindow, chosen: State<pdf::Chosen>, doc: String) -> Result<Option<String>, String> {
    pdf::choose(&window, &chosen, Path::new(&doc))
}

#[tauri::command(async)]
fn write_pdf(window: WebviewWindow, chosen: State<pdf::Chosen>) -> Result<(), String> {
    pdf::write(&window, &chosen)
}

#[tauri::command(async)]
fn is_default_app() -> bool {
    default_app::is_default()
}

#[tauri::command(async)]
fn choose_default_app(window: WebviewWindow, doc: Option<PathBuf>) -> Result<(), String> {
    default_app::choose(&window, doc)
}

#[tauri::command]
async fn check_update(app: AppHandle) -> Result<Option<String>, String> {
    update::check(&app).await
}

#[tauri::command]
async fn install_update(app: AppHandle, reopen: Option<String>) -> Result<(), String> {
    update::install(&app, reopen).await
}

/// 從命令列參數找出檔案和資料夾（雙擊 .md 時 Windows 就是這樣傳進來的）。
fn paths_from_args(args: &[String], cwd: &Path) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|a| !a.starts_with("--"))
        .map(|a| docs::clean(&cwd.join(a)).to_string_lossy().into_owned())
        .collect()
}

fn main() {
    tauri::Builder::default()
        // 必須第一個註冊：第二次開啟時把檔案交給已經開著的視窗。
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let paths = paths_from_args(&args, Path::new(&cwd));
            match app.state::<Waiting>().0.lock().unwrap().as_mut() {
                Some(waiting) => waiting.extend(paths),
                None => {
                    for path in paths {
                        let _ = app.emit("open-path", path);
                    }
                }
            }
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Waiting(Mutex::new(Some(Vec::new()))))
        .manage(watch::Watching::default())
        .manage(search::Latest::default())
        .manage(pdf::Chosen::default())
        .invoke_handler(tauri::generate_handler![
            startup_paths,
            open_target,
            read_doc,
            list_tree,
            search_tree,
            read_image,
            fetch_image,
            watch_paths,
            choose_pdf,
            write_pdf,
            is_default_app,
            choose_default_app,
            check_update,
            install_update
        ])
        .setup(|app| {
            let args: Vec<String> =
                std::env::args_os().map(|a| a.to_string_lossy().into_owned()).collect();
            let cwd = std::env::current_dir().unwrap_or_default();
            *app.state::<Waiting>().0.lock().unwrap() = Some(paths_from_args(&args, &cwd));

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
    fn picks_path_arguments() {
        let cwd = Path::new(r"C:\work");
        let args = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(paths_from_args(&args(&["app.exe"]), cwd).is_empty());
        assert_eq!(
            paths_from_args(&args(&["app.exe", "--flag", "說明 1.md", r"D:\x\a.md"]), cwd),
            [r"C:\work\說明 1.md", r"D:\x\a.md"]
        );
    }
}
