import assert from "node:assert/strict";
import { test } from "node:test";
import { positiveInt } from "./env.mjs";

test("an unset or empty variable takes the default", () => {
  assert.equal(positiveInt("DATABASE_POOL_SIZE", 5, { env: {} }), 5);
  assert.equal(positiveInt("DATABASE_POOL_SIZE", 5, { env: { DATABASE_POOL_SIZE: "" } }), 5);
  assert.equal(positiveInt("DATABASE_POOL_SIZE", 5, { env: { DATABASE_POOL_SIZE: "  " } }), 5);
});

test("a set value is read", () => {
  assert.equal(positiveInt("DATABASE_POOL_SIZE", 5, { env: { DATABASE_POOL_SIZE: " 12 " } }), 12);
});

test("a wrong value stops the start with the variable's name", () => {
  for (const value of ["ten", "0", "-1", "2.5", "1e3"]) {
    assert.throws(() => positiveInt("DATABASE_POOL_SIZE", 5, { env: { DATABASE_POOL_SIZE: value } }), /DATABASE_POOL_SIZE/, value);
  }
  assert.throws(() => positiveInt("PORT", 3000, { max: 65535, env: { PORT: "70000" } }), /PORT/);
});
