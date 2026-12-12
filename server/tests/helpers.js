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