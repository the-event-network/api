import { Router } from "express";
import * as geoController from "../controllers/geo.controller";
import { optionalAuth } from "../middleware/auth";

export function createGeoRouter(): Router {
  const router = Router();
  router.get("/", optionalAuth, geoController.getGeo);
  return router;
}

export default createGeoRouter;
