import { assertEnvironmentTarget } from "../src/config/envGuard";

describe("assertEnvironmentTarget", () => {
  it("requires a _staging database when NODE_ENV=staging", () => {
    expect(() =>
      assertEnvironmentTarget({
        NODE_ENV: "staging",
        MONGODB_URI: "mongodb://localhost:27017/eventnetwork",
      }),
    ).toThrow("_staging");
    expect(() =>
      assertEnvironmentTarget({
        NODE_ENV: "staging",
        MONGODB_URI: "mongodb://host:27017/eventnetwork?replicaSet=_staging",
      }),
    ).toThrow("_staging");
    expect(() =>
      assertEnvironmentTarget({
        NODE_ENV: "staging",
        MONGODB_URI: "mongodb://localhost:27017/eventnetwork_staging",
      }),
    ).not.toThrow();
    expect(() =>
      assertEnvironmentTarget({
        NODE_ENV: "staging",
        MONGODB_URI: "mongodb://user:pass@host:27017/eventnetwork_staging",
      }),
    ).not.toThrow();
    expect(() =>
      assertEnvironmentTarget({
        NODE_ENV: "staging",
        MONGODB_URI: "mongodb://[::1]:27017/eventnetwork_staging",
      }),
    ).not.toThrow();
    expect(() =>
      assertEnvironmentTarget({
        NODE_ENV: "staging",
        MONGODB_URI:
          "mongodb+srv://user:pass@cluster.example.net/eventnetwork_staging?retryWrites=true",
      }),
    ).not.toThrow();
    expect(() => assertEnvironmentTarget({ NODE_ENV: "staging" })).toThrow(
      "_staging",
    );
  });

  it("rejects unfilled placeholders when NODE_ENV=staging", () => {
    expect(() =>
      assertEnvironmentTarget({
        NODE_ENV: "staging",
        MONGODB_URI: "mongodb://host:27017/eventnetwork_staging",
        JWT_SECRET: "{{STAGING_JWT_SECRET}}",
        CLOUDINARY_NAME: "{{CLOUDINARY_NAME}}",
      }),
    ).toThrow("CLOUDINARY_NAME, JWT_SECRET");
    expect(() =>
      assertEnvironmentTarget({
        NODE_ENV: "staging",
        MONGODB_URI: "mongodb://{{MONGO_HOST}}:27017/eventnetwork_staging",
      }),
    ).toThrow("MONGODB_URI");
    expect(() =>
      assertEnvironmentTarget({
        NODE_ENV: "production",
        MONGODB_URI: "mongodb://host:27017/eventnetwork",
        JWT_SECRET: "{{STAGING_JWT_SECRET}}",
      }),
    ).not.toThrow();
  });

  it("rejects a _staging database when NODE_ENV=production", () => {
    expect(() =>
      assertEnvironmentTarget({
        NODE_ENV: "production",
        MONGODB_URI: "mongodb://host:27017/eventnetwork_staging",
      }),
    ).toThrow();
    expect(() =>
      assertEnvironmentTarget({
        NODE_ENV: "production",
        MONGODB_URI: "mongodb://host:27017/eventnetwork",
      }),
    ).not.toThrow();
    expect(() =>
      assertEnvironmentTarget({
        NODE_ENV: "production",
        MONGODB_URI: "mongodb://host:27017/eventnetwork?db=_staging",
      }),
    ).not.toThrow();
  });

  it("passes other environments", () => {
    expect(() =>
      assertEnvironmentTarget({
        NODE_ENV: "test",
        MONGODB_URI: "mongodb://host/anything_staging",
      }),
    ).not.toThrow();
    expect(() =>
      assertEnvironmentTarget({
        NODE_ENV: "development",
        MONGODB_URI: "mongodb://host/eventnetwork",
        JWT_SECRET: "{{NOT_CHECKED}}",
      }),
    ).not.toThrow();
    expect(() => assertEnvironmentTarget({})).not.toThrow();
  });
});
