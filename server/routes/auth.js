import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import pool from "../db.js";
import { requireAuth } from "../middleware/auth.js";

const router = express.Router();

const ROLES = ["buyer", "producer"];
const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,30}$/;

// A real hash to compare against when the username doesn't exist, so a login
// attempt takes about the same time whether or not the account exists
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

function createToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

// POST /api/auth/register
router.post("/register", async (req, res) => {
  try {
    const { username, password, role } = req.body ?? {};

    if (typeof username !== "string" || !USERNAME_PATTERN.test(username)) {
      return res
        .status(400)
        .json({ message: "Username must be 3-30 letters, numbers, or underscores" });
    }
    // bcrypt only uses the first 72 bytes of a password, so we cap the length
    if (typeof password !== "string" || password.length < 8 || password.length > 72) {
      return res.status(400).json({ message: "Password must be 8-72 characters" });
    }
    // Only these two roles can ever be chosen; "admin" is rejected here
    // (and again by the CHECK constraint in the database)
    if (!ROLES.includes(role)) {
      return res.status(400).json({ message: "Role must be buyer or producer" });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const result = await pool.query(
      `INSERT INTO users (username, password_hash, role)
       VALUES ($1, $2, $3)
       RETURNING id, username, role`,
      [username, passwordHash, role]
    );

    const user = result.rows[0];
    res.status(201).json({ token: createToken(user), user });
  } catch (err) {
    // 23505 = unique violation: the username is taken (case-insensitively)
    if (err.code === "23505") {
      return res.status(409).json({ message: "Username already taken" });
    }
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// POST /api/auth/login
router.post("/login", async (req, res) => {
  try {
    const { username, password } = req.body ?? {};

    if (typeof username !== "string" || typeof password !== "string") {
      return res.status(400).json({ message: "Username and password are required" });
    }

    const result = await pool.query(
      `SELECT id, username, role, password_hash
       FROM users
       WHERE lower(username) = lower($1)`,
      [username]
    );
    const user = result.rows[0];

    const valid = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);

    // Same message for "no such user" and "wrong password"
    if (!user || !valid) {
      return res.status(401).json({ message: "Invalid username or password" });
    }

    res.json({
      token: createToken(user),
      user: { id: user.id, username: user.username, role: user.role },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// GET /api/auth/me - who am I? (any logged-in user)
router.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

export default router;