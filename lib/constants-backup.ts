import { parseCustomUnitsField, type CustomUnit } from "@/lib/custom-units";
import { type AppLanguage } from "@/lib/i18n";
import type { SavedConstant } from "@/lib/units";

// このモジュールは入り口（parseConstantsBackup）が1個だけの浅いモジュールなので、
// lib/units.tsのようにエラーコード化して表示側で翻訳する方式ではなく、
// 呼び出し元から言語を直接受け取ってこの場でメッセージを組み立てる。
const EN_BACKUP_MESSAGES = {
  unreadable: "Could not read the constants backup. Check that it is valid JSON.",
  invalidFormat: "The constants backup format is invalid.",
  unsupportedFile: "This file is not a supported constants backup.",
  invalidConstants: "The backup contains invalid constants.",
  duplicateSymbols: "The backup contains duplicate constant symbols.",
};
const BACKUP_MESSAGES: Record<AppLanguage, typeof EN_BACKUP_MESSAGES> = {
  en: EN_BACKUP_MESSAGES,
  ja: {
    unreadable: "定数バックアップを読み取れません。JSON形式を確認してください。",
    invalidFormat: "定数バックアップの形式が正しくありません。",
    unsupportedFile: "このファイルは対応している定数バックアップではありません。",
    invalidConstants: "バックアップに無効な定数が含まれています。",
    duplicateSymbols: "バックアップ内で定数記号が重複しています。",
  },
  es: {
    unreadable: "No se pudo leer la copia de seguridad de constantes. Comprueba que sea un JSON válido.",
    invalidFormat: "El formato de la copia de seguridad de constantes no es válido.",
    unsupportedFile: "Este archivo no es una copia de seguridad de constantes admitida.",
    invalidConstants: "La copia de seguridad contiene constantes no válidas.",
    duplicateSymbols: "La copia de seguridad contiene símbolos de constante duplicados.",
  },
  "pt-BR": {
    unreadable: "Não foi possível ler o backup de constantes. Verifique se é um JSON válido.",
    invalidFormat: "O formato do backup de constantes é inválido.",
    unsupportedFile: "Este arquivo não é um backup de constantes compatível.",
    invalidConstants: "O backup contém constantes inválidas.",
    duplicateSymbols: "O backup contém símbolos de constante duplicados.",
  },
  de: {
    unreadable: "Das Konstanten-Backup konnte nicht gelesen werden. Prüfe, ob es sich um gültiges JSON handelt.",
    invalidFormat: "Das Format des Konstanten-Backups ist ungültig.",
    unsupportedFile: "Diese Datei ist kein unterstütztes Konstanten-Backup.",
    invalidConstants: "Das Backup enthält ungültige Konstanten.",
    duplicateSymbols: "Das Backup enthält doppelte Konstantensymbole.",
  },
  fr: {
    unreadable: "Impossible de lire la sauvegarde des constantes. Vérifiez qu'il s'agit d'un JSON valide.",
    invalidFormat: "Le format de la sauvegarde des constantes n'est pas valide.",
    unsupportedFile: "Ce fichier n'est pas une sauvegarde de constantes prise en charge.",
    invalidConstants: "La sauvegarde contient des constantes non valides.",
    duplicateSymbols: "La sauvegarde contient des symboles de constante en double.",
  },
};

export const CONSTANTS_BACKUP_FORMAT = "si-unit-calculator.constants";
export const CONSTANTS_BACKUP_VERSION = 1;

export type ImportedConstant = Pick<SavedConstant, "symbol" | "expression" | "createdAt">;

export type ConstantsBackup = {
  format: typeof CONSTANTS_BACKUP_FORMAT;
  version: typeof CONSTANTS_BACKUP_VERSION;
  exportedAt: string;
  constants: ImportedConstant[];
  /**
   * 任意フィールド。version は 1 のまま据え置いているので、これが無い古いバックアップファイルも
   * 引き続き読める（version を上げると古いアプリがファイルごと弾いてしまうため、既存の
   * バージョニングは変えない方針。lib/notebooks-backup.tsのpresetOverridesと同じ判断）。
   * 定数の定義式が自作単位（例: "2shaku"）を参照している場合、この情報が無いと別端末で
   * 取り込みが失敗する（記号が未定義になるため）。空配列のときはフィールド自体を出さない。
   */
  customUnits?: CustomUnit[];
};

export type ParsedConstantsBackup = {
  constants: ImportedConstant[];
  /** customUnitsが無い（この機能の導入前の）古いファイルでは常に空配列になる。 */
  customUnits: CustomUnit[];
};

function isImportedConstant(value: unknown): value is ImportedConstant {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ImportedConstant>;
  return typeof candidate.symbol === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(candidate.symbol) && typeof candidate.expression === "string" && candidate.expression.trim().length > 0 && typeof candidate.createdAt === "string";
}

export function createConstantsBackup(constants: SavedConstant[], customUnits: CustomUnit[] = [], exportedAt = new Date().toISOString()): ConstantsBackup {
  return {
    format: CONSTANTS_BACKUP_FORMAT,
    version: CONSTANTS_BACKUP_VERSION,
    exportedAt,
    constants: constants.map(({ symbol, expression, createdAt }) => ({ symbol, expression, createdAt })),
    // 空配列をわざわざ書き出さない（自作単位を使っていないユーザーのバックアップは
    // 今までと同じ形にする）。
    ...(customUnits.length > 0 ? { customUnits: customUnits.map(({ symbol, expression, scale, offset, dimension }) => ({ symbol, expression, scale, offset, dimension })) } : {}),
  };
}

export function serializeConstantsBackup(constants: SavedConstant[], customUnits: CustomUnit[] = [], exportedAt?: string) {
  return JSON.stringify(createConstantsBackup(constants, customUnits, exportedAt), null, 2);
}

export function parseConstantsBackup(raw: string, language: AppLanguage): ParsedConstantsBackup {
  const messages = BACKUP_MESSAGES[language];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(messages.unreadable);
  }
  if (!parsed || typeof parsed !== "object") throw new Error(messages.invalidFormat);
  const backup = parsed as Partial<ConstantsBackup>;
  if (backup.format !== CONSTANTS_BACKUP_FORMAT || backup.version !== CONSTANTS_BACKUP_VERSION || !Array.isArray(backup.constants)) {
    throw new Error(messages.unsupportedFile);
  }
  if (!backup.constants.every(isImportedConstant)) throw new Error(messages.invalidConstants);
  const symbols = backup.constants.map((item) => item.symbol);
  if (new Set(symbols).size !== symbols.length) throw new Error(messages.duplicateSymbols);
  // customUnitsは任意フィールドなので無くても既存どおり読める。壊れた要素はファイル全体を
  // 無効にせず、その要素だけを黙って捨てる（定数本体は取り込めるべきなので）。
  const customUnits = parseCustomUnitsField(backup.customUnits);
  return { constants: backup.constants, customUnits };
}
