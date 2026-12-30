import { Router } from "express";
import createAuthRouter from "./auth.routes";
import createEventRouter from "./event.routes";
import createUserRouter from "./user.routes";
import createCommentRouter from "./comment.routes";
import createFileRouter from "./file.routes";
import createCategoryRouter from "./category.routes";
import createGeoRouter from "./geo.routes";

export function createRouter(): Router {
  const router = Router();
  router.use("/auth", createAuthRouter());
  router.use("/events", createEventRouter());
  router.use("/users", createUserRouter());
  router.use("/geo", createGeoRouter());
  router.use("/comments", createCommentRouter());
  router.use("/files", createFileRouter());
  router.use("/categories", createCategoryRouter());
  return router;
}

export default createRouter;
