import type { ReactNode } from "react";

import { EXPRESSION_TEXT_SIZES, parseStoredExpressionTextSize } from "@/lib/expression-text-size";
import { APP_LANGUAGES, isAppLanguage, LANGUAGE_META } from "@/lib/i18n";
import { RESULT_DIGITS_OPTIONS } from "@/lib/result-digits";
import { RESULT_DIGITS_UNLIMITED } from "@/lib/units";

import type { Copy } from "./copy";
import type { Settings } from "./settings";

const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.app.siunitcalculator";

function Field({ children, label, onChange, value }: { children: ReactNode; label: string; onChange: (value: string) => void; value: string }) {
  return (
    <label className="setting">
      <span>{label}</span>
      <select onChange={(event) => onChange(event.target.value)} value={value}>{children}</select>
    </label>
  );
}

export function SettingsView({ copy, onChange, settings }: { copy: Copy; onChange: (settings: Settings) => void; settings: Settings }) {
  return (
    <main className="settings">
      <Field label={copy.language} onChange={(value) => { if (isAppLanguage(value)) onChange({ ...settings, language: value }); }} value={settings.language}>
        {APP_LANGUAGES.map((id) => <option key={id} value={id}>{LANGUAGE_META[id].endonym}</option>)}
      </Field>
      <Field label={copy.digits} onChange={(value) => onChange({ ...settings, digits: Number(value) })} value={String(settings.digits)}>
        {RESULT_DIGITS_OPTIONS.map((digits) => <option key={digits} value={digits}>{digits === RESULT_DIGITS_UNLIMITED ? copy.digitsUnlimited : copy.digitsOption(digits)}</option>)}
      </Field>
      <Field label={copy.textSize} onChange={(value) => onChange({ ...settings, textSize: parseStoredExpressionTextSize(value) })} value={settings.textSize}>
        {EXPRESSION_TEXT_SIZES.map((size) => <option key={size} value={size}>{copy[size]}</option>)}
      </Field>
      <section className="play">
        <h2>{copy.playTitle}</h2>
        <p>{copy.playBody}</p>
        <a href={PLAY_STORE_URL} rel="noreferrer" target="_blank">{copy.playLink}</a>
      </section>
      <p className="muted">{copy.privacy}</p>
      <p className="muted">{copy.version(chrome.runtime.getManifest().version)}</p>
    </main>
  );
}
