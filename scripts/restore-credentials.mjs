#!/usr/bin/env node
/**
 * restore-credentials.mjs — Android の署名資格情報を Bitwarden から復元する
 *
 * 新しい PC で**1回だけ**実行する。以後のビルドでは不要。
 *
 * 作るもの:
 *   <dir>/credentials/android/keystore.jks   アップロード鍵
 *   <dir>/credentials.json                   EAS / withLocalReleaseSigning.js が読む設定
 *
 * 要る環境変数（bws-env.mjs が注入する。接頭辞は外れた状態で届く）:
 *   ANDROID_KEYSTORE            keystore.jks の一時ファイルパス（__FILE から展開済み）
 *   ANDROID_KEYSTORE_PASSWORD
 *   ANDROID_KEY_ALIAS
 *   ANDROID_KEY_PASSWORD
 *
 * 使い方:
 *   pnpm bws node scripts/restore-credentials.mjs
 *   pnpm bws node scripts/restore-credentials.mjs --dir mobile     # 書き出し先をずらす
 *   pnpm bws node scripts/restore-credentials.mjs --force          # 既存を上書き
 *
 * 注意: 作られる2ファイルは .gitignore 済み。絶対にコミットしないこと。
 */

import { existsSync, mkdirSync, copyFileSync, writeFileSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";

const argv = process.argv.slice(2);
const dirIdx = argv.indexOf("--dir");
const baseDir = resolve(process.cwd(), dirIdx !== -1 ? argv[dirIdx + 1] ?? "." : ".");
const FORCE = argv.includes("--force");

const need = [
  "ANDROID_KEYSTORE",
  "ANDROID_KEYSTORE_PASSWORD",
  "ANDROID_KEY_ALIAS",
  "ANDROID_KEY_PASSWORD",
];
const missing = need.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`環境変数が足りない: ${missing.join(", ")}`);
  console.error("bws-env.mjs 経由で実行しているか確認（例: pnpm bws node scripts/restore-credentials.mjs）");
  process.exit(1);
}

const srcJks = process.env.ANDROID_KEYSTORE;
if (!existsSync(srcJks)) {
  console.error(`ANDROID_KEYSTORE のファイルが無い: ${srcJks}`);
  console.error("Bitwarden のシークレット名が <接頭辞>ANDROID_KEYSTORE__FILE になっているか確認");
  process.exit(1);
}

const jksPath = join(baseDir, "credentials", "android", "keystore.jks");
const credPath = join(baseDir, "credentials.json");

for (const p of [jksPath, credPath]) {
  if (existsSync(p) && !FORCE) {
    console.error(`既に存在する: ${p}`);
    console.error("上書きするなら --force を付ける（既存の鍵を失う可能性があるので中身を確認してから）");
    process.exit(1);
  }
}

mkdirSync(dirname(jksPath), { recursive: true });
copyFileSync(srcJks, jksPath);

const credentials = {
  android: {
    keystore: {
      // EAS はこのパスをプロジェクト直下からの相対で解決する
      keystorePath: "credentials/android/keystore.jks",
      keystorePassword: process.env.ANDROID_KEYSTORE_PASSWORD,
      keyAlias: process.env.ANDROID_KEY_ALIAS,
      keyPassword: process.env.ANDROID_KEY_PASSWORD,
    },
  },
};
writeFileSync(credPath, JSON.stringify(credentials, null, 2) + "\n", { mode: 0o600 });

const size = statSync(jksPath).size;
console.log(`復元した:`);
console.log(`  ${jksPath}  (${size} B)`);
console.log(`  ${credPath}`);
console.log(`\nどちらも .gitignore 済み。コミットしないこと。`);
