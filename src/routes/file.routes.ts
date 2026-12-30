import { Router } from "express";
import * as fileController from "../controllers/file.controller";
import upload from "../middleware/uploadImage";
import validateUser from "../middleware/auth";

export function createFileRouter(): Router {
  const router = Router();
  router.post(
    "/",
    validateUser,
    upload.single("image"),
    fileController.uploadFile,
  );
  return router;
}

export default createFileRouter;
