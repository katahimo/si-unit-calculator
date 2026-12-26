# UnitCalc の Chrome 拡張

電卓タブの複数行エディタを、Chrome のサイドパネルで使えるようにしたもの。計算は `lib/` をそのまま束ねるので、アプリと答えが食い違わない。

## 試す

1. `pnpm install` のあと `pnpm extension:build` を実行する（`extension/dist` ができる）。
2. Chrome で `chrome://extensions` を開き、「デベロッパー モード」を有効にする。
3. 「パッケージ化されていない拡張機能を読み込む」で `extension/dist` を選ぶ。
4. ツールバーの UnitCalc を押すと、サイドパネルが開く。

## 公開する

1. `extension/public/manifest.json` の `version` を上げる（アプリの版とは独立）。
2. `pnpm extension:zip` を実行し、できた `extension/unitcalc-extension-<version>.zip` を Chrome ウェブストアのデベロッパー ダッシュボードへ上げる。
3. 掲載文と画像を `extension/store/listing.md` の表のとおりに入れる。画面を変えたときは、先に `pnpm extension:images` で画像を作り直す。

審査フォームに書く内容:

- 単一の用途: 単位付きの計算を複数行で行う。
- `storage`: 計算と設定をブラウザの中に保存する。
- `sidePanel`: 計算画面をサイドパネルに出す。
- リモートコード・データの収集: どちらも無し。

## アプリとの違い

- 定数はシートの中の定義（`R = 4.7kΩ`）だけ。別のライブラリは持たないので、毎回上から全行を計算し直す（`src/sheet.ts`）。
- 計算ノート・自作単位・アプリとの同期は無い。
- 答えの読み方（有効数字・分数・10ⁿ・進数）は上端のボタンで切り替え、次に開いたときも残る（アプリは小数に戻る）。
- 数値の後の `ohm` は `Ω` に直す（PC のキーボードで打てないため）。
