/** The sole bridge between the shared game and its native shell. No native dependency is loaded on the web. */
function api() {
  const tauri = globalThis.__TAURI__;
  return typeof tauri?.core?.invoke === "function" ? tauri : null;
}

function invoke(command, args) {
  const tauri = api();
  if (!tauri) return Promise.reject(new Error("Native Backrooms Infinity API is unavailable."));
  return tauri.core.invoke(command, args);
}

export const isNative = () => api() !== null;
export const nativeCapabilities = () => isNative()
  ? invoke("native_capabilities")
  : Promise.resolve({ lan: false, folder_picker: false, native_keys: false });
export const lanHost = ({ port = 0 } = {}) => invoke("native_lan_host", { port });
export const lanJoin = async ({ address, invitation } = {}) => ({ peer: await invoke("native_lan_join", { address, invitation }) });
export const lanSend = ({ peer = null, data } = {}) => invoke("native_lan_send", { peer, data });
export const lanClose = () => invoke("native_lan_close");
export const quitNative = () => invoke("native_quit");
export async function lanSubscribe(handler) {
  if (typeof handler !== "function") throw new TypeError("LAN event handler missing.");
  const tauri = api();
  if (!tauri) throw new Error("LAN requires the native client.");
  return tauri.event.listen("bi:lan", ({ payload }) => handler(payload));
}

const MAX_FILE = 32 * 1024 * 1024;

function byteString(bytes) {
  let raw = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(raw);
}
function decodeBytes(encoded) {
  return Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
}
async function storage(id, op, path, extra = {}) {
  try {
    return await invoke("native_storage", { request: { folder_id: id, op, path, ...extra } });
  } catch (e) {
    if (e === "NotFoundError" || e === "TypeMismatchError") throw new DOMException(e, e);
    throw new Error(typeof e === "string" ? e : e?.message || "Ошибка доступа к файлу");
  }
}

function fileHandle(id, path, name) {
  return Object.freeze({
    kind: "file", name,
    async getFile() {
      const encoded = await storage(id, "read", path);
      return new File([decodeBytes(encoded)], name);
    },
    async createWritable({ keepExistingData = false } = {}) {
      let bytes = keepExistingData ? decodeBytes(await storage(id, "read", path)) : new Uint8Array(0);
      let closed = false;
      let offset = 0;
      const active = () => { if (closed) throw new DOMException("Stream closed", "InvalidStateError"); };
      return {
        async write(data) {
          active();
          let chunk;
          if (typeof data === "string") chunk = new TextEncoder().encode(data);
          else if (data instanceof Blob) chunk = new Uint8Array(await data.arrayBuffer());
          else if (data instanceof ArrayBuffer) chunk = new Uint8Array(data);
          else if (ArrayBuffer.isView(data)) chunk = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
          else throw new TypeError("Expected text, Blob or bytes.");
          const len = Math.max(bytes.length, offset + chunk.length);
          if (len > MAX_FILE) throw new DOMException("Save file too large", "QuotaExceededError");
          if (bytes.length < len) {
            const next = new Uint8Array(len);
            next.set(bytes);
            bytes = next;
          }
          bytes.set(chunk, offset);
          offset += chunk.length;
        },
        async close() {
          active();
          closed = true;
          await storage(id, "write", path, { bytes: byteString(bytes) });
          bytes = new Uint8Array(0);
        },
        async abort() {
          closed = true;
          bytes = new Uint8Array(0);
        },
      };
    },
  });
}

function directoryHandle(id, path, name) {
  return Object.freeze({
    kind: "directory", name,
    async queryPermission() { return "granted"; },
    async requestPermission() { return "granted"; },
    async getDirectoryHandle(child, { create = false } = {}) {
      const next = [...path, child];
      await storage(id, "dir", next, { create });
      return directoryHandle(id, next, child);
    },
    async getFileHandle(child, { create = false } = {}) {
      const next = [...path, child];
      await storage(id, "file", next, { create });
      return fileHandle(id, next, child);
    },
    async *values() {
      for (const { kind, name: child } of await storage(id, "list", path)) {
        const next = [...path, child];
        yield kind === "file" ? fileHandle(id, next, child) : directoryHandle(id, next, child);
      }
    },
    async *entries() {
      for await (const child of this.values()) yield [child.name, child];
    },
    async removeEntry(child, { recursive = false } = {}) {
      const next = [...path, child];
      if (recursive) {
        try {
          const sub = await this.getDirectoryHandle(child);
          for await (const entry of sub.values()) await sub.removeEntry(entry.name, { recursive: true });
        } catch (e) {
          if (e.name !== "TypeMismatchError") throw e;
        }
      }
      await storage(id, "remove", next);
    },
  });
}

async function folder(command) {
  if (!isNative()) return null;
  const chosen = await invoke(command);
  return chosen ? directoryHandle(chosen.id, [], chosen.name) : null;
}

export const chooseSaveDirectory = () => folder("native_choose_folder");
export const currentSaveDirectory = () => folder("native_folder");
