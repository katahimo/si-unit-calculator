import { useRef, type ClipboardEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";

import type { PinnedUnit } from "@/hooks/use-unit-rail";
import { isDiagnosableInputError } from "@/lib/calculator-input";
import { lineReference } from "@/lib/history-auto-constants";
import type { AppLanguage } from "@/lib/i18n";
import { unitErrorMessage } from "@/lib/unit-errors";

import type { Copy } from "./copy";
import type { EvaluatedLine } from "./sheet";
import { keepFocus } from "./unit-chips";

export type Caret = { start: number; end: number };

export function LineRow({ canInsertReference, children, copy, evaluated, fieldRef, isActive, isComposing, isUnitMenuOpen, language, onChange, onComposing, onCopy, onDelete, onInsertReference, onKeyDown, onPaste, onPressExpression, onSelect, onToggleUnitMenu, pinnedUnit }: {
  canInsertReference: boolean;
  children: ReactNode;
  copy: Copy;
  evaluated: EvaluatedLine;
  fieldRef: (element: HTMLTextAreaElement | null) => void;
  isActive: boolean;
  isComposing: boolean;
  isUnitMenuOpen: boolean;
  language: AppLanguage;
  onChange: (text: string, caret: Caret, isComposing: boolean) => void;
  onComposing: (isComposing: boolean) => void;
  onCopy: (text: string) => void;
  onDelete: () => void;
  onInsertReference: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
  /** 押した所の単位。単位以外なら null。 */
  onPressExpression: (unit: PinnedUnit | null) => void;
  onSelect: (caret: Caret) => void;
  onToggleUnitMenu: () => void;
  pinnedUnit: PinnedUnit | null;
}) {
  const { analysis, answer, error, line } = evaluated;
  const reference = lineReference(line.number);
  // 打っている行では、書きかけなだけの誤り（閉じ括弧待ちなど）を出さない。
  const warning = error && !(isActive && (isComposing || !isDiagnosableInputError(error))) ? unitErrorMessage(error, language) ?? error.message : null;
  const caretOf = ({ selectionEnd, selectionStart }: HTMLTextAreaElement): Caret => ({ start: selectionStart, end: selectionEnd });
  const pressedUnit = useRef<PinnedUnit | null>(null);
  // 押した単位は、押し下げた時点で覚える。離すまでに上の行の候補が閉じて、この行が上へずれることがある。
  const rememberPressedUnit = ({ clientX, clientY, currentTarget, detail, shiftKey }: MouseEvent<HTMLTextAreaElement>) => {
    // 選択範囲の中を押すと、Chrome は click のあとまで選択を解かず、範囲選択と見分けられない。
    if (detail === 1 && !shiftKey) currentTarget.setSelectionRange(currentTarget.selectionEnd, currentTarget.selectionEnd);
    // 文字は、透明な入力欄の下に敷いた色分けの側から探す。
    const token = document.elementsFromPoint(clientX, clientY).find((element) => element.matches(".tokens > .unit, .tokens > .unknown-unit"));
    const segment = analysis.segments.find(({ start }) => token instanceof HTMLElement && token.dataset.start === String(start));
    pressedUnit.current = segment ? { canonical: segment.canonical, end: segment.end, isUnknown: segment.kind === "unknown-unit", start: segment.start, text: segment.text } : null;
  };
  return (
    <li className={isActive ? "line active" : "line"}>
      <button aria-label={copy.insertLine(reference)} className="line-number" disabled={!canInsertReference} onClick={onInsertReference} onMouseDown={keepFocus} tabIndex={-1} title={canInsertReference ? copy.insertLine(reference) : undefined} type="button">
        {reference}
      </button>
      <div className="body">
        {/* 色分けした文字の上に、透明な文字の入力欄を重ねる。折り返しと高さは下の文字が決める。 */}
        <div className="field">
          <div aria-hidden className="tokens">
            {analysis.segments.map((segment) => <span className={segment.start === pinnedUnit?.start ? `${segment.kind} pinned` : segment.kind} data-start={segment.start} key={segment.start}>{segment.text}</span>)}
            {"\u200b"}
          </div>
          <textarea
            aria-invalid={warning !== null}
            aria-label={copy.lineLabel(reference)}
            autoCapitalize="off"
            autoComplete="off"
            onChange={(event) => onChange(event.target.value, caretOf(event.target), (event.nativeEvent as InputEvent).isComposing)}
            onClick={({ currentTarget }) => { if (currentTarget.selectionStart === currentTarget.selectionEnd) onPressExpression(pressedUnit.current); }}
            onCompositionEnd={(event) => onChange(event.currentTarget.value, caretOf(event.currentTarget), false)}
            onCompositionStart={() => onComposing(true)}
            onKeyDown={onKeyDown}
            onMouseDown={rememberPressedUnit}
            onPaste={onPaste}
            onSelect={(event) => onSelect(caretOf(event.currentTarget))}
            ref={fieldRef}
            rows={1}
            spellCheck={false}
            value={line.expression}
          />
        </div>
        {answer?.value ? (
          <span className="answer">
            <span className="result">
              <button className="value" onClick={() => onCopy(answer.text)} onMouseDown={keepFocus} title={copy.copyAnswer} type="button">{answer.prefix}{answer.value}{answer.exponent === null ? null : <sup>{String(answer.exponent).replace("-", "−")}</sup>}</button>
              {answer.unitLabel ? (
                <button aria-expanded={isUnitMenuOpen} className="unit" onClick={onToggleUnitMenu} onMouseDown={keepFocus} title={copy.changeUnit} type="button">{answer.unitLabel}</button>
              ) : null}
            </span>
            {answer.timeBreakdown ? (
              <button className="breakdown" onClick={() => onCopy(answer.timeBreakdown ?? "")} onMouseDown={keepFocus} title={copy.copyAnswer} type="button">{answer.timeBreakdown}</button>
            ) : null}
          </span>
        ) : null}
      </div>
      <button aria-label={copy.deleteLine(reference)} className="delete" onClick={onDelete} onMouseDown={keepFocus} tabIndex={-1} title={copy.deleteLine(reference)} type="button">×</button>
      {warning ? <p className="warning" role="status">{warning}</p> : null}
      {children}
    </li>
  );
}
