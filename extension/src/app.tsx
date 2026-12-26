import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";

import type { PinnedUnit } from "@/hooks/use-unit-rail";
import { VALUE_FORMS } from "@/lib/answer-forms";
import { CALCULATOR_TEXT_METRICS } from "@/lib/expression-text-size";
import { lineReference } from "@/lib/history-auto-constants";
import { LANGUAGE_META } from "@/lib/i18n";

import { COPY } from "./copy";
import { LineRow, type Caret } from "./line-row";
import { onStateChangedElsewhere, saveState, unitSystem, type PanelState } from "./settings";
import { SettingsView } from "./settings-view";
import { createLine, evaluateSheet, nextNumber, normalizeTyped, NOTATIONS, type Notation, type SheetLine } from "./sheet";
import { AnswerUnits, ExpressionUnits, keepFocus } from "./unit-chips";

const EXAMPLE = ["R = 4.7kΩ", "12V / R", "#2 × 10kΩ"];

/** 確認は上端、案内は下端に出す。`undo` は削除前の行で、次に何か書き換えたら案内ごと消える。 */
type Notice = { kind: "confirmClear" } | { kind: "message"; text: string; undo?: SheetLine[] };

/** 押した単位の候補。式の単位は、式が書き換わったら範囲がずれるので無効になる。 */
type UnitMenu = { kind: "answer"; id: string } | { kind: "expression"; id: string; expression: string; unit: PinnedUnit };

export function App({ initial }: { initial: PanelState }) {
  const [state, setState] = useState(initial);
  const { lines, settings } = state;
  const [isSettingsOpen, setSettingsOpen] = useState(false);
  const [activeId, setActiveId] = useState(() => initial.lines.at(-1)?.id ?? "");
  const [caret, setCaret] = useState<Caret>({ start: 0, end: 0 });
  const [isComposing, setComposing] = useState(false);
  const [unitMenu, setUnitMenu] = useState<UnitMenu | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const fields = useRef(new Map<string, HTMLTextAreaElement>());
  const pendingFocus = useRef<{ id: string; caret: number } | null>({ id: activeId, caret: Infinity });

  const copy = COPY[settings.language];
  const { locale } = LANGUAGE_META[settings.language];
  const evaluated = useMemo(() => evaluateSheet(lines, { locale, maxDigits: settings.digits, notation: settings.notation, system: unitSystem }), [lines, locale, settings.digits, settings.notation]);
  const activeIndex = Math.max(0, lines.findIndex((line) => line.id === activeId));
  const active = lines[activeIndex];

  useEffect(() => onStateChangedElsewhere((next) => {
    setState(next);
    // 古い行を持った「元に戻す」を残すと、別のパネルで書いた行を消してしまう。
    setNotice(null);
    setUnitMenu(null);
  }), []);
  useEffect(() => { document.documentElement.lang = settings.language; }, [settings.language]);
  useLayoutEffect(() => {
    const target = pendingFocus.current;
    const field = target && fields.current.get(target.id);
    if (!target || !field) return;
    pendingFocus.current = null;
    field.focus();
    const position = Math.min(target.caret, field.value.length);
    field.setSelectionRange(position, position);
  });

  const commit = (next: Partial<PanelState>) => {
    const merged = { ...state, ...next };
    setState(merged);
    void saveState(merged);
  };
  const focusLine = (id: string, position = Infinity) => {
    pendingFocus.current = { id, caret: position };
    setActiveId(id);
  };
  const changeLines = (next: SheetLine[], message: Notice | null = null) => {
    commit({ lines: next });
    setNotice(message);
    setUnitMenu(null);
  };
  const updateLine = (id: string, patch: Partial<SheetLine>) => lines.map((line) => (line.id === id ? { ...line, ...patch } : line));

  const changeExpression = (id: string, text: string, nextCaret: Caret, composing: boolean) => {
    // 変換の途中で文字を差し替えると IME が壊れるので、確定してから半角にそろえる。
    const expression = composing ? text : normalizeTyped(text, locale);
    const position = composing ? nextCaret.end : normalizeTyped(text.slice(0, nextCaret.end), locale).length;
    if (expression !== text) pendingFocus.current = { id, caret: position };
    setComposing(composing);
    setCaret(expression === text ? nextCaret : { start: position, end: position });
    changeLines(updateLine(id, { expression }));
  };

  /** 入力欄に打ったのと同じ扱いで文字を入れる（Ctrl+Z で戻せる）。 */
  const insertText = (id: string, text: string, range?: Caret) => {
    const field = fields.current.get(id);
    if (!field) return;
    field.focus();
    if (range) field.setSelectionRange(range.start, range.end);
    document.execCommand("insertText", false, text);
  };

  /** 式の中を押した。単位の上ならその単位を替える候補を開き、もう一度押すか、ほかの所を押すと閉じる。 */
  const pressExpression = (line: SheetLine, unit: PinnedUnit | null) => {
    const isOpen = unitMenu?.kind === "expression" && unitMenu.id === line.id && unitMenu.unit.start === unit?.start;
    if (!unit || isOpen) {
      setUnitMenu(null);
      return;
    }
    fields.current.get(line.id)?.setSelectionRange(unit.end, unit.end);
    setCaret({ start: unit.end, end: unit.end });
    setUnitMenu({ kind: "expression", id: line.id, expression: line.expression, unit });
  };

  const applyExpressionUnit = (id: string, symbol: string, { end, start }: Caret, isPinned: boolean) => {
    insertText(id, symbol, { start, end });
    const field = fields.current.get(id);
    // 替えたあとも開いたままにして、続けて選び直せるようにする。
    if (isPinned && field) setUnitMenu({ kind: "expression", id, expression: field.value, unit: { start, end: start + symbol.length, text: symbol, canonical: symbol, isUnknown: false } });
  };

  const deleteLine = (index: number, message: Notice | null) => {
    const target = lines[index];
    const rest = lines.filter((line) => line.id !== target.id);
    const next = rest.length ? rest : [createLine(1)];
    changeLines(next, message);
    if (target.id === active.id) focusLine(next[Math.max(0, index - 1)].id);
  };

  const startNewLine = () => {
    const last = lines[lines.length - 1];
    if (!last.expression.trim()) {
      focusLine(last.id);
      return;
    }
    const line = createLine(nextNumber(lines));
    changeLines([...lines, line]);
    focusLine(line.id);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>, index: number) => {
    if (event.nativeEvent.isComposing) return;
    const field = event.currentTarget;
    const previous = lines[index - 1];
    const next = lines[index + 1];
    if (event.key === "Enter") {
      event.preventDefault();
      if (next) focusLine(next.id);
      else startNewLine();
      return;
    }
    if (event.key === "Backspace" && !field.value && lines.length > 1) {
      event.preventDefault();
      deleteLine(index, null);
      return;
    }
    if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    // 折り返した行の中では、先頭・末尾に着くまで普通の上下移動に任せる。
    const isWrapped = field.clientHeight > parseFloat(getComputedStyle(field).lineHeight) * 1.5;
    const position = field.selectionStart;
    if (event.key === "ArrowUp" && previous && (!isWrapped || position === 0)) {
      event.preventDefault();
      focusLine(previous.id, position);
    } else if (event.key === "ArrowDown" && next && (!isWrapped || position === field.value.length)) {
      event.preventDefault();
      focusLine(next.id, position);
    }
  };

  /** 複数行の貼り付け。1行目はカーソルの位置へ、残りはいちばん下へ1行ずつ足す。 */
  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>, id: string) => {
    const [first, ...rest] = event.clipboardData.getData("text").split(/\r?\n/).map((text) => normalizeTyped(text, locale).trim()).filter(Boolean);
    if (!rest.length) return;
    event.preventDefault();
    const { selectionEnd, selectionStart, value } = event.currentTarget;
    const edited = updateLine(id, { expression: value.slice(0, selectionStart) + first + value.slice(selectionEnd) });
    const last = edited[edited.length - 1];
    const next = last.expression.trim() ? edited : edited.slice(0, -1);
    for (const expression of rest) next.push(createLine(nextNumber(next), expression));
    changeLines(next);
    focusLine(next[next.length - 1].id);
  };

  const copyAnswer = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setNotice({ kind: "message", text: copy.copied });
  };

  const clearAll = () => {
    const line = createLine(1);
    changeLines([line], { kind: "message", text: copy.allDeleted, undo: lines });
    focusLine(line.id);
  };

  const insertExample = () => {
    const example = EXAMPLE.map((expression, index) => createLine(index + 1, expression));
    changeLines(example);
    focusLine(example[example.length - 1].id);
  };

  // どの行にも効かない読み方は押せなくする（押しても何も変わらない）。
  const offered = new Set(evaluated.flatMap(({ answer }) => answer?.offers ?? []));
  const notationLabel = (id: Notation) => (id === "exact" ? copy.fraction : id === "scientific" ? "10ⁿ" : id === "decimal" || id === "significant" ? copy.notations[id] : id);
  // 進数は整数の答えがあるときだけ並べる。ほかはいつも同じ位置に置き、使えないときは押せなくする。
  const shownNotations = NOTATIONS.filter((id) => VALUE_FORMS.some((form) => form === id) || id === settings.notation || offered.has(id));

  const isEmpty = lines.every((line) => !line.expression.trim());
  const metrics = CALCULATOR_TEXT_METRICS[settings.textSize];

  return (
    <div className="panel" style={{ "--text-size": `${metrics.fontSize - 4}px`, "--line-height": `${metrics.lineHeight - 4}px` } as React.CSSProperties}>
      {/* 確認は押したボタンと同じ場所に出す。パネルは縦に長く、下端に出すと気付かれない。 */}
      {notice?.kind === "confirmClear" ? (
        <header className="confirm" role="alert">
          <h1>{copy.confirmClear}</h1>
          <button className="text-button danger" onClick={clearAll} type="button">{copy.clearAll}</button>
          <button className="text-button" onClick={() => setNotice(null)} type="button">{copy.cancel}</button>
        </header>
      ) : (
        <header>
          <h1>{isSettingsOpen ? copy.settings : "UnitCalc"}</h1>
          {isSettingsOpen || isEmpty ? null : <button className="text-button" onClick={() => setNotice({ kind: "confirmClear" })} type="button">{copy.clearAll}</button>}
          <button className="text-button" onClick={() => { pendingFocus.current = isSettingsOpen ? { id: active.id, caret: Infinity } : null; setNotice(null); setSettingsOpen(!isSettingsOpen); }} type="button">
            {isSettingsOpen ? copy.back : copy.settings}
          </button>
        </header>
      )}
      {isSettingsOpen ? null : (
        <div aria-label={copy.notation} className="notations" role="group">
          {shownNotations.map((id) => (
            <button aria-pressed={id === settings.notation} disabled={id !== "decimal" && id !== settings.notation && !offered.has(id)} key={id} onClick={() => commit({ settings: { ...settings, notation: id } })} onMouseDown={keepFocus} title={copy.notations[id]} type="button">
              {notationLabel(id)}
            </button>
          ))}
        </div>
      )}
      {isSettingsOpen ? <SettingsView copy={copy} onChange={(next) => commit({ settings: next })} settings={settings} /> : (
        <main className="sheet" onClick={(event) => { if (event.target === event.currentTarget) startNewLine(); }}>
          <ol>
            {evaluated.map((item, index) => {
              const { answer, line } = item;
              const isActive = line.id === active.id;
              const isUnitMenuOpen = unitMenu?.kind === "answer" && unitMenu.id === line.id && answer !== null;
              const pinnedUnit = unitMenu?.kind === "expression" && unitMenu.id === line.id && unitMenu.expression === line.expression ? unitMenu.unit : null;
              const reference = lineReference(line.number);
              return (
                <LineRow
                  canInsertReference={index < activeIndex && answer !== null}
                  copy={copy}
                  evaluated={item}
                  fieldRef={(element) => { if (element) fields.current.set(line.id, element); else fields.current.delete(line.id); }}
                  isActive={isActive}
                  isComposing={isComposing}
                  isUnitMenuOpen={isUnitMenuOpen}
                  key={line.id}
                  language={settings.language}
                  onChange={(text, nextCaret, composing) => changeExpression(line.id, text, nextCaret, composing)}
                  onComposing={setComposing}
                  onCopy={(text) => void copyAnswer(text)}
                  onDelete={() => deleteLine(index, line.expression.trim() ? { kind: "message", text: copy.lineDeleted(reference), undo: lines } : null)}
                  onInsertReference={() => insertText(active.id, reference)}
                  onKeyDown={(event) => handleKeyDown(event, index)}
                  onPaste={(event) => handlePaste(event, line.id)}
                  onPressExpression={(unit) => pressExpression(line, unit)}
                  onSelect={(nextCaret) => {
                    // カーソルが動いたら、開いていた候補はもう今の場所のものではない。
                    if (!isActive || nextCaret.start !== caret.start || nextCaret.end !== caret.end) setUnitMenu(null);
                    setActiveId(line.id);
                    setCaret(nextCaret);
                  }}
                  onToggleUnitMenu={() => setUnitMenu(isUnitMenuOpen ? null : { kind: "answer", id: line.id })}
                  pinnedUnit={pinnedUnit}
                >
                  {isUnitMenuOpen ? <AnswerUnits copy={copy} evaluated={item} language={settings.language} onSelect={(unit) => { commit({ lines: updateLine(line.id, { unit }) }); setNotice(null); }} />
                    : isActive && line.expression.trim() ? <ExpressionUnits copy={copy} evaluated={item} key={pinnedUnit?.start} language={settings.language} onApply={(symbol, range) => applyExpressionUnit(line.id, symbol, range, pinnedUnit !== null)} others={evaluated} pinnedUnit={pinnedUnit} selection={caret} />
                    : null}
                </LineRow>
              );
            })}
          </ol>
          {isEmpty ? (
            <section className="empty">
              <h2>{copy.emptyTitle}</h2>
              <p>{copy.emptyBody}</p>
              <button className="primary" onClick={insertExample} type="button">{copy.example}</button>
            </section>
          ) : null}
        </main>
      )}
      {notice?.kind === "message" ? (
        <footer role="status">
          <span>{notice.text}</span>
          {notice.undo ? <button className="text-button" onClick={() => { if (notice.undo) changeLines(notice.undo); }} type="button">{copy.undo}</button> : null}
        </footer>
      ) : null}
    </div>
  );
}
