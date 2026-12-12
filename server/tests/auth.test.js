import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { pool, startServer, makeRequest, uniqueName } from "./helpers.js";

let app;
let request;

const buyer = { username: uniqueName("buyer"), password: "password123", role: "buyer" };
const producer = { username: uniqueName("producer"), password: "password123", role: "producer" };
let buyerToken;
let producerToken;

before(async () => {
  app = await startServer();
  request = makeRequest(app.baseUrl);
});

after(async () => {
  await app.close();
});

test("registers a buyer and a producer without leaking the password", async () => {
  const b = await request("/api/auth/register", { method: "POST", body: buyer });
  assert.equal(b.status, 201);
  assert.equal(b.data.user.role, "buyer");
  assert.ok(b.data.token);
  assert.equal(b.data.user.password_hash, undefined);
  buyerToken = b.data.token;

  const p = await request("/api/auth/register", { method: "POST", body: producer });
  assert.equal(p.status, 201);
  assert.equal(p.data.user.role, "producer");
  producerToken = p.data.token;
});

test("passwords are stored as bcrypt hashes, never as plain text", async () => {
  const result = await pool.query("SELECT password_hash FROM users WHERE username = $1", [
    buyer.username,
  ]);
  const stored = result.rows[0].password_hash;
  assert.notEqual(stored, buyer.password);
  assert.ok(stored.startsWith("$2"));
});

test("cannot register as admin or with a missing role", async () => {
  const admin = await request("/api/auth/register", {
    method: "POST",
    body: { username: uniqueName("sneaky"), password: "password123", role: "admin" },
  });
  assert.equal(admin.status, 400);

  const noRole = await request("/api/auth/register", {
    method: "POST",
    body: { username: uniqueName("norole"), password: "password123" },
  });
  assert.equal(noRole.status, 400);
});

test("rejects weak passwords and invalid usernames", async () => {
  const weak = await request("/api/auth/register", {
    method: "POST",
    body: { username: uniqueName("weak"), password: "short", role: "buyer" },
  });
  assert.equal(weak.status, 400);

  const badName = await request("/api/auth/register", {
    method: "POST",
    body: { username: "bad name!", password: "password123", role: "buyer" },
  });
  assert.equal(badName.status, 400);
});

test("usernames are unique regardless of letter case", async () => {
  const duplicate = await request("/api/auth/register", {
    method: "POST",
    body: { ...buyer, username: buyer.username.toUpperCase() },
  });
  assert.equal(duplicate.status, 409);
});

test("login works, and wrong or unknown credentials get 401", async () => {
  const ok = await request("/api/auth/login", {
    method: "POST",
    body: { username: buyer.username, password: buyer.password },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.role, "buyer");

  const wrong = await request("/api/auth/login", {
    method: "POST",
    body: { username: buyer.username, password: "wrong-password" },
  });
  assert.equal(wrong.status, 401);

  const unknown = await request("/api/auth/login", {
    method: "POST",
    body: { username: uniqueName("ghost"), password: "password123" },
  });
  assert.equal(unknown.status, 401);
  assert.equal(unknown.data.message, wrong.data.message);
});

test("/me needs a valid token and returns the role", async () => {
  assert.equal((await request("/api/auth/me")).status, 401);
  assert.equal((await request("/api/auth/me", { token: "garbage" })).status, 401);

  const me = await request("/api/auth/me", { token: producerToken });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.role, "producer");
});

test("role protection: anonymous gets 401, buyer gets 403, producer gets 200", async () => {
  assert.equal((await request("/api/producer/ping")).status, 401);
  assert.equal((await request("/api/producer/ping", { token: buyerToken })).status, 403);
  assert.equal((await request("/api/producer/ping", { token: producerToken })).status, 200);
});

test("a forged token claiming the producer role is rejected", async () => {
  const forged = jwt.sign({ id: 1, username: "hacker", role: "producer" }, "not-the-real-secret", {
    expiresIn: "1h",
  });
  assert.equal((await request("/api/producer/ping", { token: forged })).status, 401);
});