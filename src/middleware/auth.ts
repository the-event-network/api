import { Response, NextFunction, Request } from "express";
import { Types } from "mongoose";
import { verifyToken } from "../config/tokens";
import { User } from "../models";
import AuthUser from "../interfaces/AuthUser";

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader) return null;
  const [scheme, token] = authHeader.split(" ");
  if (scheme !== "Bearer" || !token) return null;
  return token.trim() || null;
}

async function resolveAuthUser(req: Request): Promise<AuthUser | null> {
  const token = extractToken(req);
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload) return null;
  if (!Types.ObjectId.isValid(payload.sub)) return null;
  const user = await User.findById(payload.sub).select(
    "_id username country disabled",
  );
  if (!user || user.disabled) return null;
  const authUser: AuthUser = {
    _id: String(user._id),
    username: user.username,
  };
  if (user.country) authUser.country = user.country;
  return authUser;
}

function validateUser(req: Request, res: Response, next: NextFunction) {
  resolveAuthUser(req)
    .then((user) => {
      if (!user) {
        res.status(401).json({ message: "Unauthorized" });
        return;
      }
      req.user = user;
      next();
    })
    .catch(next);
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction) {
  resolveAuthUser(req)
    .then((user) => {
      if (user) req.user = user;
      next();
    })
    .catch(next);
}

export default validateUser;
