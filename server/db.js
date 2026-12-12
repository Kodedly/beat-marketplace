import "dotenv/config";
import pg from "pg";

const isLocal = /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL || "");

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  // Hosted databases (Neon) need SSL; local ones don't
  ssl: isLocal ? false : { rejectUnauthorized: false },
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 30000,
});

// Without this, an error on an idle connection would crash the whole server
pool.on("error", (err) => {
  console.error("Unexpected database pool error:", err.message);
});

export default pool;