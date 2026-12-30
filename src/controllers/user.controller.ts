import { Request, Response } from "express";
import handleError from "../utils/handleError";
import * as userService from "../services/user.service";
import * as accountService from "../services/account.service";

export async function inviteUsers(req: Request, res: Response) {
  try {
    await userService.inviteUsers(req.body, req.user._id);
    return res.status(200).send("Invitations sent");
  } catch (err) {
    handleError(res, err);
  }
}

export async function login(req: Request, res: Response) {
  try {
    const result = await userService.login(
      req.body?.username,
      req.body?.password,
    );
    return res.status(200).send(result);
  } catch (err) {
    handleError(res, err);
  }
}

export async function signup(req: Request, res: Response) {
  try {
    await userService.addUser(req.body);
    return res.status(200).send("User created");
  } catch (err) {
    handleError(res, err);
  }
}

export async function addPreferences(req: Request, res: Response) {
  try {
    await userService.addPreferences(req.user._id, req.body);
    return res.status(200).send("Preferences added");
  } catch (err) {
    handleError(res, err);
  }
}

export async function matchContacts(req: Request, res: Response) {
  try {
    const body = (req.body ?? {}) as { emails?: unknown; phones?: unknown };
    const result = await userService.matchContacts(req.user._id, {
      emails: body.emails,
      phones: body.phones,
    });
    return res.status(200).send(result);
  } catch (err) {
    handleError(res, err);
  }
}

export async function me(req: Request, res: Response) {
  try {
    const user = await userService.getOwnProfile(req.user._id);
    res.status(200).send(user);
  } catch (err) {
    handleError(res, err);
  }
}

export async function updateUser(req: Request, res: Response) {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const user = await userService.updateUser(req.user._id, body);
    return res.send(user);
  } catch (err) {
    handleError(res, err);
  }
}

export async function deleteAccount(req: Request, res: Response) {
  try {
    await accountService.deleteAccount(req.user._id);
    return res.sendStatus(204);
  } catch (err) {
    handleError(res, err);
  }
}

export async function addFriend(req: Request, res: Response) {
  try {
    await userService.addFriend(req.user._id, req.body?.friendId);
    res.sendStatus(204);
  } catch (err) {
    handleError(res, err);
  }
}

export async function removeUserFriend(req: Request, res: Response) {
  try {
    await userService.removeUserFriend(req.user._id, req.params.id);
    res.sendStatus(204);
  } catch (err) {
    handleError(res, err);
  }
}

export async function getUserFriends(req: Request, res: Response) {
  try {
    const userFriends = await userService.getUserFriends(req.user._id);
    res.status(200).send(userFriends);
  } catch (err) {
    handleError(res, err);
  }
}

export async function getUser(req: Request, res: Response) {
  try {
    const user = await userService.getPublicProfile(req.params.id);
    res.send(user);
  } catch (err) {
    handleError(res, err);
  }
}
