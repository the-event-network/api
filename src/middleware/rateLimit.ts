import { Request, Response } from "express";
import { rateLimit, ipKeyGenerator } from "express-rate-limit";

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

function clientIp(req: Request): string {
  return ipKeyGenerator(req.ip ?? "");
}

function normalizedUsername(req: Request): string {
  const body: unknown = req.body;
  if (typeof body !== "object" || body === null) return "";
  const record = body as Record<string, unknown>;
  const username = record.username;
  return typeof username === "string" ? username.trim().toLowerCase() : "";
}

function jsonLimitMessage(message: string) {
  return (_req: Request, res: Response): void => {
    res.status(429).json({ message });
  };
}

export function createLoginLimiter() {
  return rateLimit({
    windowMs: FIFTEEN_MINUTES,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: Request) =>
      `${clientIp(req)}:${normalizedUsername(req)}`,
    handler: jsonLimitMessage(
      "Too many login attempts, please try again later",
    ),
  });
}

export function createSignupLimiter() {
  return rateLimit({
    windowMs: ONE_HOUR,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: Request) => clientIp(req),
    handler: jsonLimitMessage(
      "Too many signup attempts, please try again later",
    ),
  });
}

export function createApiLimiter() {
  return rateLimit({
    windowMs: FIFTEEN_MINUTES,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req: Request) => clientIp(req),
    handler: jsonLimitMessage("Too many requests, please try again later"),
  });
}
