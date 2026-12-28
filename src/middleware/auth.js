import { adminAuth } from "../lib/firebase-admin.js";
const requireAuth = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Unauthorized: Missing authorization token" });
  }
  const token = authHeader.split("Bearer ")[1]?.trim();
  if (!token) {
    return res.status(401).json({ error: "Unauthorized: Empty token" });
  }
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    if (!decodedToken.uid) {
      return res.status(401).json({ error: "Unauthorized: Session has no user identifier" });
    }
    decodedToken.userKey = decodedToken.uid;
    req.user = decodedToken;
    next();
  } catch (error) {
    console.error("Auth middleware unexpected error:", error);
    return res.status(401).json({ error: "Unauthorized: Invalid token session. Please sign in again." });
  }
};
const attachOptionalAuth = async (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return next();
  }
  const token = authHeader.split("Bearer ")[1]?.trim();
  if (!token) return next();
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    if (decodedToken.uid) {
      decodedToken.userKey = decodedToken.uid;
      req.user = decodedToken;
    }
  } catch {
  }
  return next();
};
export {
  attachOptionalAuth,
  requireAuth
};
