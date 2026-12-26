import { useMemo } from "react";

import { useUnitRail, type PinnedUnit } from "@/hooks/use-unit-rail";
import { PREFIX_KEYS } from "@/lib/expression-keyboard";
import { localizedText, type AppLanguage } from "@/lib/i18n";
import { unitGroupName } from "@/lib/unit-group-names";
import { requiredUnitGroupFromError, type PrefixEntry, type UnitSuggestion } from "@/lib/unit-input";
import { getCompatibleUnitGroups, getGroupUnitsForSystem, type UnitOption } from "@/lib/units";

import type { Copy } from "./copy";
import { unitSystem } from "./settings";
import type { EvaluatedLine } from "./sheet";

// 押してもフォーカスを入力欄に残す（外れると打ち続けられない）。
export const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault();

function UnitChip({ isSelected = false, label, onClick, unit }: { isSelected?: boolean; label: string | undefined; onClick: () => void; unit: string }) {
  return (
    <button aria-pressed={isSelected} className="chip" onClick={onClick} onMouseDown={keepFocus} title={label} type="button">
      {unit}
    </button>
  );
}

const unitTitle = (unit: UnitOption, language: AppLanguage) => (unit.name ? localizedText(unit.name, language) : unit.label);

/** 数値の直後に打った接頭語1文字（`4.7k|`）。まだ単位の途中とみなして `kΩ`・`kV` を候補に出す。 */
function typedPrefix(expression: string, { end, start }: { start: number; end: number }): PrefixEntry | null {
  const prefix = expression[start - 1];
  const isPrefix = start === end && /\d/.test(expression[start - 2] ?? "") && (PREFIX_KEYS as readonly string[]).includes(prefix);
  return isPrefix ? { start: start - 1, end: start, prefix } : null;
}

/** 編集中の行の下に出す、式へ入れる単位の候補。候補の決め方はアプリと同じ useUnitRail。 */
export function ExpressionUnits({ copy, evaluated, language, onApply, others, pinnedUnit, selection }: {
  copy: Copy;
  evaluated: EvaluatedLine;
  language: AppLanguage;
  onApply: (symbol: string, range: { start: number; end: number }) => void;
  others: readonly EvaluatedLine[];
  pinnedUnit: PinnedUnit | null;
  selection: { start: number; end: number };
}) {
  const { analysis, error, identifiers, line } = evaluated;
  const recentExamples = useMemo(
    () => others.map((other) => ({ symbols: other.analysis.segments.filter((segment) => segment.kind === "unit").map((segment) => segment.text) })).reverse(),
    [others],
  );
  const prefixEntry = useMemo(() => typedPrefix(line.expression, selection), [line.expression, selection]);
  const rail = useUnitRail({ analysis, expression: line.expression, identifiers, pinnedUnit, prefixEntry, recentExamples, requiredGroup: requiredUnitGroupFromError(error), selection, unitSystem });
  return (
    <div className="chips">
      <select aria-label={copy.unitCategory} onChange={(event) => rail.selectGroup(event.target.value || null)} value={rail.group?.id ?? ""}>
        <option value="">{copy.suggested}</option>
        {rail.groups.map((group) => <option key={group.id} value={group.id}>{unitGroupName(group.id, language) ?? group.label}</option>)}
      </select>
      {rail.candidates.map(({ unit }: UnitSuggestion) => (
        <UnitChip isSelected={pinnedUnit !== null && unit.symbol === (pinnedUnit.canonical ?? pinnedUnit.text)} key={unit.symbol} label={unitTitle(unit, language)} onClick={() => onApply(unit.symbol, rail.target)} unit={unit.symbol} />
      ))}
      {rail.candidates.length ? null : <span className="muted">{copy.noCandidates}</span>}
    </div>
  );
}

/** 答えの単位を押したときに出す、表示単位の候補。 */
export function AnswerUnits({ copy, evaluated, language, onSelect }: { copy: Copy; evaluated: EvaluatedLine; language: AppLanguage; onSelect: (unit: string) => void }) {
  const { answer, line } = evaluated;
  if (!answer) return null;
  const units = getCompatibleUnitGroups(answer.quantity.dimension).flatMap((group) => getGroupUnitsForSystem(group, unitSystem));
  return (
    <div className="chips">
      <UnitChip isSelected={line.unit === ""} label={undefined} onClick={() => onSelect("")} unit={copy.auto} />
      {units.map((unit) => (
        <UnitChip isSelected={line.unit === unit.symbol} key={unit.symbol} label={unitTitle(unit, language)} onClick={() => onSelect(unit.symbol)} unit={unit.symbol} />
      ))}
    </div>
  );
}
