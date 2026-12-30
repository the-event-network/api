import isRecord from "./isRecord";

export default function duplicateMessage(err: unknown): string {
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
