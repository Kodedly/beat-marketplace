import assert from "node:assert/strict";
process.env.NODE_ENV = "test";
process.env.JWT_SECRET ||= "test-secret-for-tests-only";

// Safety guard: never run against your real development database
if (!/test/i.test(process.env.DATABASE_URL || "")) {
  throw new Error(
    "Refusing to run: set DATABASE_URL to a database with 'test' in its name (for example beatmarket_test)"
  );
}

const { default: app } = await import("../app.js");
const { default: pool } = await import("../db.js");

export { pool };

export async function startServer() {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  return {
    baseUrl: `http://localhost:${server.address().port}`,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await pool.end();
    },
  };
}

export function makeRequest(baseUrl) {
  return async function request(path, { method = "GET", token, body } = {}) {
    const res = await fetch(baseUrl + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
}

// Unique names so repeated runs never collide
export const uniqueName = (prefix) =>
  `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const validBeat = (overrides = {}) => ({
  title: "Lagos Nights",
  genre: "Afrobeats",
  bpm: 102,
  priceKobo: 1500000,
  description: "Smooth Afrobeats instrumental",
  previewUrl: "https://example.com/preview.mp3",
  ...overrides,
});

export async function registerUser(request, prefix, role) {
  const username = uniqueName(prefix);
  const res = await request("/api/auth/register", {
    method: "POST",
    body: { username, password: "password123", role },
  });
  assert.equal(res.status, 201);
  return { username, token: res.data.token, id: res.data.user.id };
}

export async function createBeat(request, user, overrides = {}) {
  const res = await request("/api/beats", {
    method: "POST",
    token: user.token,
    body: validBeat(overrides),
  });
  assert.equal(res.status, 201);
  return res.data.beat;
}