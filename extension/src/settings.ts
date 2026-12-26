import { DEFAULT_EXPRESSION_TEXT_SIZE, parseStoredExpressionTextSize, type ExpressionTextSize } from "@/lib/expression-text-size";
import { isAppLanguage, resolveDeviceLanguage, type AppLanguage } from "@/lib/i18n";
import { resolveDefaultMeasuringStandard, resolveDefaultUnitSystem } from "@/lib/locale-defaults";
import { DEFAULT_RESULT_DIGITS, parseStoredResultDigits } from "@/lib/result-digits";
import { setMeasuringStandard } from "@/lib/units";

import { NOTATIONS, parseLines, type Notation, type SheetLine } from "./sheet";

export type Settings = { language: AppLanguage; digits: number; notation: Notation; textSize: ExpressionTextSize };
export type PanelState = { lines: SheetLine[]; settings: Settings };

const browserLocale = new Intl.Locale(navigator.language);
const region = { regionCode: browserLocale.region };
const defaultLanguage = resolveDeviceLanguage(navigator.language, browserLocale.language);

export const unitSystem = resolveDefaultUnitSystem(region);
setMeasuringStandard(resolveDefaultMeasuringStandard(region, defaultLanguage));

const STORAGE_KEY = "unitcalc.sheet.v1";
// ウィンドウごとにパネルが1つずつ開く。自分の書き込みの通知と、別のパネルの書き込みを見分ける。
const writer = crypto.randomUUID();

function parseState(value: unknown): PanelState {
  const stored = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const settings = (typeof stored.settings === "object" && stored.settings !== null ? stored.settings : {}) as Record<string, unknown>;
  return {
    lines: parseLines(stored.lines),
    settings: {
      language: isAppLanguage(settings.language) ? settings.language : defaultLanguage,
      digits: settings.digits === undefined ? DEFAULT_RESULT_DIGITS : parseStoredResultDigits(String(settings.digits)),
      notation: NOTATIONS.find((notation) => notation === settings.notation) ?? "decimal",
      textSize: typeof settings.textSize === "string" ? parseStoredExpressionTextSize(settings.textSize) : DEFAULT_EXPRESSION_TEXT_SIZE,
    },
  };
}

export const loadState = async () => parseState((await chrome.storage.local.get(STORAGE_KEY))[STORAGE_KEY]);

export const saveState = (state: PanelState) => chrome.storage.local.set({ [STORAGE_KEY]: { ...state, writer } });

export function onStateChangedElsewhere(listener: (state: PanelState) => void) {
  chrome.storage.onChanged.addListener((changes, area) => {
    const value = changes[STORAGE_KEY]?.newValue;
    if (area === "local" && value && (value as { writer?: unknown }).writer !== writer) listener(parseState(value));
  });
}
