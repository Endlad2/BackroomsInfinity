// Test-only worker: each game client talks to its own Rust LAN process.
import { parentPort, workerData } from "node:worker_threads";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { NativeLobby } from "../game/network/native.js";

const rust = spawn(workerData.bin, [], { stdio: ["pipe", "pipe", "inherit"] });
const pending = new Map(), subscriptions = new Set();
let next = 0;
const reject = error => {
  for (const { reject } of pending.values()) reject(error);
  pending.clear();
};
rust.on("error", reject);
rust.on("exit", code => reject(new Error(`native test bridge exited: ${code}`)));
createInterface({ input: rust.stdout }).on("line", line => {
  const result = JSON.parse(line);
  if (result.event) {
    for (const callback of subscriptions) callback({ payload: result.event });
    return;
  }
  const done = pending.get(result.id);
  pending.delete(result.id);
  if (result.error) done?.reject(new Error(result.error));
  else done?.resolve(result.value);
});
globalThis.__TAURI__ = {
  core: { invoke(command, args) {
    return new Promise((resolve, reject) => {
      const id = ++next;
      pending.set(id, { resolve, reject });
      rust.stdin.write(JSON.stringify({ id, command, args }) + "\n");
    });
  }},
  event: { async listen(name, callback) {
    if (name !== "bi:lan") throw new Error("Unexpected bridge subscription");
    subscriptions.add(callback);
    return () => subscriptions.delete(callback);
  }},
};
const lobby = new NativeLobby();
for (const name of ["lobby", "chat", "start", "players", "action", "close"]) {
  lobby.addEventListener(name, e => parentPort.postMessage({ event: name, detail: e.detail }));
}
parentPort.on("message", async ({ id, method, args }) => {
  try {
    if (method === "shutdown") {
      lobby.close();
      rust.stdin.end();
      parentPort.postMessage({ id, result: true });
      parentPort.close();
      return;
    }
    const result = await lobby[method](...args);
    parentPort.postMessage({ id, result });
  } catch (e) {
    parentPort.postMessage({ id, error: e?.message ?? String(e) });
  }
});
