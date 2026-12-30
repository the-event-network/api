import express, { Express, NextFunction, Request, Response } from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import swaggerJSDoc from "swagger-jsdoc";
import swaggerUi from "swagger-ui-express";
import docsData from "./docs/swagger";
import { createRouter } from "./routes";
import { createApiLimiter } from "./middleware/rateLimit";
import handleError from "./utils/handleError";

function parseTrustProxy(value: string | undefined): number | boolean | string {
  if (value === undefined || value.trim() === "") return 1;
  if (value === "true") return true;
  if (value === "false") return false;
  const numeric = Number(value);
  return Number.isNaN(numeric) ? value : numeric;
}

export function createApp(): Express {
  const app = express();
  const swaggerSpec = swaggerJSDoc(docsData);
  const ORIGIN = process.env.ORIGIN || "";

  app.set("trust proxy", parseTrustProxy(process.env.TRUST_PROXY));
  app.use(helmet());
  app.use("/api-doc", swaggerUi.serve, swaggerUi.setup(swaggerSpec));
  app.use(express.json({ limit: "1mb" }));
  app.use(
    cors({
      origin: ORIGIN,
      credentials: true,
    }),
  );
  app.use(cookieParser());
  app.use("/api", createApiLimiter(), createRouter());
  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ message: "Not found" });
  });
  app.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
      handleError(res, err);
    },
  );

  return app;
}

export default createApp;
