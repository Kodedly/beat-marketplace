import { test, before, after } from "node:test";
import assert from "node:assert/strict";

// Safety guard: never run against your real development database
if (!/test/i.test(process.env.DATABASE_URL || "")) {
  throw new Error(
    "Refusing to run: set DATABASE_URL to a database with 'test' in its name (for example beatmarket_test)"
  );
}

const { default: app } = await import("../app.js");
const { default: pool } = await import("../db.js");

let server;
let baseUrl;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://localhost:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

test("health check reaches the database", async () => {
  const res = await fetch(`${baseUrl}/health`);
  const data = await res.json();
  assert.equal(res.status, 200);
  assert.equal(data.status, "ok");
});

test("all schema tables exist", async () => {
  const result = await pool.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'"
  );
  const names = result.rows.map((r) => r.table_name);
  for (const table of ["users", "beats", "orders", "order_items"]) {
    assert.ok(names.includes(table), `missing table: ${table}`);
  }
});

test("the database refuses an invalid role", async () => {
  await assert.rejects(
    pool.query(
      "INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3)",
      [`bad_role_${Date.now()}`, "x", "admin"]
    ),
    (err) => err.code === "23514" // check_violation
  );
});

test("CORS only allows the configured frontend", async () => {
  const blocked = await fetch(`${baseUrl}/health`, {
    headers: { Origin: "http://evil.example" },
  });
  assert.equal(blocked.headers.get("access-control-allow-origin"), null);

  const allowed = await fetch(`${baseUrl}/health`, {
    headers: { Origin: "http://localhost:5173" },
  });
  assert.equal(allowed.headers.get("access-control-allow-origin"), "http://localhost:5173");
});