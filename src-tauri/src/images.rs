//! 文件裡的圖片。畫面本身的安全設定不准連網，圖片一律經過這裡。

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

const MAX_IMAGE_BYTES: u64 = 40 * 1024 * 1024;

fn is_image(path: &Path) -> bool {
    path.extension().map(|e| e.to_string_lossy().to_lowercase()).is_some_and(|e| {
        matches!(
            e.as_str(),
            "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp" | "ico" | "avif"
        )
    })
}

/// 網路芳鄰路徑（\\server\…）一律拒絕：光是去讀，Windows 就會把登入憑證送給對方主機。
fn resolve(doc: &Path, src: &str) -> Result<PathBuf, String> {
    let src = src.replace('/', "\\");
    if src.starts_with(r"\\") {
        return Err("不載入網路芳鄰上的圖片".into());
    }
    let path = doc.parent().unwrap_or(doc).join(&src);
    if is_image(&path) { Ok(path) } else { Err("不支援的圖片格式".into()) }
}

pub fn read_local(doc: &Path, src: &str) -> Result<Vec<u8>, String> {
    let path = resolve(doc, src)?;
    let meta = fs::metadata(&path).map_err(|_| "找不到圖片".to_string())?;
    if !meta.is_file() || meta.len() > MAX_IMAGE_BYTES {
        return Err("圖片無法載入或太大".into());
    }
    fs::read(&path).map_err(|e| format!("無法讀取圖片：{e}"))
}

/// 只有使用者點了圖片才會呼叫。
pub fn fetch_remote(url: &str) -> Result<Vec<u8>, String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("不支援的圖片網址".into());
    }
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(20)))
        .build()
        .into();
    let mut res = agent.get(url).call().map_err(|e| format!("圖片下載失敗：{e}"))?;
    let is_image = res
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .is_some_and(|t| t.starts_with("image/"));
    if !is_image {
        return Err("這個網址不是圖片".into());
    }
    let mut data = Vec::new();
    res.body_mut()
        .as_reader()
        .take(MAX_IMAGE_BYTES + 1)
        .read_to_end(&mut data)
        .map_err(|e| format!("圖片下載失敗：{e}"))?;
    if data.len() as u64 > MAX_IMAGE_BYTES { Err("圖片太大".into()) } else { Ok(data) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_relative_images() {
        let doc = Path::new(r"C:\notes\a.md");
        assert_eq!(resolve(doc, "img/圖.png").unwrap(), Path::new(r"C:\notes\img\圖.png"));
        assert_eq!(resolve(doc, r"D:\pic\a.JPG").unwrap(), Path::new(r"D:\pic\a.JPG"));
    }

    #[test]
    fn refuses_network_shares_and_other_files() {
        let doc = Path::new(r"C:\notes\a.md");
        for bad in [r"\\evil\share\a.png", "//evil/share/a.png", r"/\evil\a.png",
                    r"\\?\UNC\evil\s\a.png", "secret.txt", "../.ssh/id_rsa"] {
            assert!(resolve(doc, bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn fetch_refuses_other_schemes() {
        assert!(fetch_remote("file:///C:/a.png").is_err());
    }
}
