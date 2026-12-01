import { describe, expect, it } from "vitest";
import { isNewer } from "./version";

describe("isNewer", () => {
  it("porównuje numery wersji", () => {
    expect(isNewer("v0.12.0", "0.11.1")).toBe(true);
    expect(isNewer("0.11.10", "0.11.9")).toBe(true);
    expect(isNewer("v0.11.1", "0.11.1")).toBe(false);
    expect(isNewer("0.9.9", "0.11.0")).toBe(false);
  });
});
