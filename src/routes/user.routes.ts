import { Router, Request, Response } from "express";
import * as userController from "../controllers/user.controller";
import validateUser from "../middleware/auth";

function notFound(_req: Request, res: Response): void {
  res.status(404).json({ message: "Not found" });
}

export function createUserRouter(): Router {
  const router = Router();
  router.get("/find-email", notFound);
  router.post("/invite", validateUser, userController.inviteUsers);
  router.post("/preferences", validateUser, userController.addPreferences);
  router.post("/match-contacts", validateUser, userController.matchContacts);
  router.get("/me", validateUser, userController.me);
  router.put("/", validateUser, userController.updateUser);
  router.delete("/me", validateUser, userController.deleteAccount);
  router.post("/add-friend", validateUser, userController.addFriend);
  router.put(
    "/remove-friend/:id",
    validateUser,
    userController.removeUserFriend,
  );
  router.get("/friends", validateUser, userController.getUserFriends);
  router.get("/:id", validateUser, userController.getUser);
  return router;
}

export default createUserRouter;
