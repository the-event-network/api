import jwt from "jsonwebtoken";
import dotenv from "dotenv";
dotenv.config();

const secretValue = process.env.JWT_SECRET;
if (!secretValue)
  throw new Error("JWT_SECRET environment variable is required");
const secret: string = secretValue;

export interface TokenPayload {
  sub: string;
  username: string;
  country?: string;
}

export interface TokenUser {
  _id: string;
  username: string;
  country?: string;
}

export function generateToken(user: TokenUser): string {
  const payload: TokenPayload = {
    sub: String(user._id),
    username: user.username,
  };
  if (user.country) payload.country = user.country;
  return jwt.sign(payload, secret, { expiresIn: "2h" });
}

export function verifyToken(token: string): TokenPayload | null {
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, secret);
    if (typeof decoded === "string") return null;
    if (typeof decoded.sub !== "string" || decoded.sub === "") return null;
    if (typeof decoded.username !== "string" || decoded.username === "") {
      return null;
    }
    const payload: TokenPayload = {
      sub: decoded.sub,
      username: decoded.username,
    };
    if (typeof decoded.country === "string" && decoded.country !== "") {
      payload.country = decoded.country;
    }
    return payload;
  } catch (err) {
    return null;
  }
}

export function validateToken(token?: string): TokenPayload | null {
  if (!token) return null;
  return verifyToken(token);
}
