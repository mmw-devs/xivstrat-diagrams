use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::menu::{MenuBuilder, MenuItem, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_dialog::{DialogExt, FilePath};

const LOCAL_ASSET_PREFIX: &str = "local:";
const MAX_SCENE_FILE_BYTES: u64 = 5 * 1024 * 1024;
const MAX_LOCAL_IMAGE_BYTES: usize = 10 * 1024 * 1024;
const MAX_REMOTE_IMAGE_BYTES: usize = 15 * 1024 * 1024;
const LOCAL_ASSETS_DIR: &str = "local-assets";
const RECOVERY_DIR: &str = "recovery";
const RECOVERY_FILE: &str = "autosave.json";

#[derive(Default)]
struct PendingFiles(Mutex<Vec<String>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RawSceneFile {
    file_path: String,
    file_name: String,
    content: String,
}

#[derive(Serialize)]
struct RawAssetBytes {
    bytes: Vec<u8>,
    mime: String,
}

#[derive(Deserialize)]
struct DialogFilter {
    name: String,
    extensions: Vec<String>,
}

fn is_valid_local_asset_id(asset_id: &str) -> bool {
    let trimmed = asset_id.trim();
    let Some(rest) = trimmed.strip_prefix(LOCAL_ASSET_PREFIX) else {
        return false;
    };
    let Some((hash, ext)) = rest.split_once('.') else {
        return false;
    };
    if hash.len() != 16 || !hash.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
        return false;
    }
    matches!(ext, "png" | "webp" | "jpg")
}

fn normalize_image_ext(name_or_mime: &str) -> Option<&'static str> {
    let value = name_or_mime.trim().to_ascii_lowercase();
    if value == "image/png" || value.ends_with(".png") {
        Some("png")
    } else if value == "image/webp" || value.ends_with(".webp") {
        Some("webp")
    } else if value == "image/jpeg"
        || value == "image/jpg"
        || value.ends_with(".jpg")
        || value.ends_with(".jpeg")
    {
        Some("jpg")
    } else {
        None
    }
}

fn mime_from_ext(ext: &str) -> &'static str {
    match ext {
        "png" => "image/png",
        "webp" => "image/webp",
        _ => "image/jpeg",
    }
}

fn build_local_asset_id(bytes: &[u8], ext: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(16);
    for byte in &digest[..8] {
        hex.push_str(&format!("{byte:02x}"));
    }
    format!("{LOCAL_ASSET_PREFIX}{hex}.{ext}")
}

fn is_scene_file_arg(arg: &str) -> bool {
    let lower = arg.trim().to_ascii_lowercase();
    !lower.starts_with('-') && lower.ends_with(".json")
}

fn path_buf_from_dialog(fp: FilePath) -> Result<PathBuf, String> {
    fp.into_path()
        .map_err(|_| "当前平台不支持直接使用该文件路径".to_string())
}

fn file_name_of(path: &Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

fn read_scene_from_path(path: &Path) -> Result<RawSceneFile, String> {
    let meta = fs::metadata(path).map_err(|err| format!("无法读取文件信息：{err}"))?;
    if meta.len() > MAX_SCENE_FILE_BYTES {
        return Err("场景文件超过 5 MB 上限".to_string());
    }
    let content = fs::read_to_string(path).map_err(|err| format!("读取场景文件失败：{err}"))?;
    Ok(RawSceneFile {
        file_path: path.to_string_lossy().into_owned(),
        file_name: file_name_of(path),
        content,
    })
}

fn local_assets_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("获取应用数据目录失败：{err}"))?;
    let dir = base.join(LOCAL_ASSETS_DIR);
    fs::create_dir_all(&dir).map_err(|err| format!("创建本地素材目录失败：{err}"))?;
    Ok(dir)
}

fn recovery_file_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("获取应用数据目录失败：{err}"))?;
    let dir = base.join(RECOVERY_DIR);
    fs::create_dir_all(&dir).map_err(|err| format!("创建自动恢复目录失败：{err}"))?;
    Ok(dir.join(RECOVERY_FILE))
}

fn persist_local_asset<R: Runtime>(
    app: &AppHandle<R>,
    bytes: &[u8],
    ext: &str,
) -> Result<String, String> {
    if !matches!(ext, "png" | "webp" | "jpg") {
        return Err("仅支持 PNG、WebP 或 JPEG 图片格式".to_string());
    }
    if bytes.is_empty() {
        return Err("图片文件为空".to_string());
    }
    if bytes.len() > MAX_LOCAL_IMAGE_BYTES {
        return Err("本地背景图不能超过 10 MB".to_string());
    }
    let id = build_local_asset_id(bytes, ext);
    let file_name = id.strip_prefix(LOCAL_ASSET_PREFIX).unwrap_or(&id);
    let target = local_assets_dir(app)?.join(file_name);
    if !target.exists() {
        fs::write(&target, bytes).map_err(|err| format!("写入本地背景图失败：{err}"))?;
    }
    Ok(id)
}

fn focus_main_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn push_or_emit_open_file<R: Runtime>(app: &AppHandle<R>, path: String, immediate: bool) {
    if !is_scene_file_arg(&path) {
        return;
    }
    if immediate {
        focus_main_window(app);
        let _ = app.emit("xivstrat://open-file", path);
    } else if let Some(pending) = app.try_state::<PendingFiles>() {
        if let Ok(mut list) = pending.0.lock() {
            list.push(path);
        }
    }
}

#[tauri::command]
async fn open_scene_dialog(app: AppHandle) -> Result<Option<RawSceneFile>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("打开场景文件")
            .add_filter("StratBoard 场景", &["json"])
            .blocking_pick_file()
    })
    .await
    .map_err(|err| format!("打开文件对话框失败：{err}"))?;

    let Some(fp) = picked else {
        return Ok(None);
    };
    let path = path_buf_from_dialog(fp)?;
    read_scene_from_path(&path).map(Some)
}

#[tauri::command]
fn read_scene_file(path: String) -> Result<RawSceneFile, String> {
    read_scene_from_path(Path::new(&path))
}

#[tauri::command]
async fn save_scene_dialog(
    app: AppHandle,
    suggested_name: String,
    content: String,
) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("保存场景文件")
            .set_file_name(&suggested_name)
            .add_filter("StratBoard 场景", &["json"])
            .blocking_save_file()
    })
    .await
    .map_err(|err| format!("打开保存对话框失败：{err}"))?;

    let Some(fp) = picked else {
        return Ok(None);
    };
    let path = path_buf_from_dialog(fp)?;
    fs::write(&path, content.as_bytes()).map_err(|err| format!("保存场景文件失败：{err}"))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
fn write_scene_file(path: String, content: String) -> Result<(), String> {
    fs::write(Path::new(&path), content.as_bytes()).map_err(|err| format!("写入场景文件失败：{err}"))
}

#[tauri::command]
async fn save_binary_dialog(
    app: AppHandle,
    suggested_name: String,
    bytes: Vec<u8>,
    filters: Vec<DialogFilter>,
) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = app
            .dialog()
            .file()
            .set_title("导出文件")
            .set_file_name(&suggested_name);
        for filter in &filters {
            let exts: Vec<&str> = filter.extensions.iter().map(String::as_str).collect();
            if !exts.is_empty() {
                dialog = dialog.add_filter(&filter.name, &exts);
            }
        }
        dialog.blocking_save_file()
    })
    .await
    .map_err(|err| format!("打开保存对话框失败：{err}"))?;

    let Some(fp) = picked else {
        return Ok(None);
    };
    let path = path_buf_from_dialog(fp)?;
    fs::write(&path, &bytes).map_err(|err| format!("写入导出文件失败：{err}"))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
async fn pick_and_import_background(app: AppHandle) -> Result<Option<String>, String> {
    let app_for_dialog = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app_for_dialog
            .dialog()
            .file()
            .set_title("选择场地背景图")
            .add_filter("图片文件", &["png", "webp", "jpg", "jpeg"])
            .blocking_pick_file()
    })
    .await
    .map_err(|err| format!("打开图片选择对话框失败：{err}"))?;

    let Some(fp) = picked else {
        return Ok(None);
    };
    let path = path_buf_from_dialog(fp)?;
    let ext = normalize_image_ext(&path.to_string_lossy())
        .ok_or_else(|| "仅支持 PNG、WebP 或 JPEG 图片格式".to_string())?;
    let meta = fs::metadata(&path).map_err(|err| format!("读取图片信息失败：{err}"))?;
    if meta.len() > MAX_LOCAL_IMAGE_BYTES as u64 {
        return Err("本地背景图不能超过 10 MB".to_string());
    }
    let bytes = fs::read(&path).map_err(|err| format!("读取图片文件失败：{err}"))?;
    persist_local_asset(&app, &bytes, ext).map(Some)
}

#[tauri::command]
fn import_background_bytes(
    app: AppHandle,
    bytes: Vec<u8>,
    ext: String,
) -> Result<String, String> {
    let normalized = normalize_image_ext(&format!(".{ext}"))
        .ok_or_else(|| "仅支持 PNG、WebP 或 JPEG 图片格式".to_string())?;
    persist_local_asset(&app, &bytes, normalized)
}

#[tauri::command]
fn read_local_asset(app: AppHandle, asset_id: String) -> Result<Option<RawAssetBytes>, String> {
    let trimmed = asset_id.trim();
    if !is_valid_local_asset_id(trimmed) {
        return Ok(None);
    }
    let file_name = trimmed.strip_prefix(LOCAL_ASSET_PREFIX).unwrap_or(trimmed);
    let path = local_assets_dir(&app)?.join(file_name);
    if !path.is_file() {
        return Ok(None);
    }
    let bytes = fs::read(&path).map_err(|err| format!("读取本地背景图失败：{err}"))?;
    let ext = file_name.rsplit('.').next().unwrap_or("png");
    Ok(Some(RawAssetBytes {
        bytes,
        mime: mime_from_ext(ext).to_string(),
    }))
}

#[tauri::command]
async fn fetch_remote_asset(url: String) -> Result<Option<RawAssetBytes>, String> {
    let parsed = url::Url::parse(&url).map_err(|_| "背景图 URL 格式无效".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("仅允许拉取 HTTP 或 HTTPS 图片地址".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|err| format!("初始化网络客户端失败：{err}"))?;

    let response = client
        .get(parsed)
        .send()
        .await
        .map_err(|err| format!("拉取远程背景图失败：{err}"))?;

    if !response.status().is_success() {
        return Ok(None);
    }
    if let Some(content_length) = response.content_length() {
        if content_length > MAX_REMOTE_IMAGE_BYTES as u64 {
            return Err("远程背景图超过 15 MB 上限".to_string());
        }
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/octet-stream")
        .split(';')
        .next()
        .unwrap_or("application/octet-stream")
        .trim()
        .to_ascii_lowercase();
    if !content_type.starts_with("image/") {
        return Ok(None);
    }
    let data = response
        .bytes()
        .await
        .map_err(|err| format!("读取远程背景图数据失败：{err}"))?;
    if data.len() > MAX_REMOTE_IMAGE_BYTES {
        return Err("远程背景图超过 15 MB 上限".to_string());
    }
    Ok(Some(RawAssetBytes {
        bytes: data.to_vec(),
        mime: content_type,
    }))
}

#[tauri::command]
fn load_recovery_draft(app: AppHandle) -> Result<Option<String>, String> {
    let path = recovery_file_path(&app)?;
    if !path.is_file() {
        return Ok(None);
    }
    fs::read_to_string(path)
        .map(Some)
        .map_err(|err| format!("读取自动恢复草稿失败：{err}"))
}

#[tauri::command]
fn save_recovery_draft(app: AppHandle, content: Option<String>) -> Result<(), String> {
    let path = recovery_file_path(&app)?;
    match content {
        Some(text) => fs::write(path, text.as_bytes())
            .map_err(|err| format!("写入自动恢复草稿失败：{err}")),
        None => {
            if path.exists() {
                fs::remove_file(path).map_err(|err| format!("清理自动恢复草稿失败：{err}"))?;
            }
            Ok(())
        }
    }
}

#[tauri::command]
fn take_initial_open_files(state: tauri::State<'_, PendingFiles>) -> Vec<String> {
    state
        .0
        .lock()
        .map(|mut list| std::mem::take(&mut *list))
        .unwrap_or_default()
}

fn build_app_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<tauri::menu::Menu<R>> {
    let new_item = MenuItem::with_id(app, "new", "新建场景", true, Some("CmdOrCtrl+N"))?;
    let open_item = MenuItem::with_id(app, "open", "打开场景…", true, Some("CmdOrCtrl+O"))?;
    let save_item = MenuItem::with_id(app, "save", "保存", true, Some("CmdOrCtrl+S"))?;
    let save_as_item =
        MenuItem::with_id(app, "save-as", "另存为…", true, Some("CmdOrCtrl+Shift+S"))?;
    let export_item = MenuItem::with_id(app, "export", "导出…", true, Some("CmdOrCtrl+E"))?;

    let file_menu = SubmenuBuilder::new(app, "文件")
        .item(&new_item)
        .item(&open_item)
        .separator()
        .item(&save_item)
        .item(&save_as_item)
        .separator()
        .item(&export_item)
        .build()?;

    let undo_item = MenuItem::with_id(app, "undo", "撤销", true, Some("CmdOrCtrl+Z"))?;
    let redo_item = MenuItem::with_id(app, "redo", "重做", true, Some("CmdOrCtrl+Shift+Z"))?;
    let edit_menu = SubmenuBuilder::new(app, "编辑")
        .item(&undo_item)
        .item(&redo_item)
        .separator()
        .item(&PredefinedMenuItem::cut(app, None)?)
        .item(&PredefinedMenuItem::copy(app, None)?)
        .item(&PredefinedMenuItem::paste(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::select_all(app, None)?)
        .build()?;

    let mut builder = MenuBuilder::new(app);
    #[cfg(target_os = "macos")]
    {
        let app_submenu = SubmenuBuilder::new(app, "StratBoard Lite")
            .about(None)
            .separator()
            .services()
            .separator()
            .hide()
            .hide_others()
            .show_all()
            .separator()
            .quit()
            .build()?;
        builder = builder.item(&app_submenu);
    }

    builder.item(&file_menu).item(&edit_menu).build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // 单实例插件必须最先注册，用于在 Windows 上把二次双击文件参数转发给已有窗口。
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
        focus_main_window(app);
        for arg in argv.into_iter().skip(1) {
            if is_scene_file_arg(&arg) {
                let _ = app.emit("xivstrat://open-file", arg);
            }
        }
    }));

    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(PendingFiles::default())
        .setup(|app| {
            let menu = build_app_menu(app.handle())?;
            app.set_menu(menu)?;
            app.on_menu_event(|app_handle, event| {
                let id = event.id().as_ref();
                if matches!(
                    id,
                    "new" | "open" | "save" | "save-as" | "export" | "undo" | "redo"
                ) {
                    let _ = app_handle.emit("xivstrat://menu", id.to_string());
                }
            });

            // 收集冷启动命令行里传入的场景文件路径（主要面向 Windows 文件关联）。
            for arg in std::env::args().skip(1) {
                push_or_emit_open_file(app.handle(), arg, false);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_scene_dialog,
            read_scene_file,
            save_scene_dialog,
            write_scene_file,
            save_binary_dialog,
            pick_and_import_background,
            import_background_bytes,
            read_local_asset,
            fetch_remote_asset,
            load_recovery_draft,
            save_recovery_draft,
            take_initial_open_files,
        ])
        .build(tauri::generate_context!())
        .expect("构建 StratBoard Lite 桌面端失败");

    app.run(|_app_handle, _event| {
        // macOS 通过 RunEvent::Opened 接收双击 .xivstrat.json 的文件 URL。
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if let tauri::RunEvent::Opened { urls } = _event {
            for url in urls {
                if let Ok(path) = url.to_file_path() {
                    push_or_emit_open_file(
                        _app_handle,
                        path.to_string_lossy().into_owned(),
                        true,
                    );
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_local_asset_id_and_blocks_traversal() {
        assert!(is_valid_local_asset_id("local:0123456789abcdef.png"));
        assert!(is_valid_local_asset_id("local:abcdef0123456789.webp"));
        assert!(is_valid_local_asset_id("local:0000000000000000.jpg"));
        assert!(!is_valid_local_asset_id("local:../secret.png"));
        assert!(!is_valid_local_asset_id("local:0123456789ABCDEF.png"));
        assert!(!is_valid_local_asset_id("local:0123456789abcdef.svg"));
        assert!(!is_valid_local_asset_id("arenas/m5s.webp"));
    }

    #[test]
    fn normalizes_supported_image_extensions() {
        assert_eq!(normalize_image_ext("map.PNG"), Some("png"));
        assert_eq!(normalize_image_ext("image/webp"), Some("webp"));
        assert_eq!(normalize_image_ext("arena.jpeg"), Some("jpg"));
        assert_eq!(normalize_image_ext("icon.gif"), None);
    }

    #[test]
    fn builds_deterministic_asset_id() {
        let id1 = build_local_asset_id(b"stratboard", "png");
        let id2 = build_local_asset_id(b"stratboard", "png");
        assert_eq!(id1, id2);
        assert!(is_valid_local_asset_id(&id1));
        assert!(id1.len() <= 120);
    }

    #[test]
    fn filters_scene_file_args() {
        assert!(is_scene_file_arg("C:\\Users\\a\\demo.xivstrat.json"));
        assert!(is_scene_file_arg("/Users/a/demo.json"));
        assert!(!is_scene_file_arg("--flag.json"));
        assert!(!is_scene_file_arg("/Users/a/image.png"));
    }
}
