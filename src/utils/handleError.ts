import { Response } from "express";
import mongoose from "mongoose";
import HttpError from "../interfaces/HttpError";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function firstValidationMessage(err: mongoose.Error.ValidationError): string {
  const errors = Object.values(err.errors);
  if (errors.length > 0 && typeof errors[0].message === "string") {
    return errors[0].message;
  }
  return "Invalid data";
}

function duplicateMessage(err: unknown): string {
  if (!isRecord(err)) return "Duplicate value";
  const keyValue = err.keyValue;
  if (!isRecord(keyValue)) return "Duplicate value";
  const field = Object.keys(keyValue)[0];
  const messages: Record<string, string> = {
    email: "Email already in use",
    phone: "Phone number already in use",
    username: "Username already in use",
  };
  return messages[field] ?? "Duplicate value";
}

function bodyParserStatus(
  err: unknown,
): { status: number; message: string } | null {
  if (!isRecord(err)) return null;
  if (err.type === "entity.parse.failed") {
    return { status: 400, message: "Invalid JSON" };
  }
  if (err.type === "entity.too.large") {
    return { status: 413, message: "Payload too large" };
  }
  if (err.status === 400) {
    return { status: 400, message: "Invalid request body" };
  }
  return null;
}

const handleError = (res: Response, err: unknown): Response => {
  if (err instanceof HttpError) {
    return res.status(err.status).send({ message: err.message });
  }
  const parserError = bodyParserStatus(err);
  if (parserError) {
    return res
      .status(parserError.status)
      .send({ message: parserError.message });
  }
  if (err instanceof mongoose.Error.ValidationError) {
    return res.status(400).send({ message: firstValidationMessage(err) });
  }
  if (err instanceof mongoose.Error.CastError) {
    return res.status(400).send({ message: "Invalid identifier" });
  }
  if (isRecord(err) && err.code === 11000) {
    return res.status(400).send({ message: duplicateMessage(err) });
  }
  if (isRecord(err) && err.name === "MongoServerError") {
    return res.status(400).send({ message: duplicateMessage(err) });
  }
  return res.status(500).send({ message: "Internal server error" });
};

export default handleError;
