import { Router } from "express";
import * as userController from "../controllers/user.controller";
import {
  createLoginLimiter,
  createSignupLimiter,
} from "../middleware/rateLimit";

export function createAuthRouter(): Router {
  const router = Router();
  router.post("/login", createLoginLimiter(), userController.login);
  router.post("/signup", createSignupLimiter(), userController.signup);
  return router;
}

export default createAuthRouter;
