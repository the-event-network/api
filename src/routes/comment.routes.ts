import { Router } from "express";
import * as commentController from "../controllers/comment.controller";
import validateUser from "../middleware/auth";

export function createCommentRouter(): Router {
  const router = Router();
  router.post("/:id", validateUser, commentController.addComment);
  return router;
}

export default createCommentRouter;
