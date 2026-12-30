jest.mock("ioredis", () => {
  const fakeRedisModule = jest.requireActual("./helpers/fakeRedis");
  return { __esModule: true, default: fakeRedisModule.default };
});

jest.mock("nodemailer", () => ({
  __esModule: true,
  default: {
    createTransport: jest.fn(() => ({
      sendMail: jest.fn(() => Promise.resolve({})),
    })),
  },
}));

import { resetFakeRedis } from "./helpers/fakeRedis";

beforeEach(() => {
  resetFakeRedis();
  jest
    .spyOn(globalThis, "fetch")
    .mockRejectedValue(new Error("Network disabled in tests"));
});

afterEach(() => {
  resetFakeRedis();
});
