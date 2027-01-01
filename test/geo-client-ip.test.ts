import request from "supertest";
import { Request } from "express";
import { lookup } from "geoip-lite";
import { createApp } from "../src/app";
import { resolveClientIp, resolveRequestGeo } from "../src/utils/geoIp";

jest.mock("geoip-lite", () => ({ lookup: jest.fn() }));

const lookupMock = lookup as jest.MockedFunction<typeof lookup>;

interface GeoResult {
  range: [number, number];
  country: string;
  region: string;
  eu: "1" | "0";
  timezone: string;
  city: string;
  ll: [number, number];
  metro: number;
  area: number;
}

function geoResult(
  country: string,
  city: string,
  latitude: number,
  longitude: number,
): GeoResult {
  return {
    range: [0, 0],
    country,
    region: "",
    eu: "0",
    timezone: "UTC",
    city,
    ll: [latitude, longitude],
    metro: 0,
    area: 1,
  };
}

function mockLookupData(): void {
  lookupMock.mockReset();
  lookupMock.mockImplementation((ip: string | number) => {
    const value = String(ip);
    if (value === "8.8.8.8")
      return geoResult("MX", "Puebla", 19.0414, -98.2063);
    if (value === "200.1.2.3") {
      return geoResult("AR", "Buenos Aires", -34.6037, -58.3816);
    }
    return null;
  });
}

interface FakeRequestInit {
  ip?: string;
  headers?: Record<string, string | string[]>;
}

function fakeRequest({ ip, headers = {} }: FakeRequestInit): Request {
  return { ip, headers } as unknown as Request;
}

const headersWithoutUsableNetlifyIp: Array<Record<string, string>> = [
  {},
  { "x-nf-client-connection-ip": "" },
  { "x-nf-client-connection-ip": "   " },
  { "x-nf-client-connection-ip": "10.0.0.5" },
  { "x-nf-client-connection-ip": "127.0.0.1" },
  { "x-nf-client-connection-ip": "::1" },
  { "x-nf-client-connection-ip": "garbage" },
  { "x-nf-client-connection-ip": "1.2.3.4, 5.6.7.8" },
];

describe("resolveClientIp precedence", () => {
  beforeEach(mockLookupData);

  it("prefers x-nf-client-connection-ip over a public req.ip and public X-Forwarded-For", () => {
    const req = fakeRequest({
      ip: "8.8.8.8",
      headers: {
        "x-nf-client-connection-ip": "200.1.2.3",
        "x-forwarded-for": "8.8.8.8, 200.1.2.3",
      },
    });
    expect(resolveClientIp(req)).toBe("200.1.2.3");
  });

  it.each(headersWithoutUsableNetlifyIp)(
    "falls back to req.ip when the Netlify header is unusable: %p",
    (headers) => {
      const req = fakeRequest({
        ip: "8.8.8.8",
        headers: { ...headers, "x-forwarded-for": "200.1.2.3" },
      });
      expect(resolveClientIp(req)).toBe("8.8.8.8");
    },
  );

  it("uses the first public X-Forwarded-For entry when req.ip is private", () => {
    const req = fakeRequest({
      ip: "10.0.0.5",
      headers: {
        "x-nf-client-connection-ip": "garbage",
        "x-forwarded-for": "10.0.0.9, 200.1.2.3, 8.8.8.8",
      },
    });
    expect(resolveClientIp(req)).toBe("200.1.2.3");
  });

  it("returns null when no source carries a public IP", () => {
    const req = fakeRequest({
      ip: "127.0.0.1",
      headers: {
        "x-nf-client-connection-ip": "garbage",
        "x-forwarded-for": "10.0.0.1, 192.168.1.10",
      },
    });
    expect(resolveClientIp(req)).toBeNull();
  });

  it("normalizes IPv4-mapped IPv6 and whitespace padding", () => {
    expect(
      resolveClientIp(
        fakeRequest({
          ip: "8.8.8.8",
          headers: { "x-nf-client-connection-ip": "  ::ffff:200.1.2.3  " },
        }),
      ),
    ).toBe("200.1.2.3");

    expect(resolveClientIp(fakeRequest({ ip: " ::ffff:8.8.8.8 " }))).toBe(
      "8.8.8.8",
    );

    expect(
      resolveClientIp(
        fakeRequest({
          ip: "10.0.0.5",
          headers: { "x-forwarded-for": " ::ffff:200.1.2.3 , 8.8.8.8" },
        }),
      ),
    ).toBe("200.1.2.3");
  });

  it("uses the first value of a repeated Netlify header without throwing", () => {
    const req = fakeRequest({
      ip: "8.8.8.8",
      headers: { "x-nf-client-connection-ip": ["200.1.2.3", "8.8.8.8"] },
    });
    expect(resolveClientIp(req)).toBe("200.1.2.3");
  });
});

describe("resolveRequestGeo precedence", () => {
  beforeEach(mockLookupData);

  it("resolves geo from the Netlify header when req.ip is a public CDN IP", () => {
    const geo = resolveRequestGeo(
      fakeRequest({
        ip: "8.8.8.8",
        headers: { "x-nf-client-connection-ip": "200.1.2.3" },
      }),
    );
    expect(geo).toEqual({
      country: "AR",
      city: "Buenos Aires",
      latitude: -34.6037,
      longitude: -58.3816,
    });
  });

  it("resolves geo from req.ip when the Netlify header is unusable", () => {
    const geo = resolveRequestGeo(
      fakeRequest({
        ip: "8.8.8.8",
        headers: { "x-nf-client-connection-ip": "1.2.3.4, 5.6.7.8" },
      }),
    );
    expect(geo).toEqual({
      country: "MX",
      city: "Puebla",
      latitude: 19.0414,
      longitude: -98.2063,
    });
  });

  it("resolves geo from X-Forwarded-For when req.ip is private", () => {
    const geo = resolveRequestGeo(
      fakeRequest({
        ip: "10.0.0.5",
        headers: { "x-forwarded-for": "10.0.0.9, 200.1.2.3" },
      }),
    );
    expect(geo).toEqual({
      country: "AR",
      city: "Buenos Aires",
      latitude: -34.6037,
      longitude: -58.3816,
    });
  });

  it("returns null when no source carries a public IP", () => {
    const geo = resolveRequestGeo(
      fakeRequest({
        ip: "127.0.0.1",
        headers: { "x-forwarded-for": "10.0.0.1" },
      }),
    );
    expect(geo).toBeNull();
  });
});

describe("GET /api/geo client IP resolution through createApp", () => {
  beforeEach(mockLookupData);

  it("returns the Netlify client country when req.ip is a public CDN IP", async () => {
    const app = createApp();
    const response = await request(app)
      .get("/api/geo")
      .set("X-Forwarded-For", "8.8.8.8")
      .set("x-nf-client-connection-ip", "200.1.2.3");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      country: "AR",
      city: "Buenos Aires",
      latitude: -34.6037,
      longitude: -58.3816,
      source: "ip",
    });
    const raw = JSON.stringify(response.body);
    expect(raw).not.toContain("200.1.2.3");
    expect(raw).not.toContain("8.8.8.8");
  });

  it("returns the CDN IP country when the Netlify header is absent", async () => {
    const app = createApp();
    const response = await request(app)
      .get("/api/geo")
      .set("X-Forwarded-For", "8.8.8.8");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      country: "MX",
      city: "Puebla",
      latitude: 19.0414,
      longitude: -98.2063,
      source: "ip",
    });
  });

  it("falls back to the CDN IP country when the Netlify header is invalid or private", async () => {
    const app = createApp();

    const invalidHeader = await request(app)
      .get("/api/geo")
      .set("X-Forwarded-For", "8.8.8.8")
      .set("x-nf-client-connection-ip", "garbage");
    expect(invalidHeader.status).toBe(200);
    expect(invalidHeader.body.country).toBe("MX");
    expect(invalidHeader.body.source).toBe("ip");

    const privateHeader = await request(app)
      .get("/api/geo")
      .set("X-Forwarded-For", "8.8.8.8")
      .set("x-nf-client-connection-ip", "10.0.0.5");
    expect(privateHeader.status).toBe(200);
    expect(privateHeader.body.country).toBe("MX");
    expect(privateHeader.body.source).toBe("ip");
  });
});
