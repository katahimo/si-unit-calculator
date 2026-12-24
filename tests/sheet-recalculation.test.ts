import { describe, expect, it } from "vitest";

import type { SavedCalculation } from "@/lib/calculator-store";
import { evaluateCalculatorInput } from "@/lib/calculator-input";
import { nextLineNumber } from "@/lib/history-auto-constants";
import { recalculateSheet, sheetScopeFor, type SheetChange } from "@/lib/sheet-recalculation";
import type { SavedConstant } from "@/lib/units";

const describeLine = (quantity: { siValue: number }, _expression: string, requestedUnit: string) => ({ targetUnit: requestedUnit, resultText: String(quantity.siValue) });

/** 上から順に打って `=` を押したのと同じ状態を作る。 */
function sheet(...expressions: string[]) {
  let history: SavedCalculation[] = [];
  let constants: SavedConstant[] = [];
  expressions.forEach((expression, index) => {
    const { quantity, definition } = evaluateCalculatorInput(expression, sheetScopeFor(history, constants, null));
    if (definition) constants = [...constants.filter((item) => item.symbol !== definition.symbol), { ...definition, quantity, createdAt: "" }];
    history = [{ id: `line${index + 1}`, expression, quantity, targetUnit: "", resultText: String(quantity.siValue), createdAt: "", lineNumber: index + 1 }, ...history];
  });
  return { history, constants };
}
const edit = (line: number, expression: string): SheetChange => ({ kind: "edit", id: `line${line}`, expression, requestedUnit: "" });
const remove = (line: number): SheetChange => ({ kind: "delete", id: `line${line}` });
const apply = (state: ReturnType<typeof sheet>, change: SheetChange) => recalculateSheet({ ...state, change, describe: describeLine });
const results = (state: ReturnType<typeof sheet>) => [...state.history].reverse().map((line) => (line.failed ? "failed" : Number(line.quantity.siValue.toPrecision(10))));
const valueOf = (state: ReturnType<typeof sheet>, symbol: string) => state.constants.find((item) => item.symbol === symbol)?.quantity.siValue;

describe("recalculateSheet", () => {
  it("recalculates the lines that refer to the edited line, directly or not", () => {
    const next = apply(sheet("2+3", "#1 × 2", "7", "#2 + #3"), edit(1, "10"));
    expect(results(next)).toEqual([10, 20, 7, 27]);
  });

  it("leaves unrelated lines as the same objects", () => {
    const before = sheet("1", "2", "#1 × 2");
    expect(apply(before, edit(1, "5")).history[1]).toBe(before.history[1]);
  });

  it("marks lines whose reference is gone, and keeps the other numbers", () => {
    const next = apply(sheet("4", "5", "#1 × 2", "#2 × 2", "#3 + 1"), remove(1));
    expect(results(next)).toEqual([5, "failed", 10, "failed"]);
    expect([...next.history].reverse().map((line) => line.lineNumber)).toEqual([2, 3, 4, 5]);
  });

  it("recovers the dependent lines once the broken line is fixed", () => {
    const broken = apply(sheet("4", "#1 × 2"), edit(1, "3m + 2kg"));
    expect(results(broken)).toEqual(["failed", "failed"]);
    expect(broken.history[1].expression).toBe("3m + 2kg");
    expect(results(apply(broken, edit(1, "6")))).toEqual([6, 12]);
  });

  it("follows an edited constant definition and saves the constant", () => {
    const next = apply(sheet("R = 1kΩ", "Q = R × 2", "12V / Q"), edit(1, "R = 3kΩ"));
    expect(results(next)).toEqual([3000, 6000, 0.002]);
    expect([valueOf(next, "R"), valueOf(next, "Q")]).toEqual([3000, 6000]);
  });

  it("reads the definition above a line when the constant is redefined below", () => {
    const state = sheet("R = 1kΩ", "12V / R", "R = 2kΩ", "12V / R");
    expect(results(apply(state, edit(2, "24V / R")))).toEqual([1000, 0.024, 2000, 0.006]);
    const first = apply(state, edit(1, "R = 4kΩ"));
    expect(results(first)).toEqual([4000, 0.003, 2000, 0.006]);
    expect(valueOf(first, "R")).toBe(2000);
  });

  it("falls back to the previous definition when the last one is deleted", () => {
    const next = apply(sheet("R = 1kΩ", "R = 2kΩ", "12V / R"), remove(2));
    expect(results(next)).toEqual([1000, 0.012]);
    expect(valueOf(next, "R")).toBe(1000);
    const alone = apply(sheet("R = 1kΩ", "12V / R"), remove(1));
    expect(results(alone)).toEqual([0.012]);
    expect(valueOf(alone, "R")).toBe(1000);
  });

  it("does not let a line refer to itself or to a line below", () => {
    const state = sheet("1", "2", "3");
    expect(results(apply(state, edit(2, "#2 + 1")))).toEqual([1, "failed", 3]);
    expect(results(apply(state, edit(1, "#3 + 1")))).toEqual(["failed", 2, 3]);
  });

  it("keeps a chosen unit and lets an automatic one be chosen again", () => {
    const state = sheet("1kΩ", "12V / #1", "24V / #1");
    state.history[1] = { ...state.history[1], targetUnit: "mA", unitChosen: true };
    state.history[0] = { ...state.history[0], targetUnit: "mA", unitChosen: false };
    const next = apply(state, edit(1, "1Ω"));
    expect(next.history.map((line) => line.targetUnit)).toEqual(["", "mA", ""]);
  });
});

describe("clearing the sheet", () => {
  it("deletes every line, keeps the saved constants and starts numbering from #1 again", () => {
    const next = apply(sheet("R = 1kΩ", "12V / R", "#2 × 2"), { kind: "clear" });
    expect(next.history).toEqual([]);
    expect(valueOf(next, "R")).toBe(1000);
    expect(nextLineNumber(next.history)).toBe(1);
  });
});

describe("constant definitions", () => {
  it("cannot be built from a line reference or from itself", () => {
    const state = sheet("5", "R = 2kΩ");
    const scope = sheetScopeFor(state.history, state.constants, null);
    expect(() => evaluateCalculatorInput("Q = #1 × 2", scope)).toThrow();
    expect(() => evaluateCalculatorInput("R = R × 2", scope)).toThrow();
  });
});
