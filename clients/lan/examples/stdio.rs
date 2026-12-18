//! Test-only process bridge used by the two-player LAN integration test.
use backrooms_lan::{Event, Lan};
use serde_json::{json, Value};
use std::io::{self, BufRead, Write};
use std::sync::Arc;

fn reply(value: Value) {
    let _ = writeln!(io::stdout().lock(), "{value}");
}

#[tokio::main]
async fn main() {
    let lan = Lan::default();
    let emit = Arc::new(|event: Event| reply(json!({ "event": event })));
    for line in io::stdin().lock().lines().map_while(Result::ok) {
        let Ok(call) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        let args = &call["args"];
        let result = match call["command"].as_str() {
            Some("native_lan_host") => lan
                .host(args["port"].as_u64().unwrap_or(0) as u16, emit.clone())
                .map(|x| json!(x)),
            Some("native_lan_join") => lan
                .join(
                    args["address"].as_str().unwrap_or_default(),
                    args["invitation"].as_str().unwrap_or_default(),
                    emit.clone(),
                )
                .await
                .map(|x| json!(x)),
            Some("native_lan_send") => lan
                .send(args["peer"].as_str(), &args["data"])
                .map(|_| Value::Null),
            Some("native_lan_close") => {
                lan.close();
                Ok(Value::Null)
            }
            _ => Err("Unsupported test command".into()),
        };
        match result {
            Ok(value) => reply(json!({ "id": call["id"], "value": value })),
            Err(error) => reply(json!({ "id": call["id"], "error": error })),
        }
    }
    lan.close();
}
