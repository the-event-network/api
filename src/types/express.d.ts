import AuthUser from "../interfaces/AuthUser";

declare module "express-serve-static-core" {
  interface Request {
    user: AuthUser;
    file: Express.Multer.File;
  }
}
