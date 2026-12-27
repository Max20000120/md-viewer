//! 把目前的畫面印成 PDF。只會寫到使用者在存檔視窗選的位置。

use std::path::{Path, PathBuf};
use std::sync::{mpsc, Mutex};
use std::time::Duration;

use base64::prelude::{Engine, BASE64_STANDARD};
use tauri::WebviewWindow;
use tauri_plugin_dialog::DialogExt;
use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
use windows_core::HSTRING;

const TIMEOUT: Duration = Duration::from_secs(180);
/// 1 英吋 = 25.4 公釐
const MM: f64 = 1.0 / 25.4;

/// 使用者選好、還沒寫入的位置。路徑不經過前端，網頁內容就沒辦法指定要寫到哪裡。
#[derive(Default)]
pub struct Chosen(Mutex<Option<PathBuf>>);

fn with_pdf_ext(path: PathBuf) -> PathBuf {
    if path.extension().is_some_and(|e| e.eq_ignore_ascii_case("pdf")) {
        return path;
    }
    let mut name = path.into_os_string();
    name.push(".pdf");
    name.into()
}

/// 問要存在哪裡，回傳檔名；取消時回傳 None。
pub fn choose(window: &WebviewWindow, chosen: &Chosen, doc: &Path) -> Result<Option<String>, String> {
    let stem = doc.file_stem().unwrap_or_default().to_string_lossy();
    let mut dialog = window
        .dialog()
        .file()
        .set_parent(window)
        .set_title("匯出 PDF")
        .add_filter("PDF", &["pdf"])
        .set_file_name(format!("{stem}.pdf"));
    if let Some(dir) = doc.parent().filter(|d| d.is_dir()) {
        dialog = dialog.set_directory(dir);
    }
    let Some(picked) = dialog.blocking_save_file() else { return Ok(None) };
    let path = with_pdf_ext(picked.into_path().map_err(|e| e.to_string())?);
    let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    *chosen.0.lock().unwrap() = Some(path);
    Ok(Some(name))
}

pub fn write(window: &WebviewWindow, chosen: &Chosen) -> Result<(), String> {
    let path = chosen.0.lock().unwrap().take().ok_or("還沒選要存在哪裡")?;
    let data = print(window)?;
    std::fs::write(&path, data)
        .map_err(|e| format!("無法寫入 {}，檔案可能正被其他程式開啟（{e}）", path.display()))
}

fn print(window: &WebviewWindow) -> Result<Vec<u8>, String> {
    let options = serde_json::json!({
        "printBackground": true,
        "paperWidth": 210.0 * MM,
        "paperHeight": 297.0 * MM,
        "marginTop": 18.0 * MM,
        "marginBottom": 18.0 * MM,
        "marginLeft": 18.0 * MM,
        "marginRight": 18.0 * MM,
        "displayHeaderFooter": true,
        "headerTemplate": "<span></span>",
        "footerTemplate": "<div style=\"width:100%;text-align:center;font:8pt 'Segoe UI',sans-serif;color:#777\"><span class=\"pageNumber\"></span> / <span class=\"totalPages\"></span></div>",
        // 標題變成 PDF 閱讀器側邊的書籤。
        "generateTaggedPDF": true,
        "generateDocumentOutline": true,
    })
    .to_string();

    let (tx, rx) = mpsc::channel::<Result<String, String>>();
    window
        .with_webview(move |webview| {
            let failed = tx.clone();
            let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |code, json| {
                let _ = tx.send(code.map(|()| json).map_err(|e| e.to_string()));
                Ok(())
            }));
            // WebView2 的介面只能這樣呼叫；with_webview 保證我們在它要求的主執行緒上。
            let started = unsafe {
                webview.controller().CoreWebView2().and_then(|core| {
                    core.CallDevToolsProtocolMethod(
                        &HSTRING::from("Page.printToPDF"),
                        &HSTRING::from(options),
                        &handler,
                    )
                })
            };
            if let Err(e) = started {
                let _ = failed.send(Err(e.to_string()));
            }
        })
        .map_err(|e| e.to_string())?;
    let json = rx
        .recv_timeout(TIMEOUT)
        .map_err(|_| "等太久沒有回應".to_string())
        .and_then(|r| r)
        .map_err(|e| format!("無法產生 PDF：{e}"))?;
    decode(&json)
}

fn decode(json: &str) -> Result<Vec<u8>, String> {
    let value: serde_json::Value = serde_json::from_str(json).map_err(|e| format!("無法產生 PDF：{e}"))?;
    let data = value["data"].as_str().ok_or("無法產生 PDF：沒有收到內容")?;
    let bytes = BASE64_STANDARD.decode(data).map_err(|e| format!("無法產生 PDF：{e}"))?;
    if bytes.starts_with(b"%PDF") { Ok(bytes) } else { Err("無法產生 PDF：內容不正確".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds_missing_extension() {
        let path = |p: &str| with_pdf_ext(PathBuf::from(p)).to_string_lossy().into_owned();
        assert_eq!(path(r"C:\a\報告.pdf"), r"C:\a\報告.pdf");
        assert_eq!(path(r"C:\a\報告.PDF"), r"C:\a\報告.PDF");
        assert_eq!(path(r"C:\a\v1.2 報告"), r"C:\a\v1.2 報告.pdf");
    }

    #[test]
    fn accepts_only_pdf_data() {
        assert_eq!(decode(r#"{"data":"JVBERi0xLjQ="}"#).unwrap(), b"%PDF-1.4");
        assert!(decode(r#"{"data":"aGk="}"#).is_err());
        assert!(decode("{}").is_err());
    }
}
