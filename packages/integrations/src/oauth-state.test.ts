import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { createOAuthState, verifyOAuthState } from "./oauth-state";

beforeAll(() => {
  process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");
});

describe("oauth state", () => {
  it("round-trips the user id", () => {
    const state = createOAuthState("user_1", "GITHUB");
    expect(verifyOAuthState(state, "GITHUB").userId).toBe("user_1");
  });

  it("rejects a tampered payload", () => {
    const [, sig] = createOAuthState("user_1", "GITHUB").split(".");
    const forged = Buffer.from(JSON.stringify({ userId: "attacker", provider: "GITHUB", nonce: "x", exp: Date.now() + 60_000 }))
      .toString("base64url");
    expect(() => verifyOAuthState(`${forged}.${sig}`, "GITHUB")).toThrow(/bad signature/);
  });

  it("rejects expired state", () => {
    const state = createOAuthState("user_1", "GITHUB", -1);
    expect(() => verifyOAuthState(state, "GITHUB")).toThrow(/expired/);
  });

  it("rejects state issued for another provider", () => {
    const state = createOAuthState("user_1", "GOOGLE_CALENDAR");
    expect(() => verifyOAuthState(state, "GITHUB")).toThrow(/wrong provider/);
  });

  it("rejects garbage", () => {
    expect(() => verifyOAuthState("nope", "GITHUB")).toThrow(/malformed/);
  });
});
