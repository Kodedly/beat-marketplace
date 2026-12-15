import express from "express";
import pool from "../db.js";
import { requireAuth, requireRole } from "../middleware/auth.js";

const router = express.Router();

const MAX_DB_INT = 2_147_483_647;
const MAX_ITEMS_PER_ORDER = 20;

// A problem with the cart itself (not a crash): carries the HTTP status to send back
class CheckoutError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parseId(value) {
  if (!/^\d+$/.test(value)) return null;
  const id = Number.parseInt(value, 10);
  return id <= MAX_DB_INT ? id : null;
}

// Accepts an array of 1-20 positive whole numbers; duplicates are merged
function parseBeatIds(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_ITEMS_PER_ORDER) {
    return null;
  }
  const valid = value.every((id) => Number.isInteger(id) && id > 0 && id <= MAX_DB_INT);
  return valid ? [...new Set(value)] : null;
}

async function loadItems(orderIds) {
  const result = await pool.query(
    `SELECT order_id AS "orderId", beat_id AS "beatId", title, price_kobo AS "priceKobo"
     FROM order_items
     WHERE order_id = ANY($1::int[])
     ORDER BY id`,
    [orderIds]
  );
  return result.rows;
}

function withItems(orders, items) {
  return orders.map((order) => ({
    ...order,
    items: items
      .filter((item) => item.orderId === order.id)
      .map(({ orderId, ...item }) => item),
  }));
}

// POST /api/orders - mock checkout. The body is { "beatIds": [1, 2, 3] } and nothing else is trusted.
router.post("/", requireAuth, async (req, res) => {
  const ids = parseBeatIds(req.body?.beatIds);
  if (!ids) {
    return res.status(400).json({ message: "beatIds must be a list of 1-20 beat ids" });
  }

  // A transaction needs ONE dedicated connection, so we borrow it from the pool
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Lock this buyer's row. If the same buyer checks out twice at the same moment,
    // the second request waits here, so the "already owned" check below can't be raced.
    await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [req.user.id]);

    // Real titles, prices, and owners come from the database, never from the client
    const found = await client.query(
      "SELECT id, title, price_kobo, producer_id FROM beats WHERE id = ANY($1::int[])",
      [ids]
    );
    if (found.rows.length !== ids.length) {
      throw new CheckoutError(404, "One or more beats are no longer available");
    }

    if (found.rows.some((beat) => beat.producer_id === req.user.id)) {
      throw new CheckoutError(400, "You can't buy your own beats");
    }

    const owned = await client.query(
      `SELECT DISTINCT oi.title
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.buyer_id = $1 AND oi.beat_id = ANY($2::int[])`,
      [req.user.id, ids]
    );
    if (owned.rows.length > 0) {
      const titles = owned.rows.map((row) => row.title).join(", ");
      throw new CheckoutError(409, `You already own: ${titles}`);
    }

    // Keep the cart's order, and calculate the total on the server
    const byId = new Map(found.rows.map((beat) => [beat.id, beat]));
    const beats = ids.map((id) => byId.get(id));
    const totalKobo = beats.reduce((sum, beat) => sum + beat.price_kobo, 0);

    const orderResult = await client.query(
      `INSERT INTO orders (buyer_id, total_kobo)
       VALUES ($1, $2)
       RETURNING id, created_at AS "createdAt"`,
      [req.user.id, totalKobo]
    );
    const order = orderResult.rows[0];

    for (const beat of beats) {
      await client.query(
        `INSERT INTO order_items (order_id, beat_id, title, price_kobo, producer_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [order.id, beat.id, beat.title, beat.price_kobo, beat.producer_id]
      );
    }

    await client.query("COMMIT");

    res.status(201).json({
      order: {
        id: order.id,
        totalKobo,
        createdAt: order.createdAt,
        items: beats.map((beat) => ({
          beatId: beat.id,
          title: beat.title,
          priceKobo: beat.price_kobo,
        })),
      },
    });
  } catch (err) {
    // Undo everything this checkout did, whatever went wrong
    await client.query("ROLLBACK");
    if (err instanceof CheckoutError) {
      return res.status(err.status).json({ message: err.message });
    }
    throw err; // unexpected problem: the app's error handler sends a 500
  } finally {
    client.release(); // always hand the connection back to the pool
  }
});

// GET /api/orders - my purchases (newest first)
router.get("/", requireAuth, async (req, res) => {
  const orders = await pool.query(
    `SELECT id, total_kobo AS "totalKobo", created_at AS "createdAt"
     FROM orders
     WHERE buyer_id = $1
     ORDER BY created_at DESC, id DESC
     LIMIT 50`,
    [req.user.id]
  );

  const items = await loadItems(orders.rows.map((order) => order.id));
  res.json({ orders: withItems(orders.rows, items) });
});

// GET /api/orders/sales - a producer's sales. Defined BEFORE "/:id" so "sales" isn't read as an id.
router.get("/sales", requireAuth, requireRole("producer"), async (req, res) => {
  const sales = await pool.query(
    `SELECT oi.id,
            oi.order_id AS "orderId",
            oi.beat_id AS "beatId",
            oi.title,
            oi.price_kobo AS "priceKobo",
            o.created_at AS "purchasedAt",
            u.username AS "buyerName"
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     JOIN users u ON u.id = o.buyer_id
     WHERE oi.producer_id = $1
     ORDER BY o.created_at DESC, oi.id DESC
     LIMIT 100`,
    [req.user.id]
  );

  const total = await pool.query(
    "SELECT COALESCE(SUM(price_kobo), 0)::int AS total FROM order_items WHERE producer_id = $1",
    [req.user.id]
  );

  res.json({ sales: sales.rows, totalKobo: total.rows[0].total });
});

// GET /api/orders/:id - only the buyer can see an order
router.get("/:id", requireAuth, async (req, res) => {
  const id = parseId(req.params.id);
  if (id === null) return res.status(400).json({ message: "Invalid order id" });

  // Someone else's order looks exactly like a missing one (404), so ids can't be probed
  const result = await pool.query(
    `SELECT id, total_kobo AS "totalKobo", created_at AS "createdAt"
     FROM orders
     WHERE id = $1 AND buyer_id = $2`,
    [id, req.user.id]
  );
  if (result.rows.length === 0) {
    return res.status(404).json({ message: "Order not found" });
  }

  const items = await loadItems([id]);
  res.json({ order: withItems(result.rows, items)[0] });
});

export default router;