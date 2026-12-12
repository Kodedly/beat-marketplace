import jwt from "jsonwebtoken";

// Who are you? Rejects anyone without a valid token (401).
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;

  if (!token) {
    return res.status(401).json({ message: "Not logged in" });
  }

  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ["HS256"] });
    next();
  } catch {
    res.status(401).json({ message: "Invalid or expired token" });
  }
}

// Are you allowed? Use after requireAuth. Rejects the wrong role (403).
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: "Not logged in" });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: "You are not allowed to do that" });
    }
    next();
  };
}