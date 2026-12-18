use backrooms_lan::{Event, HostInfo, Lan};
use serde::Serialize;
use serde_json::Value;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};

mod storage;

#[derive(Serialize)]
struct Capabilities {
    lan: bool,
    folder_picker: bool,
    native_keys: bool,
}

#[tauri::command]
fn native_capabilities() -> Capabilities {
    Capabilities {
        lan: true,
        folder_picker: cfg!(desktop),
        native_keys: cfg!(desktop),
    }
}

fn lan_emit(app: AppHandle) -> Arc<dyn Fn(Event) + Send + Sync> {
    Arc::new(move |event| {
        let _ = app.emit_to("main", "bi:lan", event);
    })
}

#[tauri::command]
async fn native_lan_host(
    app: AppHandle,
    lan: State<'_, Lan>,
    port: u16,
) -> Result<HostInfo, String> {
    lan.host(port, lan_emit(app))
}

#[tauri::command]
async fn native_lan_join(
    app: AppHandle,
    lan: State<'_, Lan>,
    address: String,
    invitation: String,
) -> Result<String, String> {
    lan.join(&address, invitation.trim(), lan_emit(app)).await
}

#[tauri::command]
fn native_lan_send(lan: State<'_, Lan>, peer: Option<String>, data: Value) -> Result<(), String> {
    lan.send(peer.as_deref(), &data)
}

#[tauri::command]
fn native_lan_close(lan: State<'_, Lan>) {
    lan.close();
}

#[tauri::command]
fn native_quit(app: AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    {
        app.exit(0);
        Ok(())
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        Err("Close the app using the system controls.".into())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .manage(Lan::default())
        .manage(storage::SelectedFolder::default())
        .setup(|app| {
            let folders = app.state::<storage::SelectedFolder>();
            if let Ok(path) = app.path().app_data_dir() {
                folders.restore(&path);
            }
            let config = app
                .config()
                .app
                .windows
                .first()
                .ok_or("Missing game window config")?;
            tauri::WebviewWindowBuilder::from_config(app.handle(), config)?
                .on_navigation(|url| {
                    let allowed_app = matches!(
                        (url.scheme(), url.host_str()),
                        ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost"))
                    ) && url.port().is_none()
                        && url.username().is_empty()
                        && url.password().is_none();
                    let local_dev = cfg!(dev)
                        && url.scheme() == "http"
                        && url.host_str() == Some("localhost")
                        && url.port() == Some(5173);
                    allowed_app || local_dev
                })
                .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
                .build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            native_capabilities,
            native_lan_host,
            native_lan_join,
            native_lan_send,
            native_lan_close,
            native_quit,
            storage::native_folder,
            storage::native_choose_folder,
            storage::native_storage,
        ]);
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_dialog::init());

    builder
        .run(tauri::generate_context!())
        .expect("Backrooms Infinity native client failed to start");
}
