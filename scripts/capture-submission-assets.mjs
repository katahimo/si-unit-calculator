#!/usr/bin/env node
// ストア掲載用スクリーンショットを Web 版（`npx expo export --platform web` の出力）から自動撮影する。
//
// なぜ Web 版なのか: この環境には Android 実機もエミュレータも無い。素材はあくまで暫定
// （provisional）で、提出前に Android 実機で撮り直す前提（submission-assets/README.md を参照）。
//
// 使い方:
//   npx expo export --platform web        # dist/ を作る（このスクリプトは dist/ を作らない）
//   node scripts/capture-submission-assets.mjs                       # 6言語 × 全カット
//   node scripts/capture-submission-assets.mjs --lang de,fr
//   node scripts/capture-submission-assets.mjs --lang ja --only 10-exact-fraction,11-exact-pi
//   node scripts/capture-submission-assets.mjs --headed   # 目視デバッグ用
//
// 書き出し先が dist/ でないときは CAPTURE_DIST で指定する。
import { createServer } from "node:http";
import { createReadStream, existsSync, mkdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const DIST = process.env.CAPTURE_DIST ? resolve(process.env.CAPTURE_DIST) : join(ROOT, "dist");
const OUT_DIR = join(ROOT, "submission-assets", "screenshots");

// 1080×2160px。CSS 側は実機に近い 360×720 で、掲載ページの縮小表示でも式が読める大きさになる。
// 縦横比 2:1 は Play のスマートフォン用画像の上限。
const VIEWPORT = { width: 360, height: 720 };
const SCALE = 3;

// **固定のプロファイルで1回だけ起動する。** Windows の Chromium は新しいプロファイルで起動するたびに
// 空のパスワードでログオンを試し、続くとアカウントがロックされる。
const PROFILE_DIR = process.env.CAPTURE_PROFILE_DIR ?? join(homedir(), "AppData", "Local", "headless-browser-profile", "chrome");
const LANGUAGE_KEY = "si-unit-calculator.language.v1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".map": "application/json; charset=utf-8",
};

// expo-router の静的書き出しは `/pro` を `pro.html` として出す。拡張子なしのパスを
// そのまま返すと 404 画面になるので、`.html` へフォールバックさせる。
function startDistServer(root = DIST) {
  if (!existsSync(root)) {
    throw new Error(`dist が見つかりません: ${root}\n先に \`npx expo export --platform web\` を実行してください。`);
  }
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith("/")) pathname += "index.html";
    const candidates = [pathname, `${pathname}.html`, join(pathname, "index.html")];
    for (const candidate of candidates) {
      const filePath = join(root, candidate);
      if (!filePath.startsWith(root)) continue;
      if (!existsSync(filePath) || !statSync(filePath).isFile()) continue;
      res.writeHead(200, { "content-type": MIME[extname(filePath)] ?? "application/octet-stream" });
      createReadStream(filePath).pipe(res);
      return;
    }
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  });
  return new Promise((resolvePromise) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolvePromise({ origin: `http://127.0.0.1:${port}`, close: () => new Promise((done) => server.close(done)) });
    });
  });
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// 画面の文言をそのまま正規表現に埋めるので、記号を必ずエスケープする。
// pt-BR の言語名「Português (Brasil)」の括弧をそのまま渡すとグループ扱いになり、
// 「: Português Brasil」を探しに行って**言語切替だけが静かにタイムアウトする**（実際に踏んだ）。
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ---------------------------------------------------------------- 画面操作の共通部品

// 画面から拾う文言。**すべてアプリのCOPYからそのまま写したもの**で、ここで訳し直さないこと
// （lib/global-settings.tsx の calculator（=アプリ名 UnitCalc・全言語共通） / notebook / constants / settings / language / expression、
// app/(tabs)/index.tsx の submitKey / outputUnit / significantForm / exactForm / samples、
// app/(tabs)/constants.tsx の notebookSearch、app/(tabs)/pro.tsx の previewNote）。
// electricCategory は lib/sample-calculations.ts の "electric" カテゴリのラベル。旧 "exam" タブは
// 2026-09-21 にここへ統合したので、**資格・試験の名前が入るのはそれが本当に電気の試験である言語だけ**
// （日＝電験・電工、独＝Prüfung、英＝exams）。西・葡・仏は電気の名前だけになる。
// searchQuery はその言語のターゲット層が実際に打ちそうな語を選んである。
const LABELS = {
  en: {
    expression: "Expression",
    submit: "Equals",
    exactForm: "Exact",
    outputUnit: "Display unit",
    significantForm: "Significant figures",
    scientificForm: "Scientific notation",
    samples: "Examples",
    electricCategory: "Electricity & exams",
    languageOption: "English",
    deviceLocale: "en-US",
    languageSection: "App language",
    tabs: { calculator: "UnitCalc", notebook: "Notebooks", library: "Library", settings: "Preferences" },
    search: "Search all notebooks",
    searchQuery: "solar",
    // Web 版だけに出る注記（Android 実機では出ない）。撮影前に要素ごと消す。
    webOnlyNotes: ["This is a web preview", "Purchases are available in the iOS or Android store version."],
  },
  ja: {
    expression: "式",
    submit: "計算",
    exactForm: "分数・π",
    outputUnit: "表示単位",
    significantForm: "有効数字",
    scientificForm: "科学表記",
    samples: "サンプル",
    electricCategory: "電気（電験・電工）",
    languageOption: "日本語",
    deviceLocale: "ja-JP",
    languageSection: "アプリの言語",
    tabs: { calculator: "UnitCalc", notebook: "ノート", library: "ライブラリ", settings: "設定" },
    search: "すべての計算ノートを検索",
    searchQuery: "太陽光",
    webOnlyNotes: ["現在はWebプレビューです", "購入はiOSまたはAndroidのストア版で利用できます。"],
  },
  es: {
    expression: "Expresión",
    submit: "Calcular",
    exactForm: "Exacto",
    outputUnit: "Unidad mostrada",
    significantForm: "Cifras significativas",
    scientificForm: "Notación científica",
    samples: "Ejemplos",
    electricCategory: "Electricidad",
    languageOption: "Español",
    deviceLocale: "es-ES",
    languageSection: "Idioma de la app",
    tabs: { calculator: "UnitCalc", notebook: "Cuadernos", library: "Biblioteca", settings: "Preferencias" },
    search: "Buscar en todos los cuadernos",
    searchQuery: "campo",
    webOnlyNotes: ["Esto es una vista previa web", "Las compras reales están disponibles en la versión de la tienda de iOS/Android."],
  },
  "pt-BR": {
    expression: "Expressão",
    submit: "Calcular",
    exactForm: "Exato",
    outputUnit: "Unidade de exibição",
    significantForm: "Algarismos significativos",
    scientificForm: "Notação científica",
    samples: "Exemplos",
    electricCategory: "Eletricidade",
    languageOption: "Português (Brasil)",
    deviceLocale: "pt-BR",
    languageSection: "Idioma do app",
    tabs: { calculator: "UnitCalc", notebook: "Cadernos", library: "Biblioteca", settings: "Preferências" },
    search: "Buscar em todos os cadernos",
    searchQuery: "tensão",
    webOnlyNotes: ["Esta é uma prévia web", "As compras reais estão disponíveis na versão da loja iOS/Android."],
  },
  de: {
    expression: "Ausdruck",
    submit: "Berechnen",
    exactForm: "Exakt",
    outputUnit: "Anzeigeeinheit",
    significantForm: "Signifikante Stellen",
    scientificForm: "Wissenschaftliche Notation",
    samples: "Beispiele",
    electricCategory: "Elektrotechnik & Prüfung",
    languageOption: "Deutsch",
    deviceLocale: "de-DE",
    languageSection: "App-Sprache",
    tabs: { calculator: "UnitCalc", notebook: "Rechenhefte", library: "Bibliothek", settings: "Einstellungen" },
    search: "Alle Rechenhefte durchsuchen",
    searchQuery: "Spannung",
    webOnlyNotes: ["Dies ist eine Web-Vorschau", "Echte Käufe sind in der iOS/Android-Store-Version verfügbar."],
  },
  fr: {
    expression: "Expression",
    submit: "Calculer",
    exactForm: "Exact",
    outputUnit: "Unité affichée",
    significantForm: "Chiffres significatifs",
    scientificForm: "Notation scientifique",
    samples: "Exemples",
    electricCategory: "Électricité",
    languageOption: "Français",
    deviceLocale: "fr-FR",
    languageSection: "Langue de l'app",
    tabs: { calculator: "UnitCalc", notebook: "Carnets", library: "Bibliothèque", settings: "Préférences" },
    search: "Rechercher dans tous les carnets",
    searchQuery: "masse volumique",
    webOnlyNotes: ["Ceci est un aperçu web", "Les achats réels sont disponibles dans la version du store iOS/Android."],
  },
};

async function dismissOnboarding(page) {
  // 初回起動のオンボーディングは Modal で全面を覆う。Skip を押して閉じる。
  const skip = page.getByText(/^(Skip|スキップ|Omitir|Pular|Überspringen|Passer)$/).first();
  try {
    await skip.waitFor({ state: "visible", timeout: 8000 });
    await skip.click();
  } catch {
    // 2 回目以降のコンテキストでは既に閉じている
  }
  await sleep(400);
}

async function openTab(page, label) {
  await page.getByText(label, { exact: true }).last().click();
  await sleep(700);
}

// 入力欄は 1×1・opacity:0 の隠し TextInput（見た目は色分けしたトークン列が担当する）。
// **fill() ではなく pressSequentially() で打つこと。** fill() は値だけ入れて選択範囲の
// イベントを飛ばさないので `selection` state が初期値 0 のまま残り、アプリが自前で描く
// キャレットが**式の先頭**に出た状態で写る（実機で打ち終わった直後の絵は末尾）。
async function typeExpression(page, lang, text) {
  const input = page.locator(`input[aria-label="${LABELS[lang].expression}"]`).first();
  await input.click();
  await input.fill("");
  await input.pressSequentially(text);
  // 末尾が非ASCII（`Ω` など）だと Playwright は insertText で入れるため選択範囲のイベントが
  // 飛ばず、`selection` state が1文字ぶん遅れる（`12V / 4.7kΩ` のキャレットが `4.7k|Ω` に出る）。
  // End キーは本物のキーイベントなので、これで末尾へ寄せてから撮る。
  await input.press("End");
  await expectInput(input, text);
  await sleep(300);
}

// 並べて撮ると負荷で文字が抜けることがある。違っていれば落として、カットごと撮り直す。
async function expectInput(input, expression) {
  await sleep(200);
  const actual = await input.inputValue();
  if (actual !== expression) throw new Error(`入力が崩れた: ${expression} → ${actual}`);
}

// 過去の行を並べた状態を作る。確定した行に続けて打つと次の行が始まるので、fill() で消さずに打つ。
async function addLines(page, lang, expressions) {
  const input = page.locator(`input[aria-label="${LABELS[lang].expression}"]`).first();
  for (const expression of expressions) {
    await input.focus();
    await input.pressSequentially(expression, { delay: 20 });
    await expectInput(input, expression);
    await submitExpression(page, lang);
  }
}

// 答えの単位を押して候補を開き、別の単位を選ぶ。候補は開いたまま写る。
async function chooseAnswerUnit(page, lang, from, to) {
  await page.getByLabel(`${LABELS[lang].outputUnit} ${from}`, { exact: true }).last().click();
  await sleep(400);
  await page.getByLabel(new RegExp(`^${escapeRegExp(to)} `)).first().click();
  await sleep(500);
}

async function submitExpression(page, lang) {
  await page.getByLabel(LABELS[lang].submit, { exact: true }).first().click();
  await sleep(700);
}

// フォーカスリング（黒枠）とキャレットは実機の見え方ではないので撮影前に外す。
async function blurInputs(page) {
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await sleep(250);
}

async function hideWebOnlyNotice(page, lang) {
  // Web では isNativePurchaseAvailable が false のため「Web プレビュー」の赤い注記が出る。
  // Android 実機では最初から出ないので、要素ごと消した方が実機に忠実になる。
  await page.evaluate((needles) => {
    for (const el of document.querySelectorAll("div,span,p")) {
      if (el.children.length !== 0) continue;
      if (needles.some((needle) => el.textContent?.includes(needle))) el.style.display = "none";
    }
  }, LABELS[lang].webOnlyNotes);
  await sleep(150);
}

async function shoot(page, lang, name) {
  const file = join(OUT_DIR, `${lang}-${name}.png`);
  await page.screenshot({ path: file });
  console.log(`  ✓ ${lang}-${name}.png`);
}

// ---------------------------------------------------------------- カット定義

const SHOTS = [
  {
    // 掲載文の1つ目の例。答えの単位を押して選び直した直後で、候補が開いている。
    name: "01-calc-basic",
    run: async (page, lang) => {
      await openTab(page, LABELS[lang].tabs.calculator);
      await addLines(page, lang, ["5cm + 1mm", "2kg × 9.8m/s²", "(500m + 1km) ÷ 1min"]);
      await chooseAnswerUnit(page, lang, "m/s", "km/h");
      await blurInputs(page);
    },
  },
  {
    // `=` を押す前に、式のすぐ下へ理由が出る。
    name: "02-dimension-error",
    run: async (page, lang) => {
      await openTab(page, LABELS[lang].tabs.calculator);
      await addLines(page, lang, ["12ft + 3in", "470µF × 12V"]);
      const input = page.locator(`input[aria-label="${LABELS[lang].expression}"]`).first();
      await input.pressSequentially("3m + 2kg", { delay: 20 });
      await expectInput(input, "3m + 2kg");
      await sleep(300);
      await blurInputs(page);
    },
  },
  {
    // 定数の定義・行番号での参照。掲載文の「1行に1つの計算」と同じ式を含む。
    name: "03-linked-lines",
    run: async (page, lang) => {
      await openTab(page, LABELS[lang].tabs.calculator);
      await addLines(page, lang, ["R = 4.7kΩ", "12V ÷ R", "2kg × 9.8m/s²", "#3 × 3m", "#4 ÷ 2s"]);
      await blurInputs(page);
    },
  },
  {
    name: "03-speed",
    run: async (page, lang) => {
      await openTab(page, LABELS[lang].tabs.calculator);
      await typeExpression(page, lang, "100km / 2h");
      await submitExpression(page, lang);
      await blurInputs(page);
    },
  },
  {
    name: "04-number-base",
    run: async (page, lang) => {
      await openTab(page, LABELS[lang].tabs.calculator);
      await typeExpression(page, lang, "1024 * 3");
      await submitExpression(page, lang);
      await blurInputs(page);
      // 結果カードの表示用チップ（DEC/BIN/OCT/HEX）。押しても入力欄は変わらない。
      await page.getByLabel("HEX", { exact: true }).first().click();
      await sleep(500);
    },
  },
  {
    name: "10-exact-fraction",
    run: async (page, lang) => {
      await openTab(page, LABELS[lang].tabs.calculator);
      await typeExpression(page, lang, "1/3");
      await submitExpression(page, lang);
      await blurInputs(page);
      await page.getByLabel(LABELS[lang].exactForm).first().click();
      await sleep(900); // KaTeX の描画待ち
    },
  },
  {
    name: "11-exact-pi",
    run: async (page, lang) => {
      await openTab(page, LABELS[lang].tabs.calculator);
      await typeExpression(page, lang, "2*pi*50");
      await submitExpression(page, lang);
      await blurInputs(page);
      await page.getByLabel(LABELS[lang].exactForm).first().click();
      await sleep(900);
    },
  },
  {
    name: "12-exact-sqrt",
    run: async (page, lang) => {
      await openTab(page, LABELS[lang].tabs.calculator);
      await typeExpression(page, lang, "sqrt(8)");
      await submitExpression(page, lang);
      await blurInputs(page);
      await page.getByLabel(LABELS[lang].exactForm).first().click();
      await sleep(900);
    },
  },
  {
    name: "05-library-grid",
    run: async (page, lang) => {
      await openTab(page, LABELS[lang].tabs.library);
      await sleep(600);
    },
  },
  {
    name: "13-notebook-search",
    run: async (page, lang) => {
      await openTab(page, LABELS[lang].tabs.library);
      const search = page.getByPlaceholder(LABELS[lang].search).first();
      await search.click();
      await search.fill(LABELS[lang].searchQuery);
      await sleep(800);
      await blurInputs(page);
    },
  },
  {
    name: "06-notebook-list",
    run: async (page, lang, ctx) => {
      await openTab(page, LABELS[lang].tabs.library);
      await page.getByText(ctx.category, { exact: true }).first().click();
      await sleep(600);
      if (ctx.subCategory) {
        await page.getByText(ctx.subCategory, { exact: true }).first().click();
        await sleep(600);
      }
    },
  },
  {
    name: "07-notebooks-tab",
    run: async (page, lang, ctx) => {
      // 「ノート」タブは最後に開いたノートを出す。先にライブラリからノートを開いておく。
      await openTab(page, LABELS[lang].tabs.library);
      await page.getByText(ctx.category, { exact: true }).first().click();
      await sleep(500);
      if (ctx.subCategory) {
        await page.getByText(ctx.subCategory, { exact: true }).first().click();
        await sleep(500);
      }
      await page.getByText(ctx.notebook, { exact: true }).first().click();
      await sleep(1500); // KaTeX（WebView 相当の DOM 描画）待ち
      await openTab(page, LABELS[lang].tabs.notebook);
      await sleep(1800);
    },
  },
  {
    name: "08-settings",
    run: async (page, lang) => {
      // 対応6言語が一目で分かるよう、言語セクションは開いたまま撮る
      //（withAppPage の setLanguage が開いた状態で終わるので、ここで触らない）。
      await openTab(page, LABELS[lang].tabs.settings);
      await sleep(600);
    },
  },
  {
    // 言語ごとに一番効くカット。電気のタブが、その国の資格・試験の名前を含んだラベル
    // （電気（電験・電工） / Elektrotechnik & Prüfung / Electricity & exams）で出るので、
    // ストアの一覧で「自分向けのアプリだ」と分かる。タブの並びも lib/locale-relevance.ts で
    // 言語ごとに変えてあり、この1枚に両方が写る（旧 "exam" タブはここへ統合済み。
    // **ファイル名の 14-exam-samples は既存の素材と揃えるために据え置いている**）。
    name: "14-exam-samples",
    run: async (page, lang) => {
      await openTab(page, LABELS[lang].tabs.calculator);
      await page.getByText(LABELS[lang].samples, { exact: true }).first().click();
      await sleep(900);
      await page.getByText(LABELS[lang].electricCategory, { exact: true }).first().click();
      await sleep(700);
    },
  },
  {
    // 接頭語の打ち消し（kΩ × mA → V）。独語の Zehnerpotenzen、日本の電験・電工、
    // 西語の EBAU がそろって落とす桁で、docs/target-users-by-locale-2026-09.md 第1節の
    // 「決定的な瞬間」そのもの。
    name: "15-prefix-cancel",
    run: async (page, lang) => {
      await openTab(page, LABELS[lang].tabs.calculator);
      await typeExpression(page, lang, "4.7kΩ × 2mA");
      await submitExpression(page, lang);
      await blurInputs(page);
    },
  },
  {
    // アプリアイコン・フィーチャーグラフィック・短い説明と**同じ式**（1kΩ × 1mA → 1V）。
    // ストアで「アイコン → 図版 → スクショ」と見ていく導線で同じ式が3回出るので、
    // 電工・電験の層には「この計算のためのアプリ」だと一目で伝わる。
    // 15-prefix-cancel（4.7kΩ × 2mA → 9.4 V）と役割が違う: あちらは任意の値でも
    // 桁が合うことを示す実演で、こちらは**k と m がちょうど打ち消える**ことの看板。
    name: "16-ohms-law",
    run: async (page, lang) => {
      await openTab(page, LABELS[lang].tabs.calculator);
      await typeExpression(page, lang, "1kΩ × 1mA");
      await submitExpression(page, lang);
      await blurInputs(page);
    },
  },
  {
    // 有効数字の自動判定。入力した桁数で答えが丸まり、切り替えは過去の行にも効く。
    name: "17-significant-figures",
    run: async (page, lang) => {
      await openTab(page, LABELS[lang].tabs.calculator);
      await addLines(page, lang, ["12V ÷ 4.7kΩ", "25.0kN ÷ 201mm²", "2.50kg × 9.81m/s²", "150V × 2.0A"]);
      await page.getByLabel(LABELS[lang].significantForm, { exact: true }).first().click();
      await sleep(500);
      await blurInputs(page);
    },
  },
  {
    name: "09-pro",
    run: async (page, lang, ctx) => {
      await page.goto(`${ctx.origin}/pro`);
      await sleep(2500);
      await hideWebOnlyNotice(page, lang);
    },
  },
];

// ノート系カット（06 / 07）で開くカテゴリとノート。
// **言語ごとにその国のターゲット層に一番近いノートを選んである**
// （docs/target-users-by-locale-2026-09.md 第1節）。ここを全言語で同じノートにすると、
// 掲載文だけ言語ごとに書き分けてスクリーンショットが英語版の使い回し、という以前の状態に戻る。
// - ja / de: 電気系の職業資格（電工二種・電験 / Ausbildung Elektroniker）の中心にある電圧降下の計算
// - es / pt-BR: EBAU・ENEM の定番である点電荷の場と電位（µC と cm を最後まで持ち越す）
// - en: FE 試験・工学部の力学　- fr: lycée の physique-chimie（力学）
// 文言は lib/notebook-formulas/source/ の各シードの title をそのまま写したもの。
const NOTEBOOK_TARGETS = {
  en: { category: "High school physics", subCategory: "Mechanics", notebook: "Uniformly accelerated motion (velocity & displacement)" },
  ja: { category: "電気・エネルギー", subCategory: "電気の基礎計算", notebook: "電圧降下と必要な電線の太さ" },
  es: { category: "Física (bachillerato)", subCategory: "Electricidad", notebook: "Campo eléctrico y potencial de una carga puntual" },
  "pt-BR": { category: "Física (Ensino Médio)", subCategory: "Eletricidade", notebook: "Campo elétrico e potencial de uma carga pontual" },
  de: { category: "Elektrizität & Energie", subCategory: "Praktische Elektrotechnik", notebook: "Spannungsfall und der nötige Leiterquerschnitt" },
  fr: { category: "Physique (lycée)", subCategory: "Mécanique", notebook: "Mouvement uniformément accéléré (vitesse et déplacement)" },
};

// ---------------------------------------------------------------- 実行

function parseArgs(argv) {
  const args = { langs: Object.keys(LABELS), only: null, headed: false };
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === "--lang") args.langs = argv[++i].split(",");
    else if (argv[i] === "--only") args.only = new Set(argv[++i].split(","));
    else if (argv[i] === "--headed") args.headed = true;
  }
  return args;
}

// 言語ごとに1ページ。navigator と Intl の両方を端末のロケールに合わせる。
async function openLanguagePage(context, lang) {
  const page = await context.newPage();
  const locale = LABELS[lang].deviceLocale;
  await page.addInitScript((value) => {
    Object.defineProperty(navigator, "language", { get: () => value });
    Object.defineProperty(navigator, "languages", { get: () => [value] });
  }, locale);
  const session = await context.newCDPSession(page);
  await session.send("Emulation.setLocaleOverride", { locale: locale.replace("-", "_") });
  return page;
}

// カットごとに保存データを消して開き直す（前のカットの入力・展開状態を持ち越さない）。
async function resetApp(page, origin, lang) {
  await page.goto(origin);
  await page.evaluate(([key, value]) => {
    localStorage.clear();
    localStorage.setItem(key, value);
  }, [LANGUAGE_KEY, lang]);
  await page.goto(origin);
  await page.waitForLoadState("networkidle").catch(() => {});
  await sleep(1200);
  await dismissOnboarding(page);
}

async function captureLanguage(context, lang, shots) {
  // 保存データはオリジンごとなので、言語ごとに別のポートで配信すれば並べて撮れる。
  const server = await startDistServer();
  const page = await openLanguagePage(context, lang);
  try {
    for (const shot of shots) {
      for (let attempt = 1; ; attempt += 1) {
        try {
          await resetApp(page, server.origin, lang);
          await shot.run(page, lang, { origin: server.origin, ...NOTEBOOK_TARGETS[lang] });
          break;
        } catch (error) {
          if (attempt === 3) throw error;
        }
      }
      await shoot(page, lang, shot.name);
    }
  } finally {
    await page.close();
    await server.close();
  }
}

async function main() {
  const args = parseArgs(process.argv);
  mkdirSync(OUT_DIR, { recursive: true });
  const shots = SHOTS.filter((shot) => !args.only || args.only.has(shot.name));
  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: "chrome",
    headless: !args.headed,
    viewport: VIEWPORT,
    deviceScaleFactor: SCALE,
    colorScheme: "light",
    reducedMotion: "reduce",
  });
  context.setDefaultTimeout(10000);
  try {
    const results = await Promise.allSettled(args.langs.map((lang) => captureLanguage(context, lang, shots)));
    const failures = results.flatMap((result, index) => (result.status === "rejected" ? [`${args.langs[index]}: ${result.reason}`] : []));
    if (failures.length) throw new Error(failures.join("\n"));
  } finally {
    await context.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
