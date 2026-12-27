//! 檢查和安裝新版。下載的安裝檔要通過簽章驗證才會執行。

use std::time::Duration;

use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::{Update, UpdaterExt};

const CHECK_TIMEOUT: Duration = Duration::from_secs(15);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(10 * 60);

/// 裝完後重開程式，並回到正在看的文件。
/// 外掛預設只會帶上啟動時的參數，那可能不是現在這一份，所以自己組。
fn relaunch_args(path: Option<&str>) -> Vec<String> {
    // NSIS 會把開頭就是引號的參數去掉引號，路徑有空格就斷掉；前面放一個程式會略過的標記來避開。
    let mut args = vec!["/R".to_string(), "/ARGS".to_string(), "--updated".to_string()];
    if let Some(path) = path {
        // 結尾的反斜線會吃掉後面的引號，要多補一個。
        let tail = if path.ends_with('\\') { "\\" } else { "" };
        args.push(format!("\"{path}{tail}\""));
    }
    args
}

async fn find(app: &AppHandle, timeout: Duration, reopen: Option<&str>) -> Result<Option<Update>, String> {
    let updater = app
        .updater_builder()
        .timeout(timeout)
        .restart_after_install(false)
        .installer_args(relaunch_args(reopen))
        .build()
        .map_err(|e| e.to_string())?;
    updater.check().await.map_err(|e| e.to_string())
}

/// 有新版時回傳版本號。
pub async fn check(app: &AppHandle) -> Result<Option<String>, String> {
    Ok(find(app, CHECK_TIMEOUT, None).await?.map(|u| u.version))
}

/// 成功的話程式會直接結束，由安裝程式接手，所以只有失敗才會返回。
pub async fn install(app: &AppHandle, reopen: Option<String>) -> Result<(), String> {
    let update = find(app, DOWNLOAD_TIMEOUT, reopen.as_deref()).await?.ok_or("找不到新版")?;
    let (mut done, mut shown) = (0, 0);
    update
        .download_and_install(
            |chunk, total| {
                done += chunk as u64;
                let percent = total.filter(|t| *t > 0).map_or(0, |t| done * 100 / t);
                if percent > shown {
                    shown = percent;
                    let _ = app.emit("update-progress", percent);
                }
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relaunch_reopens_current_document() {
        assert_eq!(relaunch_args(None), ["/R", "/ARGS", "--updated"]);
        assert_eq!(relaunch_args(Some(r"C:\我的 筆記\a.md")), ["/R", "/ARGS", "--updated", r#""C:\我的 筆記\a.md""#]);
        assert_eq!(relaunch_args(Some(r"D:\")), ["/R", "/ARGS", "--updated", r#""D:\\""#]);
    }
}
