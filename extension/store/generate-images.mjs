// Chrome ウェブストアの画像を作る。`pnpm extension:build` のあとに `pnpm extension:images`。
// パネルは拡張を読み込んだ Chromium の画面をそのまま写す（描き起こさない）。式の答えが変わったら止まる。
// スクリーンショットは言語ごとに5枚。タイル2枚はストアの仕様で言語を分けられないので、文を入れない。
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, "../dist");
const icon = `data:image/png;base64,${readFileSync(path.join(here, "../../assets/images/icon.png")).toString("base64")}`;

const HEADLINES = {
  en: {
    basic: ["Type the units.<br>Get the units.", "A calculator in Chrome's side panel."],
    linked: ["Change one line. The rest follows.", "#1 is the answer of line 1."],
    error: ["Unit mistakes,<br>explained.", "You see why, while you type."],
    unit: ["Click a unit<br>to convert.", "m/s to km/h in two clicks."],
    local: ["Stays in<br>your browser.", "No account. No page access. No data sent."],
  },
  ja: {
    basic: ["単位を付けたまま、<br>計算できる。", "Chrome のサイドパネルで使う電卓"],
    linked: ["1行直すと、続きの計算も変わる。", "#1 は1行目の答え"],
    error: ["単位の間違いを、<br>理由つきで表示。", "打っている途中に気付ける"],
    unit: ["単位を押すだけで<br>変換。", "m/s から km/h へ、2回のクリックで"],
    local: ["計算は、<br>ブラウザの中だけ。", "登録不要。ページを読まず、データも送信しない"],
  },
  es: {
    basic: ["Calcula con<br>las unidades.", "Una calculadora en el panel lateral de Chrome."],
    linked: ["Cambia una línea y se recalcula el resto.", "#1 es el resultado de la línea 1."],
    error: ["Errores de unidades,<br>explicados.", "Ves el motivo mientras escribes."],
    unit: ["Haz clic en la unidad<br>para convertir.", "De m/s a km/h en dos clics."],
    local: ["Todo queda en<br>tu navegador.", "Sin cuenta. No lee páginas ni envía datos."],
  },
  pt_BR: {
    basic: ["Calcule com<br>as unidades.", "Uma calculadora no painel lateral do Chrome."],
    linked: ["Mude uma linha e o resto se atualiza.", "#1 é o resultado da linha 1."],
    error: ["Erros de unidade,<br>explicados.", "Você vê o motivo enquanto digita."],
    unit: ["Clique na unidade<br>para converter.", "De m/s para km/h em dois cliques."],
    local: ["Tudo fica no<br>seu navegador.", "Sem conta. Não lê páginas nem envia dados."],
  },
  de: {
    basic: ["Rechnet mit<br>den Einheiten.", "Ein Rechner in der Seitenleiste von Chrome."],
    linked: ["Eine Zeile ändern, der Rest rechnet mit.", "#1 ist das Ergebnis von Zeile 1."],
    error: ["Einheitenfehler,<br>gleich erklärt.", "Den Grund siehst du schon beim Tippen."],
    unit: ["Einheit anklicken,<br>umrechnen.", "Von m/s zu km/h mit zwei Klicks."],
    local: ["Bleibt in<br>deinem Browser.", "Kein Konto. Liest keine Seiten, sendet keine Daten."],
  },
  fr: {
    basic: ["Calculez avec<br>les unités.", "Une calculatrice dans le panneau latéral de Chrome."],
    linked: ["Changez une ligne, la suite se recalcule.", "#1 est le résultat de la ligne 1."],
    error: ["Les erreurs d'unité,<br>expliquées.", "Vous voyez pourquoi pendant la saisie."],
    unit: ["Cliquez sur l'unité<br>pour convertir.", "De m/s à km/h en deux clics."],
    local: ["Tout reste dans<br>votre navigateur.", "Sans compte. Ne lit aucune page, n'envoie rien."],
  },
};

const SPEED = "(500m + 1km) ÷ 1min";
const ENERGY = (mass) => [`${mass} × 9.8m/s²`, "#1 × 3m", "#2 ÷ 10s"];
const BASIC = [SPEED, "2kg × 9.8m/s²", "1kΩ × 1mA", "470µF × 12V", "12V ÷ 4.7kΩ"];
const BASIC_ANSWERS = ["25 m/s", "19.6 N", "1 V", "5.64 mC", "2.55319 mA"];

const styles = `* { box-sizing: border-box; margin: 0 }
  body { background: #12587A; color: #fff; font-family: Inter, "Noto Sans JP", "WenQuanYi Zen Hei", sans-serif; overflow: hidden; position: relative }
  h1 { font-size: 52px; font-weight: 800; letter-spacing: -1px; line-height: 1.2 }
  :lang(ja) h1 { font-size: 48px; letter-spacing: 0; line-height: 1.35 }
  p { color: #C9E7F4; font-size: 24px; font-weight: 600; line-height: 1.4; margin-top: 24px; text-wrap: balance }
  img { display: block } .panel { box-shadow: 0 0 40px #0005 }
  .brand { align-items: center; display: flex; font-size: 26px; font-weight: 700; gap: 14px }
  .brand img { border-radius: 10px; height: 44px }`;
const fonts = '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@600;700;800&family=Noto+Sans+JP:wght@600;700;800&display=swap" rel="stylesheet">';

async function openExtension(locale) {
  const profile = mkdtempSync(path.join(tmpdir(), "unitcalc-"));
  const context = await chromium.launchPersistentContext(profile, {
    args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`, `--lang=${locale}`], channel: "chromium", colorScheme: "light", locale,
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const close = async () => { await context.close(); rmSync(profile, { force: true, recursive: true }); };
  return { close, context, url: `chrome-extension://${worker.url().split("/")[2]}/panel.html` };
}

// 倍率は貼り付ける大きさに合わせる。撮ったあとに拡大縮小しないので、文字がぼけない。
async function capturePanel({ context, url }, { active = 0, answers, colorScheme = "light", expressions, height, language, scale, steps }) {
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await session.send("Emulation.setDeviceMetricsOverride", { deviceScaleFactor: scale, height, mobile: false, width: 360 });
  await page.emulateMedia({ colorScheme });
  await page.goto(url);
  await page.waitForSelector("textarea");
  await page.evaluate(([lines, settings]) => globalThis.chrome.storage.local.set({ "unitcalc.sheet.v1": { lines, settings } }), [
    expressions.map((expression, index) => ({ expression, id: `line-${index}`, number: index + 1, unit: "" })),
    { digits: 6, language, textSize: "standard" },
  ]);
  await page.reload();
  await page.locator("textarea").nth(active).click();
  await page.keyboard.press("End");
  await steps?.(page);
  await page.mouse.move(0, 0);
  const shown = await page.$$eval(".line", (lines) => lines.map((line) => (line.querySelector(".answer")?.innerText ?? "").replace(/\s+/g, " ").replace(/^= /, "").replace(",", ".")));
  assert.deepEqual(shown, answers, `${language}: 答えが想定と違う`);
  const warning = await page.locator(".warning").allTextContents();
  const { data } = await session.send("Page.captureScreenshot", { format: "png" });
  await page.close();
  return { src: `data:image/png;base64,${data}`, warning };
}

async function render(context, file, width, height, body, lang = "en") {
  const page = await context.newPage();
  await page.setViewportSize({ height, width });
  await page.setContent(`<!doctype html><html lang="${lang}"><meta charset="utf-8">${fonts}<style>${styles} body { height: ${height}px; width: ${width}px }</style><body>${body}`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const clipped = await page.evaluate(() => [...document.querySelectorAll("h1, p, .copy")].some((element) => element.scrollWidth > element.clientWidth + 1));
  assert.ok(!clipped, `${file}: 文字がはみ出す`);
  mkdirSync(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file });
  await page.close();
}

const brand = `<div class="brand"><img src="${icon}">UnitCalc</div>`;
const besideHeadline = ([title, sub], src) => `<div class="copy" style="align-content:center;height:800px;left:64px;position:absolute;width:550px">${brand}<h1 style="margin-top:36px">${title}</h1><p>${sub}</p></div>
  <img class="panel" src="${src}" style="position:absolute;right:0;top:0">`;

async function screenshots(folder) {
  const locale = { en: "en-US", es: "es-ES", fr: "fr-FR", de: "de-DE", ja: "ja-JP", pt_BR: "pt-BR" }[folder];
  const language = folder.replace("_", "-");
  const extension = await openExtension(locale);
  const text = HEADLINES[folder];
  const full = { height: 445, language, scale: 1.8 };
  const half = { height: 430, language, scale: 1.4 };
  const save = (name, body) => render(extension.context, path.join(here, "images", folder, `${name}.png`), 1280, 800, body, language);
  const capture = (options) => capturePanel(extension, options);

  const basic = await capture({ ...full, active: 4, answers: BASIC_ANSWERS, expressions: BASIC });
  const before = await capture({ ...half, answers: ["19.6 N", "58.8 J", "5.88 W"], expressions: ENERGY("2kg") });
  const after = await capture({ ...half, answers: ["49 N", "147 J", "14.7 W"], expressions: ENERGY("5kg") });
  const error = await capture({ ...full, active: 2, answers: ["2.5 m", "5.1 cm", ""], expressions: ["2m + 50cm", "5cm + 1mm", "3m + 2kg"] });
  const unit = await capture({
    ...full, answers: ["90 km/h", "1.2 bar"], expressions: [SPEED, "60N ÷ 5cm²"],
    steps: async (page) => {
      await page.locator(".answer .unit").first().click();
      await page.locator(".chip", { hasText: /^km\/h$/ }).click();
    },
  });
  const local = await capture({ ...full, active: 3, answers: ["", "2.55319 mA", "25.5319 V", "200 Ω"], colorScheme: "dark", expressions: ["R = 4.7kΩ", "12V ÷ R", "#2 × 10kΩ", "R ÷ 23.5"] });

  await save("1-basic", besideHeadline(text.basic, basic.src));
  await save("2-linked-lines", `<div class="copy" style="padding:44px 64px 0"><h1 style="font-size:44px">${text.linked[0]}</h1><p style="margin-top:10px">${text.linked[1]}</p></div>
    <img class="panel" src="${before.src}" style="left:64px;position:absolute;top:198px"><div style="font-size:72px;font-weight:800;left:568px;position:absolute;text-align:center;top:430px;width:144px">→</div>
    <img class="panel" src="${after.src}" style="position:absolute;right:64px;top:198px">`);
  await save("3-unit-mistakes", besideHeadline(text.error, error.src));
  await save("4-convert", besideHeadline(text.unit, unit.src));
  await save("5-local", besideHeadline(text.local, local.src));
  await extension.close();
  console.log(folder, error.warning[0]);
}

async function tiles() {
  const extension = await openExtension("en-US");
  const { src } = await capturePanel(extension, { active: 4, answers: BASIC_ANSWERS, expressions: BASIC, height: 312, language: "en", scale: 1.8 });
  const save = (name, width, height, body) => render(extension.context, path.join(here, "images", `${name}.png`), width, height, body);
  const formula = (size) => `<div style="font:700 ${size}px 'DejaVu Sans Mono',monospace;margin-top:${size * 0.7}px;white-space:nowrap">1kΩ × 1mA = 1V</div>`;
  await save("small-tile-440x280", 440, 280, `<div style="align-content:center;height:280px;text-align:center"><img src="${icon}" style="border-radius:22px;height:100px;margin:0 auto 14px"><h1 style="font-size:44px">UnitCalc</h1>${formula(25)}</div>`);
  await save("marquee-1400x560", 1400, 560, `<div style="align-items:center;display:flex;gap:36px;height:560px;padding-left:80px"><img src="${icon}" style="border-radius:36px;height:170px"><div><h1 style="font-size:84px">UnitCalc</h1>${formula(38)}</div></div>
    <img class="panel" src="${src}" style="position:absolute;right:0;top:0">`);
  await extension.close();
}

await Promise.all([...Object.keys(HEADLINES).map(screenshots), tiles()]);
