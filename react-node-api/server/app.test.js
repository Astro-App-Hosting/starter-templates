import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "./app.js";

async function withServer(run) {
  const server = createApp({ secret: "a-test-secret-of-some-length" }).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(base);
  } finally {
    server.close();
  }
}

test("answers the health check", async () => {
  await withServer(async (base) => {
    const response = await fetch(`${base}/api/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok" });
  });
});

test("adds and lists notes, and refuses empty ones", async () => {
  await withServer(async (base) => {
    const post = (body) =>
      fetch(`${base}/api/notes`, { method: "POST", headers: { "Content-Type": "application/json" }, body });
    assert.equal((await post(JSON.stringify({ text: " " }))).status, 400);
    const added = await post(JSON.stringify({ text: "hello" }));
    assert.equal(added.status, 201);
    const { notes } = await (await fetch(`${base}/api/notes`)).json();
    assert.equal(notes.length, 1);
    assert.equal(notes[0].text, "hello");
  });
});

test("refuses to start without a secret", () => {
  assert.throws(() => createApp({ secret: "" }), /API_SECRET/);
});
