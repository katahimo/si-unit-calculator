import { describe, expect, it } from "vitest";

import { resolveAnswerMode, resolveAnswerPrefix } from "@/lib/calculator-answer";

describe("resolveAnswerMode", () => {
  it("falls back to live as soon as the expression changes", () => {
    const mark = { expression: "12V/4kΩ", kind: "confirmed" } as const;
    expect(resolveAnswerMode(mark, "12V/4kΩ")).toBe("confirmed");
    expect(resolveAnswerMode(mark, "12V/4kΩ+")).toBe("live");
    expect(resolveAnswerMode(null, "1")).toBe("live");
  });
});

describe("resolveAnswerPrefix", () => {
  it("shows the answer while typing and after =, but not while editing by tap", () => {
    expect(resolveAnswerPrefix("live", "12V/4kΩ", "3 mA")).toBe("= ");
    expect(resolveAnswerPrefix("confirmed", "12V/4kΩ", "3 mA")).toBe("= ");
    expect(resolveAnswerPrefix("hidden", "12V/4kΩ", "3 mA")).toBeNull();
    expect(resolveAnswerPrefix("live", "4.7kΩ", "4,7 kΩ")).toBeNull();
  });

  it("does not repeat a lone value until = is pressed", () => {
    expect(resolveAnswerPrefix("live", "5cm", "5 cm")).toBeNull();
    expect(resolveAnswerPrefix("confirmed", "5cm", "5 cm")).toBe("= ");
  });

  it("does not stack = in front of a rounded value", () => {
    expect(resolveAnswerPrefix("live", "12V/4.7kΩ", "≈ 2.6 mA")).toBe("");
  });

  it("shows nothing when there is no value", () => {
    expect(resolveAnswerPrefix("confirmed", "5cm+", "")).toBeNull();
  });
});
