import { Router } from "express";
import * as categoryController from "../controllers/category.controller";
import validateUser from "../middleware/auth";

export function createCategoryRouter(): Router {
  const router = Router();
  router.get("/", categoryController.listCategories);
  router.post("/", validateUser, categoryController.createCategory);
  router.delete("/:id", validateUser, categoryController.deleteCategory);
  return router;
}

export default createCategoryRouter;
