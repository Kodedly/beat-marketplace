CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username VARCHAR(30) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(10) NOT NULL CHECK (role IN ('buyer', 'producer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS beats (
  id SERIAL PRIMARY KEY,
  producer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(100) NOT NULL,
  genre VARCHAR(40) NOT NULL,
  bpm INTEGER NOT NULL CHECK (bpm BETWEEN 40 AND 300),
  price_kobo INTEGER NOT NULL CHECK (price_kobo >= 0),
  description TEXT NOT NULL DEFAULT '',
  preview_url TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_beats_genre ON beats (genre);
CREATE INDEX IF NOT EXISTS idx_beats_producer ON beats (producer_id);
CREATE INDEX IF NOT EXISTS idx_beats_created ON beats (created_at DESC);

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  total_kobo INTEGER NOT NULL CHECK (total_kobo >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders (buyer_id);

CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  beat_id INTEGER REFERENCES beats(id) ON DELETE SET NULL,
  title VARCHAR(100) NOT NULL,
  price_kobo INTEGER NOT NULL CHECK (price_kobo >= 0)
);

CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (order_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users (lower(username));

ALTER TABLE order_items
  ADD COLUMN IF NOT EXISTS producer_id INTEGER REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_order_items_producer ON order_items (producer_id);
CREATE INDEX IF NOT EXISTS idx_order_items_beat ON order_items (beat_id);