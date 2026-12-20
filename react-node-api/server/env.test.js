import assert from "node:assert/strict";
import { test } from "node:test";
import { positiveInt } from "./env.js";

test("an unset or empty PORT takes the default", () => {
  assert.equal(positiveInt("PORT", 3000, { max: 65535, env: {} }), 3000);
  assert.equal(positiveInt("PORT", 3000, { max: 65535, env: { PORT: "" } }), 3000);
  assert.equal(positiveInt("PORT", 3000, { max: 65535, env: { PORT: " " } }), 3000);
});

test("a set PORT is read", () => {
  assert.equal(positiveInt("PORT", 3000, { max: 65535, env: { PORT: "8080" } }), 8080);
});

test("a wrong PORT stops the start with its name", () => {
  for (const value of ["http", "0", "-1", "80.5", "70000"]) {
    assert.throws(() => positiveInt("PORT", 3000, { max: 65535, env: { PORT: value } }), /PORT/, value);
  }
});
