import express from "express";
import pool from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = express.Router();

const MAX_PRICE_KOBO = 100_000_000; // N1,000,000
const MAX_DB_INT = 2_147_483_647;

// One place that defines how a beat looks in API responses
const BEAT_COLUMNS = `
  b.id,
  b.title,
  b.genre,
  b.bpm,
  b.price_kobo AS "priceKobo",
  b.description,
  b.preview_url AS "previewUrl",
  b.created_at AS "createdAt",
  u.id AS "producerId",
  u.username AS "producerName"`;

const BEAT_FROM = "FROM beats b JOIN users u ON u.id = b.producer_id";

// Sort options live here; user input is never placed into the SQL text
const SORTS = {
  newest: "b.created_at DESC, b.id DESC",
  price_asc: "b.price_kobo ASC, b.id DESC",
  price_desc: "b.price_kobo DESC, b.id DESC",
};

function parseId(value) {
  if (!/^\d+$/.test(value)) return null;
  const id = Number.parseInt(value, 10);
  return id <= MAX_DB_INT ? id : null;
}

function parseOptionalInt(value, name) {
  if (value === undefined || value === "") return { value: null };
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    return { error: `${name} must be a whole number` };
  }
  return { value: Number.parseInt(value, 10) };
}

function isHttpUrl(value) {
  if (typeof value !== "string" || value.length > 500) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function validateBeat(body) {
  const { title, genre, bpm, priceKobo, description = "", previewUrl } = body ?? {};

  if (typeof title !== "string" || title.trim().length < 1 || title.trim().length > 100) {
    return { error: "Title must be 1-100 characters" };
  }
  if (typeof genre !== "string" || genre.trim().length < 1 || genre.trim().length > 40) {
    return { error: "Genre must be 1-40 characters" };
  }
  if (!Number.isInteger(bpm) || bpm < 40 || bpm > 300) {
    return { error: "BPM must be a whole number from 40 to 300" };
  }
  if (!Number.isInteger(priceKobo) || priceKobo < 0 || priceKobo > MAX_PRICE_KOBO) {
    return { error: "Price must be a whole number of kobo, from 0 to 100000000" };
  }
  if (typeof description !== "string" || description.length > 2000) {
    return { error: "Description must be at most 2000 characters" };
  }
  if (!isHttpUrl(previewUrl)) {
    return { error: "Preview URL must be a valid http or https link" };
  }

  return {
    data: {
      title: title.trim(),
      genre: genre.trim(),
      bpm,
      priceKobo,
      description: description.trim(),
      previewUrl: previewUrl.trim(),
    },
  };
}

async function findBeat(id) {
  const result = await pool.query(`SELECT ${BEAT_COLUMNS} ${BEAT_FROM} WHERE b.id = $1`, [id]);
  return result.rows[0] ?? null;
}

// Called when an update or delete changed nothing: was the beat missing, or not yours?
async function notFoundOrForbidden(res, id) {
  const exists = await pool.query("SELECT 1 FROM beats WHERE id = $1", [id]);
  if (exists.rowCount === 0) {
    return res.status(404).json({ message: "Beat not found" });
  }
  return res.status(403).json({ message: "You can only change your own beats" });
}

// GET /api/beats - public browse with filters, sorting, and pagination
router.get("/", async (req, res) => {
  const { genre, q, sort } = req.query;
  for (const [name, value] of Object.entries({ genre, q, sort })) {
    if (value !== undefined && typeof value !== "string") {
      return res.status(400).json({ message: `${name} must be a single value` });
    }
  }

  const numbers = {};
  for (const name of ["minBpm", "maxBpm", "maxPrice", "page", "limit"]) {
    const parsed = parseOptionalInt(req.query[name], name);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    numbers[name] = parsed.value;
  }

  const sortKey = sort || "newest";
  if (!Object.hasOwn(SORTS, sortKey)) {
    return res.status(400).json({ message: "sort must be newest, price_asc, or price_desc" });
  }

  const limit = Math.min(Math.max(numbers.limit ?? 12, 1), 50);
  const page = Math.max(numbers.page ?? 1, 1);
  const offset = (page - 1) * limit;

  // Build the WHERE clause with numbered placeholders ($1, $2, ...)
  const conditions = [];
  const values = [];
  const addFilter = (sql, value) => {
    values.push(value);
    conditions.push(sql.replace("?", `$${values.length}`));
  };

  if (genre) addFilter("lower(b.genre) = lower(?)", genre.trim());
  if (q) addFilter("b.title ILIKE ?", `%${q.trim().replace(/[\\%_]/g, "\\$&")}%`);
  if (numbers.minBpm !== null) addFilter("b.bpm >= ?", numbers.minBpm);
  if (numbers.maxBpm !== null) addFilter("b.bpm <= ?", numbers.maxBpm);
  if (numbers.maxPrice !== null) addFilter("b.price_kobo <= ?", numbers.maxPrice);

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  const count = await pool.query(`SELECT COUNT(*)::int AS total FROM beats b ${where}`, values);
  const total = count.rows[0].total;

  const result = await pool.query(
    `SELECT ${BEAT_COLUMNS} ${BEAT_FROM}
     ${where}
     ORDER BY ${SORTS[sortKey]}
     LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, limit, offset]
  );

  res.json({ beats: result.rows, page, limit, total, totalPages: Math.ceil(total / limit) });
});

// GET /api/beats/mine - the logged-in producer's own beats.
// Must be defined BEFORE "/:id", or "mine" would be treated as an id.
router.get("/mine", requireAuth, requireRole("producer"), async (req, res) => {
  const result = await pool.query(
    `SELECT ${BEAT_COLUMNS} ${BEAT_FROM}
     WHERE b.producer_id = $1
     ORDER BY b.created_at DESC, b.id DESC`,
    [req.user.id]
  );
  res.json({ beats: result.rows });
});

// GET /api/beats/:id - public
router.get("/:id", async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ message: "Invalid beat id" });

  const beat = await findBeat(id);
  if (!beat) return res.status(404).json({ message: "Beat not found" });

  res.json({ beat });
});

// POST /api/beats - producers only; the owner always comes from the token
router.post("/", requireAuth, requireRole("producer"), async (req, res) => {
  const { error, data } = validateBeat(req.body);
  if (error) return res.status(400).json({ message: error });

  const result = await pool.query(
    `INSERT INTO beats (producer_id, title, genre, bpm, price_kobo, description, preview_url)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [req.user.id, data.title, data.genre, data.bpm, data.priceKobo, data.description, data.previewUrl]
  );

  res.status(201).json({ beat: await findBeat(result.rows[0].id) });
});

// PUT /api/beats/:id - owner only
router.put("/:id", requireAuth, requireRole("producer"), async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ message: "Invalid beat id" });

  const { error, data } = validateBeat(req.body);
  if (error) return res.status(400).json({ message: error });

  // Ownership is part of the query: someone else's beat simply matches no rows
  const result = await pool.query(
    `UPDATE beats
     SET title = $1, genre = $2, bpm = $3, price_kobo = $4, description = $5, preview_url = $6
     WHERE id = $7 AND producer_id = $8
     RETURNING id`,
    [data.title, data.genre, data.bpm, data.priceKobo, data.description, data.previewUrl, id, req.user.id]
  );

  if (result.rowCount === 0) return notFoundOrForbidden(res, id);

  res.json({ beat: await findBeat(id) });
});

// DELETE /api/beats/:id - owner only
router.delete("/:id", requireAuth, requireRole("producer"), async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ message: "Invalid beat id" });

  const result = await pool.query("DELETE FROM beats WHERE id = $1 AND producer_id = $2", [
    id,
    req.user.id,
  ]);

  if (result.rowCount === 0) return notFoundOrForbidden(res, id);

  res.status(204).end();
});

export default router;