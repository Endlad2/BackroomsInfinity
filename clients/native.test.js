import test from "node:test";
import assert from "node:assert/strict";
import { chooseSaveDirectory, currentSaveDirectory, isNative, lanHost, lanJoin, lanSend, lanSubscribe, nativeCapabilities } from "./native.js";

test("public web version exposes no pretend native transport", async () => {
  assert.equal(isNative(), false);
  assert.equal(await currentSaveDirectory(), null);
  assert.deepEqual(await nativeCapabilities(), { lan: false, folder_picker: false, native_keys: false });
  await assert.rejects(() => lanHost(), /unavailable/);
});

test("native adapter sends LAN and folder-scoped requests through IPC", async (t) => {
  const calls = [];
  let receive = null;
  let unsubscribed = false;
  const nativeStore = new Map();
  globalThis.__TAURI__ = {
    core: { async invoke(command, data) {
      calls.push({ command, data });
      if (command === "native_lan_join") return "host";
      if (command === "native_choose_folder" || command === "native_folder") return { name: "Tape One", id: "uuid" };
      if (command === "native_storage") {
        const { folder_id, op, path, bytes } = data.request;
        assert.equal(folder_id, "uuid");
        const key = path.join("/");
        if (op === "write") nativeStore.set(key, bytes);
        if (op === "read") return nativeStore.get(key);
      }
    } },
    event: { async listen(name, fn) {
      assert.equal(name, "bi:lan");
      receive = fn;
      return () => { unsubscribed = true; };
    } },
  };
  t.after(() => { delete globalThis.__TAURI__; });
  assert.equal(isNative(), true);
  await lanHost({ port: 42888 });
  assert.deepEqual(await lanJoin({ address: "192.168.10.11:42888", invitation: "invite" }), { peer: "host" });
  await lanSend({ peer: "host", data: { x: 10 } });
  assert.deepEqual(calls.map(x => x.command), ["native_lan_host", "native_lan_join", "native_lan_send"]);
  const messages = [];
  const unlisten = await lanSubscribe(e => messages.push(e));
  receive({ payload: { type: "message", peer: "host", data: [1, 2, 3] } });
  assert.deepEqual(messages[0].data, [1, 2, 3]);
  unlisten();
  assert.ok(unsubscribed);
  const root = await chooseSaveDirectory();
  assert.equal(root.name, "Tape One");
  const save = await root.getDirectoryHandle("saves", { create: true });
  const file = await save.getFileHandle("alpha.json", { create: true });
  const writer = await file.createWritable();
  await writer.write('{"name":"Запись"}');
  await writer.close();
  assert.equal(await (await file.getFile()).text(), '{"name":"Запись"}');
});
