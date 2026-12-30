import mongoose from "mongoose";

export const DEFAULT_MONGODB_URI = "mongodb://localhost:27017/eventnetwork";

export async function withMongoConnection<T>(
  uri: string,
  fn: () => Promise<T>,
): Promise<T> {
  const shouldConnect = mongoose.connection.readyState === 0;
  if (shouldConnect) {
    await mongoose.connect(uri, { autoIndex: false });
  }
  try {
    return await fn();
  } finally {
    if (shouldConnect) await mongoose.disconnect();
  }
}
