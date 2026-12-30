import { Request, Response } from "express";
import { resolveGeoContext } from "../services/geo.service";
import handleError from "../utils/handleError";

export function getGeo(req: Request, res: Response) {
  try {
    const geo = resolveGeoContext(req);
    res.status(200).send(geo);
  } catch (err) {
    handleError(res, err);
  }
}
