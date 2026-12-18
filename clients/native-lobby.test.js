import test from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";

const bin = process.env.BI_LAN_TEST_BIN;

function actor() {
  const process = new Worker(new URL("./lan-worker.js", import.meta.url), { workerData: { bin } });
  let next = 0;
  const waiters = new Map(), observed = [];
  process.on("message", ({ id, result, error, event, detail }) => {
    if (event) observed.push({ event, detail });
    else if (waiters.has(id)) {
      const done = waiters.get(id);
      waiters.delete(id);
      if (error) done.reject(new Error(error));
      else done.resolve(result);
    }
  });
  return {
    call(method, ...args) {
      return new Promise((resolve, reject) => {
        waiters.set(++next, { resolve, reject });
        process.postMessage({ id: next, method, args });
      });
    },
    async see(type, matches) {
      for (let i = 0; i < 250; i++) {
        const match = observed.find(({ event, detail }) => event === type && matches(detail));
        if (match) return match.detail;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      throw new Error("Missing " + type);
    },
    async shutdown() {
      try { await this.call("shutdown"); } finally { await process.terminate(); }
    },
  };
}

test("two native lobby adapters join, chat, start, move and disconnect over live QUIC", { skip: !bin, timeout: 18000 }, async () => {
  const host = actor(), guest = actor();
  try {
    const { port, invitation } = await host.call("host", { name: "Host", level: 7 });
    assert.ok(port && invitation.length < 4096);
    await guest.call("join", { name: "Friend", address: "127.0.0.1:" + port, invitation });
    await host.see("lobby", state => state.players.length === 2);
    await guest.call("chat", "связь");
    await host.see("chat", e => e.name === "Friend" && e.text === "связь");
    await guest.call("setReady", true);
    await host.see("lobby", state => state.players.length === 2 && state.players.every(p => p.ready));
    assert.equal(await host.call("start"), true);
    assert.deepEqual(await guest.see("start", e => e.level === 7), { level: 7 });
    await guest.call("move", { x: 2, y: 1, z: 2, yaw: 0, pitch: 0, animation: "walk" });
    await host.see("players", players => players.some(p => p.name === "Friend" && p.x === 2));
    await guest.call("close");
    await host.see("lobby", state => state.started && state.players.length === 1);
  } finally {
    await Promise.all([host.shutdown(), guest.shutdown()]);
  }
});
