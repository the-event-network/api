import mongoose from "mongoose";
import { del, delPattern } from "../cache";
import { eventDetailKey } from "../cache/keys";
import {
  deleteAccountData,
  isTransactionSupported,
  AccountCleanupResult,
} from "../repositories/account.repository";

export async function deleteAccount(userId: string): Promise<void> {
  let result: AccountCleanupResult = { eventIds: [] };
  if (await isTransactionSupported()) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        result = await deleteAccountData(userId, session);
      });
    } finally {
      await session.endSession();
    }
  } else {
    result = await deleteAccountData(userId);
  }

  await Promise.all(result.eventIds.map((id) => del(eventDetailKey(id))));
  await delPattern("events:list:*");
}
