import type { SavedCalculation } from "@/lib/calculator-store";
import { evaluateCalculatorInput } from "@/lib/calculator-input";
import { definedSymbolOf } from "@/lib/calculation-tape";
import { lineReference, withLineNumbers } from "@/lib/history-auto-constants";
import { analyzeExpression } from "@/lib/unit-input";
import type { Quantity, SavedConstant } from "@/lib/units";

/**
 * 計算ボックスの行を書き換え・削除したときの再計算。
 *
 * **計算し直すのは、変わった行を（間接的にでも）参照している後ろの行だけ。** 全行を計算し直すと、
 * 定数を後からライブラリで変えただけの無関係な行まで値が変わる。
 */
export type SheetChange =
  | { kind: "edit"; id: string; expression: string; requestedUnit: string }
  | { kind: "delete"; id: string }
  | { kind: "clear" };

/** 値の表示単位と文字列を決める。言語・桁数・単位系に依存するので画面側が渡す。 */
export type DescribeLine = (quantity: Quantity, expression: string, requestedUnit: string) => { targetUnit: string; resultText: string };

const isDefinitionOf = (symbol: string) => (line: SavedCalculation) => !line.failed && definedSymbolOf(line.expression) === symbol;

const definitionBody = (expression: string) => expression.slice(expression.indexOf("=") + 1).trim();

/**
 * ある行の式から見える定数と行の参照。`above`・`below` はどちらも古い順。
 *
 * 定数の値は保存済みのもの（最後の定義）を使うが、**下に定義し直した行があるときは、すぐ上の定義の値**に
 * する。`R = 1kΩ` → `12V / R` → `R = 2kΩ` の2行目を直しても、R は 1kΩ のまま読まれる。
 */
export function sheetScope(above: readonly SavedCalculation[], below: readonly SavedCalculation[], constants: readonly SavedConstant[]): SavedConstant[] {
  const visible = constants.map((constant) => {
    if (!below.some(isDefinitionOf(constant.symbol))) return constant;
    const nearest = above.filter(isDefinitionOf(constant.symbol)).at(-1);
    return nearest ? { ...constant, expression: definitionBody(nearest.expression), quantity: nearest.quantity } : constant;
  });
  const references = above.filter((line) => !line.failed).map((line): SavedConstant => ({
    symbol: lineReference(line.lineNumber as number),
    expression: line.expression,
    quantity: line.quantity,
    createdAt: line.createdAt,
  }));
  return [...visible, ...references];
}

/** 履歴（新しい順）の `id` の行から見える範囲。null はいちばん下の新しい行。 */
export function sheetScopeFor(history: readonly SavedCalculation[], constants: readonly SavedConstant[], id: string | null): SavedConstant[] {
  const lines = withLineNumbers(history).reverse();
  const index = id === null ? -1 : lines.findIndex((line) => line.id === id);
  return index < 0 ? sheetScope(lines, [], constants) : sheetScope(lines.slice(0, index), lines.slice(index + 1), constants);
}

const referencesAny = (expression: string, symbols: ReadonlySet<string>) => {
  const names = [...symbols].filter((symbol) => expression.includes(symbol));
  if (!names.length) return false;
  const body = definedSymbolOf(expression) ? definitionBody(expression) : expression;
  return analyzeExpression(body, names).segments.some((segment) => segment.kind === "identifier" && symbols.has(segment.text));
};

const sameQuantity = (left: Quantity, right: Quantity) =>
  left.siValue === right.siValue && left.dimension.every((power, index) => power === right.dimension[index]);

export function recalculateSheet({ history, constants, change, describe }: {
  history: readonly SavedCalculation[];
  constants: readonly SavedConstant[];
  change: SheetChange;
  describe: DescribeLine;
}): { history: SavedCalculation[]; constants: SavedConstant[] } {
  // 行だけを消す。保存済みの定数は、1行ずつ消したときと同じくライブラリに残す。
  if (change.kind === "clear") return { history: [], constants: [...constants] };
  const lines = withLineNumbers(history).reverse();
  let nextConstants = [...constants];
  const saveConstant = (symbol: string, expression: string, quantity: Quantity) => {
    const existing = nextConstants.find((item) => item.symbol === symbol);
    nextConstants = [
      ...nextConstants.filter((item) => item.symbol !== symbol),
      { symbol, expression, quantity, createdAt: existing?.createdAt ?? new Date().toISOString() },
    ].sort((left, right) => left.symbol.localeCompare(right.symbol));
  };

  const changed = new Set<string>();
  const next: SavedCalculation[] = [];
  lines.forEach((line, index) => {
    const below = lines.slice(index + 1);
    const reference = lineReference(line.lineNumber as number);
    const previousSymbol = definedSymbolOf(line.expression);

    if (change.kind === "delete" && line.id === change.id) {
      changed.add(reference);
      if (!previousSymbol) return;
      changed.add(previousSymbol);
      // 最後の定義を消したら、保存済みの定数も一つ上の定義へ戻す。上に無ければ保存済みの定数は残す
      // （行を消しただけで、ライブラリの定数まで消えないようにする）。
      const saved = nextConstants.find((item) => item.symbol === previousSymbol);
      const nearest = next.filter(isDefinitionOf(previousSymbol)).at(-1);
      if (nearest && saved?.expression === definitionBody(line.expression) && !below.some(isDefinitionOf(previousSymbol))) {
        saveConstant(previousSymbol, definitionBody(nearest.expression), nearest.quantity);
      }
      return;
    }

    const isTarget = change.kind === "edit" && line.id === change.id;
    if (!isTarget && !referencesAny(line.expression, changed)) {
      // 変わらない定義がここにあれば、これより下はその値を読む。
      if (previousSymbol) changed.delete(previousSymbol);
      next.push(line);
      return;
    }

    const expression = isTarget ? change.expression : line.expression;
    const requestedUnit = isTarget ? change.requestedUnit : line.unitChosen === false ? "" : line.targetUnit;
    const symbol = definedSymbolOf(expression);
    try {
      const { quantity, definition } = evaluateCalculatorInput(expression, sheetScope(next, below, nextConstants));
      const unchanged = !line.failed && symbol === previousSymbol && sameQuantity(quantity, line.quantity);
      const described = describe(quantity, expression, requestedUnit);
      // 次元が変わって選んだ単位が使えなくなったら、自動で決めた単位に戻る。
      next.push({ ...line, expression, quantity, ...described, unitChosen: requestedUnit !== "" && described.targetUnit === requestedUnit, failed: undefined });
      if (definition && !below.some(isDefinitionOf(definition.symbol))) saveConstant(definition.symbol, definition.expression, quantity);
      if (unchanged) {
        if (symbol) changed.delete(symbol);
        return;
      }
    } catch {
      // 計算できない行も文字は残す。参照している行も同じ印になり、直せばまとめて戻る。
      next.push({ ...line, expression, resultText: "", failed: true });
    }
    changed.add(reference);
    if (symbol) changed.add(symbol);
    if (previousSymbol) changed.add(previousSymbol);
  });
  return { history: next.reverse(), constants: nextConstants };
}
