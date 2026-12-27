//! 雙擊 .md 時用哪個程式開啟。Windows 不讓程式自己改，只能叫出系統的選擇視窗，由使用者親手選。

use std::path::{Path, PathBuf};
use std::sync::mpsc;

use tauri::{Manager, WebviewWindow};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
use windows::Win32::System::Registry::{RegGetValueW, HKEY_CLASSES_ROOT, RRF_RT_REG_SZ};
use windows::Win32::UI::Shell::{
    ApplicationAssociationRegistration, IApplicationAssociationRegistration, ShellExecuteExW, AL_EFFECTIVE, AT_FILEEXTENSION,
    SEE_MASK_CLASSNAME, SHELLEXECUTEINFOW,
};
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use windows_core::{w, HSTRING, PCWSTR};

const WELCOME: &str = "# 歡迎使用 Markdown檢視器

這裡只負責看，不會改動你的檔案。

- 把 `.md` 檔或整個資料夾拖進來就能看
- 檔案一更新，畫面會跟著更新，並標出改了哪裡
- 按右上角的對話框按鈕，可以在段落下面寫意見，再一次複製給 AI
- 主題、字級和行寬在右上角的齒輪裡
";

/// 目前 .md 的預設程式是不是自己。查不到就當作不是。
pub fn is_default() -> bool {
    // 查詢要用 COM，另外開一條執行緒，不影響別的工作。
    std::thread::spawn(|| {
        let exe = std::env::current_exe().ok()?;
        Some(runs(&command(&current_prog_id()?)?, &exe))
    })
    .join()
    .ok()
    .flatten()
    .unwrap_or(false)
}

fn current_prog_id() -> Option<String> {
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok().ok()?;
        let found = (|| {
            let registration: IApplicationAssociationRegistration =
                CoCreateInstance(&ApplicationAssociationRegistration, None, CLSCTX_INPROC_SERVER).ok()?;
            let id = registration.QueryCurrentDefault(w!(".md"), AT_FILEEXTENSION, AL_EFFECTIVE).ok()?;
            let text = id.to_string().ok();
            CoTaskMemFree(Some(id.0 as _));
            text
        })();
        CoUninitialize();
        found
    }
}

/// 某一種檔案類型雙擊時執行的命令。
fn command(prog_id: &str) -> Option<String> {
    let key = HSTRING::from(format!(r"{prog_id}\shell\open\command"));
    let mut buffer = [0u16; 2048];
    let mut size = size_of_val(&buffer) as u32;
    let result = unsafe {
        RegGetValueW(HKEY_CLASSES_ROOT, &key, PCWSTR::null(), RRF_RT_REG_SZ, None, Some(buffer.as_mut_ptr() as _), Some(&mut size))
    };
    result.ok().ok()?;
    // 內容有 %SystemRoot% 之類的變數時，回報的長度會比實際的長。
    let end = buffer.iter().position(|&c| c == 0)?;
    Some(String::from_utf16_lossy(&buffer[..end]))
}

/// 只比檔名，程式換過安裝位置也認得。
fn runs(command: &str, exe: &Path) -> bool {
    let program = match command.trim_start().strip_prefix('"') {
        Some(rest) => rest.split('"').next().unwrap_or_default(),
        None => command.split(" \"").next().unwrap_or_default().trim_end_matches(" %1").trim(),
    };
    match (Path::new(program).file_name(), exe.file_name()) {
        (Some(a), Some(b)) => a.eq_ignore_ascii_case(b),
        _ => false,
    }
}

/// 叫出「您要如何開啟此檔案？」。選完之後 Windows 會用選到的程式開啟這個檔案，所以要給它一份真的存在的 .md。
pub fn choose(window: &WebviewWindow, doc: Option<PathBuf>) -> Result<(), String> {
    let is_md = |p: &PathBuf| p.is_file() && p.extension().is_some_and(|e| e.eq_ignore_ascii_case("md"));
    let file = match doc.filter(is_md) {
        Some(doc) => doc,
        None => {
            let dir = window.path().app_local_data_dir().map_err(|e| e.to_string())?;
            let file = dir.join("歡迎使用.md");
            std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(&file, WELCOME)).map_err(|e| e.to_string())?;
            file
        }
    };
    let (done, result) = mpsc::channel();
    let owner = window.clone();
    window
        .run_on_main_thread(move || {
            let file = HSTRING::from(file.as_os_str());
            let mut info = SHELLEXECUTEINFOW {
                cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
                // 一般的 openas 對已經有預設程式的類型無效，要指定成 Unknown，跟檔案總管的「選擇其他應用程式」一樣，
                // 才會有「一律使用」可以勾。
                fMask: SEE_MASK_CLASSNAME,
                lpClass: w!("Unknown"),
                lpVerb: w!("openas"),
                lpFile: PCWSTR(file.as_ptr()),
                hwnd: owner.hwnd().unwrap_or_default(),
                nShow: SW_SHOWNORMAL.0,
                ..Default::default()
            };
            let _ = done.send(unsafe { ShellExecuteExW(&mut info) });
        })
        .map_err(|e| e.to_string())?;
    result.recv().map_err(|e| e.to_string())?.map_err(|e| format!("叫不出 Windows 的選擇視窗（{}）", e.message()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_own_command() {
        let exe = Path::new(r"C:\Apps\md-viewer.exe");
        assert!(runs(r#""C:\Users\小明\AppData\Local\Markdown檢視器\MD-Viewer.exe" "%1""#, exe));
        assert!(runs(r"C:\Apps\md-viewer.exe %1", exe));
        assert!(runs(r#"C:\My Apps\md-viewer.exe "%1""#, exe));
        assert!(!runs(r#""C:\Program Files\Notepad++\notepad++.exe" "%1""#, exe));
        assert!(!runs(r#""C:\other.exe" "C:\Apps\md-viewer.exe""#, exe));
        assert!(!runs("", exe));
    }

    #[test]
    fn reads_the_command_of_a_file_type() {
        assert!(command("txtfile").is_some_and(|c| !c.is_empty() && !c.contains('\0')));
        assert_eq!(command("沒有這種類型"), None);
    }
}
