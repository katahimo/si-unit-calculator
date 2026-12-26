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

「プライバシーへの取り組み」タブに書く内容:

| 欄 | 内容 |
|---|---|
| 単一用途 | A multi-line calculator in Chrome's side panel that evaluates expressions with physical units. |
| `storage` が必要な理由 | Saves the user's expressions and settings on the device, so they are still there when the panel is reopened. |
| `sidePanel` が必要な理由 | Shows the calculator in Chrome's side panel, which is the extension's only user interface. |
| リモートコード | 使用していない |
| データの使用 | 収集するデータの種類は1つも選ばない。その下の誓約には全部チェックを入れる |
| プライバシー ポリシーの URL | https://unitcalc.katahimo.com/extension-privacy.html （`public/extension-privacy.html`。保存する項目を変えたら直す） |

## アプリとの違い

- 定数はシートの中の定義（`R = 4.7kΩ`）だけ。別のライブラリは持たないので、毎回上から全行を計算し直す（`src/sheet.ts`）。
- 計算ノート・自作単位・アプリとの同期は無い。
- 答えの読み方（有効数字・分数・10ⁿ・進数）は上端のボタンで切り替え、次に開いたときも残る（アプリは小数に戻る）。
- 小数点が `,` の言語では、数字の間の `,` を `.` に直す（`atan2` を使う式は除く）。
- 値だけの行（`100km/h`）にも答えを出す。`=` で確定する操作が無く、答えの単位を押して換算するため。
- 定数の定義に行の参照（`E = #1 × 2`）を使える。
- 数値の後の `ohm` は `Ω` に直す（PC のキーボードで打てないため）。
