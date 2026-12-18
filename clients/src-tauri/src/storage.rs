use base64::{engine::general_purpose::STANDARD, Engine};
use cap_std::{
    ambient_authority,
    fs::{Dir, OpenOptions},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

const MARKER: &str = "save-folder.json";
const MAX_BYTES: usize = 32 * 1024 * 1024;

#[derive(Default)]
pub(super) struct SelectedFolder(Mutex<Option<(String, Uuid, Dir)>>);

#[derive(Serialize)]
pub(super) struct FolderInfo {
    name: String,
    id: Uuid,
}

impl SelectedFolder {
    fn open(&self, path: &Path) -> Result<FolderInfo, String> {
        let dir = Dir::open_ambient_dir(path, ambient_authority()).map_err(err)?;
        let name = path
            .file_name()
            .unwrap_or(path.as_os_str())
            .to_string_lossy()
            .into_owned();
        let id = Uuid::new_v4();
        *self.0.lock().unwrap() = Some((name.clone(), id, dir));
        Ok(FolderInfo { name, id })
    }
    pub(super) fn restore(&self, app_data: &Path) {
        #[cfg(desktop)]
        let result = std::fs::read(app_data.join(MARKER))
            .ok()
            .and_then(|bytes| serde_json::from_slice::<PathBuf>(&bytes).ok());
        #[cfg(not(desktop))]
        let result = {
            let private = app_data.join("BackroomsInfinity");
            std::fs::create_dir_all(&private).ok().map(|_| private)
        };
        if let Some(path) = result {
            let _ = self.open(&path);
        }
    }
}

fn err(e: impl std::fmt::Display) -> String {
    format!("Storage: {e}")
}

#[tauri::command]
pub(super) fn native_folder(folder: State<'_, SelectedFolder>) -> Option<FolderInfo> {
    folder
        .0
        .lock()
        .unwrap()
        .as_ref()
        .map(|(name, id, _)| FolderInfo {
            name: name.clone(),
            id: *id,
        })
}

#[tauri::command]
pub(super) async fn native_choose_folder(app: AppHandle) -> Result<Option<FolderInfo>, String> {
    #[cfg(desktop)]
    {
        use tauri_plugin_dialog::DialogExt;
        tauri::async_runtime::spawn_blocking(move || {
            let Some(chosen) = app
                .dialog()
                .file()
                .set_title("Backrooms Infinity — папка данных")
                .blocking_pick_folder()
            else {
                return Ok(None);
            };
            let path = chosen.into_path().map_err(err)?;
            let info = app.state::<SelectedFolder>().open(&path)?;
            let config = app.path().app_data_dir().map_err(err)?;
            std::fs::create_dir_all(&config).map_err(err)?;
            let dir = Dir::open_ambient_dir(&config, ambient_authority()).map_err(err)?;
            atomic_write(
                &dir,
                Path::new(MARKER),
                &serde_json::to_vec(&path).map_err(err)?,
            )?;
            Ok(Some(info))
        })
        .await
        .map_err(err)?
    }
    #[cfg(not(desktop))]
    {
        Ok(native_folder(app.state()))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Request {
    op: String,
    folder_id: Uuid,
    path: Vec<String>,
    #[serde(default)]
    create: bool,
    bytes: Option<String>,
}

fn valid_component(s: &str) -> bool {
    if s.is_empty()
        || s == "."
        || s == ".."
        || s.len() > 160
        || s.ends_with(['.', ' '])
        || s.chars().any(|c| {
            c.is_control() || matches!(c, '/' | '\\' | ':' | '<' | '>' | '"' | '|' | '?' | '*')
        })
    {
        return false;
    }
    let stem = s
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    !(matches!(stem.as_str(), "CON" | "NUL" | "PRN" | "AUX")
        || stem
            .strip_prefix("COM")
            .or_else(|| stem.strip_prefix("LPT"))
            .is_some_and(|n| n.len() == 1 && n.as_bytes()[0].is_ascii_digit()))
}

fn resolve(parts: &[String]) -> Result<PathBuf, String> {
    if parts.len() > 8 || !parts.iter().all(|x| valid_component(x)) {
        return Err("Invalid save path".into());
    }
    Ok(parts.iter().collect())
}

fn io_err(e: std::io::Error) -> String {
    if e.kind() == std::io::ErrorKind::NotFound {
        "NotFoundError".into()
    } else {
        err(e)
    }
}

fn atomic_write(root: &Dir, path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("Invalid save path")?;
    let name = path.file_name().ok_or("Invalid save path")?;
    let dir = if parent.as_os_str().is_empty() {
        root.try_clone()
    } else {
        root.open_dir(parent)
    }
    .map_err(io_err)?;
    let temp = format!(".bi-{}.tmp", Uuid::new_v4().simple());
    let work = (|| {
        let mut file = dir
            .open_with(&temp, OpenOptions::new().write(true).create_new(true))
            .map_err(io_err)?;
        file.write_all(bytes).map_err(io_err)?;
        file.sync_all().map_err(io_err)?;
        drop(file);
        dir.rename(&temp, &dir, name).map_err(io_err)
    })();
    if work.is_err() {
        let _ = dir.remove_file(&temp);
    }
    work
}

fn perform(dir: &Dir, request: Request) -> Result<Value, String> {
    let p = resolve(&request.path)?;
    if request.path.is_empty() && request.op != "list" {
        return Err("The data root cannot be modified".into());
    }
    match request.op.as_str() {
        "dir" => {
            if request.create {
                match dir.create_dir(&p) {
                    Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => {
                        return Err(io_err(e))
                    }
                    _ => {}
                }
            }
            if !dir.metadata(&p).map_err(io_err)?.is_dir() {
                return Err("TypeMismatchError".into());
            }
            dir.open_dir(p).map_err(io_err)?;
            Ok(Value::Null)
        }
        "file" => {
            if request.create {
                dir.open_with(
                    &p,
                    OpenOptions::new().write(true).create(true).truncate(false),
                )
                .map_err(io_err)?;
            }
            if !dir.metadata(p).map_err(io_err)?.is_file() {
                return Err("TypeMismatchError".into());
            }
            Ok(Value::Null)
        }
        "read" => {
            let metadata = dir.metadata(&p).map_err(io_err)?;
            if !metadata.is_file() || metadata.len() > MAX_BYTES as u64 {
                return Err("File type or size denied".into());
            }
            let mut bytes = vec![];
            dir.open(p)
                .map_err(io_err)?
                .take(MAX_BYTES as u64 + 1)
                .read_to_end(&mut bytes)
                .map_err(io_err)?;
            if bytes.len() > MAX_BYTES {
                return Err("File too large".into());
            }
            Ok(json!(STANDARD.encode(bytes)))
        }
        "write" => {
            let text = request.bytes.ok_or("Missing bytes")?;
            if text.len() > (MAX_BYTES.div_ceil(3) * 4) {
                return Err("File too large".into());
            }
            let bytes = STANDARD.decode(text).map_err(err)?;
            if bytes.len() > MAX_BYTES {
                return Err("File too large".into());
            }
            atomic_write(dir, &p, &bytes)?;
            Ok(Value::Null)
        }
        "list" => {
            let target = if p.as_os_str().is_empty() {
                dir.try_clone()
            } else {
                dir.open_dir(p)
            }
            .map_err(io_err)?;
            let mut items = vec![];
            for entry in target.entries().map_err(io_err)?.take(8192) {
                let entry = entry.map_err(io_err)?;
                let name = entry.file_name().to_string_lossy().into_owned();
                if !valid_component(&name) || name.starts_with(".bi-") {
                    continue;
                }
                let kind = entry.file_type().map_err(io_err)?;
                if kind.is_file() || kind.is_dir() {
                    items.push(
                        json!({"name": name, "kind": if kind.is_dir() {"directory"} else {"file"}}),
                    );
                }
            }
            Ok(json!(items))
        }
        "remove" => {
            if dir.symlink_metadata(&p).map_err(io_err)?.is_dir() {
                dir.remove_dir(p).map_err(io_err)?;
            } else {
                dir.remove_file(p).map_err(io_err)?;
            }
            Ok(Value::Null)
        }
        _ => Err("Storage operation not allowed".into()),
    }
}

#[tauri::command]
pub(super) async fn native_storage(app: AppHandle, request: Request) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<SelectedFolder>();
        let dir = {
            let selected = state.0.lock().unwrap();
            let (_, id, dir) = selected.as_ref().ok_or("Select a save folder first")?;
            if *id != request.folder_id {
                return Err("The save folder was switched; reopen the file.".into());
            }
            dir.try_clone().map_err(err)?
        };
        perform(&dir, request)
    })
    .await
    .map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn denies_path_escape_and_reserved_paths() {
        for name in [
            "..", ".", "", "C:", "a/b", "a\\b", "aux.dat", "COM1", "f.", "f ",
        ] {
            assert!(resolve(&[name.into()]).is_err(), "{name}");
        }
        assert!(resolve(&["saves".into(), "a.json".into()]).is_ok());
    }
}
