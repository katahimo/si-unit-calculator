---
name: release
description: UnitCalc の正式バージョンアップを通しで行う。main の最新化・実機での動作確認・バージョン採番・ローカルの署名済み AAB ビルド・コミット/タグ/push・Play へのアップロード・掲載情報（文言とスクショ）の反映まで。「リリースして」「バージョン上げて」「Play に出して」「AAB 作って」と言われたとき、およびリリース作業の一部（掲載画像だけ反映したい等）を頼まれたときに使う。
---

# リリース手順（UnitCalc / si-unit-calculator）

**このリポジトリのリリースは「タグを打つこと」ではなく「Play にビルドが乗ること」で完了する。** 両者を混同しない（v1.3.0 で実際にずれた）。

所要時間の目安: デバッグビルド **約10分**（多くのリリースでは不要。下の「作り直しが要るかを先に確かめる」）、リリース AAB のフルビルド **20〜25分**。合わせて1時間弱みておく。

## 道具

`scripts/release.mjs` が AAB・トラック・リリースノートを担当する。**掲載情報（タイトル・説明・スクショ）は別系統で `scripts/push-play-listing.mjs`。**

**呼び出しは `pnpm release <cmd>` にする。** `pnpm release` は `scripts/bws-env.mjs` を前置したエイリアスで、RevenueCat・AdMob の値と Play のサービスアカウント鍵を Bitwarden から注入する（README「環境変数」）。**`.env` は使わない。** 無いのが正常で、`.env.bak` などから復元しない（v1.9.0 で素の `node scripts/release.mjs build` を叩き、値が無いのを見て `.env.bak` を戻してビルドした）。`build` は注入が無いと止まる。

| コマンド | すること |
|---|---|
| `check` | 宣言・build.gradle・AAB の実物・リリースノート・Play の実測を突き合わせる（既定） |
| `notes` | `docs/release-notes/vX.Y.Z/` に雛形を作る（`--from-play` で前版を下敷きに） |
| `build` | `prebuild` + `gradlew bundleRelease` |
| `pack` | `release/vX.Y.Z/` に AAB・checksums・ノート・SUMMARY.md を集める（gitignore 済み） |
| `upload` | Play へ上げる。**既定はドライラン**、`--validate` は読むだけ、`--commit` で実行 |
| `ship` | `check` → `build` → `pack` を通しで |

### Claude の bash から Bitwarden を使う

`BWS_TOKEN_APPS` はユーザー環境変数に入っているが、**`bws` は PATH に入っていない**（winget の `Links` に置かれない）。最初に PATH へ足す:

```bash
export PATH="/c/Users/shimadzu/AppData/Local/Microsoft/WinGet/Packages/Bitwarden.BWS_Microsoft.Winget.Source_8wekyb3d8bbwe:$PATH"
pnpm release check        # 先頭に「[bws-env] 9 件を注入 (UNITCALC__)」が出れば通っている
```

- **`$LOCALAPPDATA` から組まないこと。** Git Bash の変換で `D:\Users\...` になり、`bws secret list に失敗`（`spawnSync bws ENOENT`）で止まる。`/c/Users/...` で書く。
- それでも `pnpm release` で届かなければ、`node scripts/bws-env.mjs --project 057e4569-466e-4ff5-9d06-a1b7f02f57c6 --prefix UNITCALC__ --token-env BWS_TOKEN_APPS -- node scripts/release.mjs <cmd>` を直接呼ぶ（`pnpm release` の中身そのもの）。

---

## 0. 着手前に必ず見る

```bash
git status --short          # 未コミットの変更が無いか
git log --oneline -3
ListAgents                  # 同じディレクトリで動いている別セッションが無いか
```

- **作業ツリーに身に覚えのない変更があったら、まず誰の変更かを確かめる。** このリポジトリは同じフォルダで複数セッションが動くことがあり、実際に v1.6.0 のとき別セッションが `scripts/release.mjs` を作りかけていた。**他人の途中の作業をリリースコミットに巻き込まない**（コミット範囲を分けるか、利用者に確認する）。
- `credentials.json` / `play-service-account-unitcalc.json` / `android/` / `credentials/` は **すべて gitignore 対象**（`credentials*` が無い PC では `pnpm bws node scripts/restore-credentials.mjs` で Bitwarden から書き出す）。fast-forward やチェックアウトでは壊れないが、`git clean -xdf` は絶対に打たない。

---

## 1. main を最新化

```bash
git fetch origin --prune
git log --oneline main..origin/main     # 何が入ってくるか見る
git merge --ff-only origin/main
```

`--ff-only` にすること（ローカルに未push のコミットがあれば止まる＝取りこぼしに気付ける）。

**依存が変わったかを確認する。** 変わっていれば `pnpm install`:

```bash
git diff --stat <前のHEAD>..HEAD -- package.json pnpm-lock.yaml
```

---

## 2. 基準値の確認

```bash
npx tsc --noEmit      # 0エラー（環境によっては @/global.css の1件だけ出る）
pnpm bws npx vitest run   # 全pass（Bitwarden の値が無いと revenuecat の2件だけ落ちる）
npx expo lint         # 2エラー・0警告（app/(tabs)/index.tsx の既存分のみ）
```

**この数字から増えていたら自分の変更のせい。** 基準値の詳細は `CLAUDE.md` の「現在の基準値」。

---

## 3. 実機で動作確認

```bash
adb devices -l
adb shell dumpsys package com.app.siunitcalculator | grep -E "versionName|versionCode"
```

### 必ずデバッグビルド（`.debug`）で確認すること

**リリース APK を端末へインストールしない。** Play 版は Google の署名鍵、ローカルの release は upload key で署名されるので署名不一致になり、`expo run:android --variant release` が「アンインストールして入れ直すか」と聞いてくる。承諾すると **利用者の計算ノート・履歴・自作単位が全部消える**。デバッグ版は `applicationId` に `.debug` が付く（`plugins/withDebugPackageSuffix.js`）ので Play 版と共存する。

### 作り直しが要るかを先に確かめる

**JS だけの変更なら debug APK のリビルドは要らない。** dev-client は JS を Metro から読むので、端末に入っている `.debug` が何バージョン前でも構わない（v1.7.1 の確認は 1.5.0 のシェルで足りた）。作り直しが要るのは**ネイティブが変わったとき**だけ:

```bash
git diff --stat <前回リリースのタグ>..HEAD -- package.json pnpm-lock.yaml app.config.ts plugins/
```

`version` と `scripts` しか動いていなければ、いま入っている `.debug` をそのまま使う。依存・プラグイン・`app.config.ts` のネイティブ設定が動いていたら作り直す:

```bash
cd android && ./gradlew.bat installDebug --console=plain    # 約10分
```

### Metro は 8082 で起動する

**この端末は McAfee の `macmnsvc.exe` が TCP 8081 を占有している。** 8081 で `expo start` すると bind 自体は通るのに接続がリセットされ、「Metro は動いているのに繋がらない」という分かりにくい形で詰まる。

```bash
netstat -ano | grep ":8081"        # 占有プロセスの確認
npx expo start --port 8082 > metro.log 2>&1 &    # 出力はファイルへ（下記）
adb reverse tcp:8081 tcp:8082      # アプリが叩く先
adb reverse tcp:8082 tcp:8082      # dev-client の一覧に出る URL が localhost:8082 なので両方要る
```

**`npx expo start` の出力を `| head -N` に通さないこと。** N 行出た時点で SIGPIPE が飛んで Metro ごと死ぬ。`curl` が一度 200 を返したあと沈黙する、という切り分けにくい形になる（実際に踏んだ）。ログはファイルへリダイレクトし、起動の判定はポートで行う:

```bash
until curl -s -o /dev/null http://localhost:8082/status; do sleep 1; done    # 起動まで30秒ほど
```

### アプリを開く

ディープリンク（`manussiunitcalculator://expo-development-client/?url=...`）は Play 版と候補が衝突して選択ダイアログが出たり、`loadJSBundleFromAssets` に落ちて "Unable to load script" になったりする。**確実なのは dev-client のホームから開く方法**:

```bash
adb shell monkey -p com.app.siunitcalculator.debug -c android.intent.category.LAUNCHER 1
adb exec-out screencap -p > s.png           # スクショを読んで「Recently opened」の行をタップ
adb shell input tap <x> <y>
```

**Metro が動いていれば `monkey` だけで最後に開いたプロジェクトが自動で読み込まれることが多い。** スクショに電卓画面が出ていれば、タップは要らずそのまま確認へ進んでよい。

### 見る項目

- 起動して電卓画面が出る／前回の式が復元される
- キーパッドで計算できる（`12÷3 → 4` 程度でよい）・AC が効く
- 単位レール・接頭語キー・結果カードのチップが出る
- 計算ノートを1つ開き、**KaTeX の数式が描画され結果の数値が正しい**
- 広告バナーが出る（AdMob が生きている）。**ただし `.debug` の applicationId は AdMob に登録されていないので debug では出ない。** 見るなら Play 版（`adb shell monkey -p com.app.siunitcalculator …`）を開く。そこでも出ないなら、その端末が Pro（広告非表示）を持っている可能性がある——入力欄の上の余白ごと無ければ Pro、余白だけあって中身が空なら配信されていないだけ
- **そのリリースで入った変更が実際に画面に出ているか**（CHANGELOG の `[Unreleased]` を見て確認する）

`[RevenueCat] Error fetching offerings` の赤い帯はデバッグ版では正常。`.debug` の applicationId が Play の商品として存在しないため。

### 画面が低いときだけ出る変更は、端末の設定を一時的に変えて見る

電卓の段階（REGULAR / COMPACT / DENSE / ULTRA）や「文字を大きくすると押せない」系の修正は、手元の端末が高いままだと再現しない。**元の値を控えてから変え、必ず戻す**（利用者の端末なので戻し忘れない）。

```bash
adb shell settings get system font_scale     # 控える（既定 1.0）
adb shell wm density                         # 控える（この端末は 400）

adb shell settings put system font_scale 1.3
adb shell wm density 640
# …確認…
adb shell wm density reset
adb shell settings put system font_scale 1.0
```

段階の目安は **実効の高さ＝画面px ÷ density × 160 ÷ min(fontScale, 1.2)**。この端末（1080×2460）なら density 640・font_scale 1.3 で 512dp ＝ DENSE に入る。v1.7.1 ではこれで「見出しが畳まれ、ブックマーク・コピーが数字と同じ行へ移り、単位パネルが既定で閉じる」ことを実機で確認した。**CLAUDE.md の「段階の確認は Web 書き出し + Playwright」はこの方法を知らなかった頃の記述で、実機でも見られる。**

### タップは座標で打つので、スクショの縮尺に注意

`adb exec-out screencap -p` の画は 1080×2460 だが、読むときは縮小して表示される（例: 878×2000）。**読んだ画の座標をそのまま `adb shell input tap` に渡すとキーを1つ2つ外す**（実際に `12÷3` を打ったつもりが `163` になった）。表示倍率を掛けてから渡し、打鍵のあとは必ずスクショで結果を確かめる。

確認できたら Metro を止める（ポートを掴んだままだと次のビルドと紛らわしい）。

---

## 4. 次のバージョンを決める

**versionCode は推測しない。Play に問い合わせる。**

```bash
pnpm release check          # 使用済み versionCode と各トラックの配信状況を実測して出す
```

`scripts/release.mjs` が無い場合はサービスアカウント鍵で `androidpublisher` の `edits.create` → `edits.bundles.list` / `edits.tracks.list` を読み、**edit は commit せず DELETE する**（読むだけで何も変わらない）。JWT の組み方は `scripts/push-play-listing.mjs` の `getAccessToken` を流用する。

- `version`（利用者に見える番号）は手で決める。機能追加があれば minor、修正だけなら patch。
- `versionCode` は **Play で未使用の最小の値**。Play が要求するのは単調増加だけ。
- 「タグを打っただけ」「AAB を作っただけ」は**出したことにならない**。使用済みかどうかは Play にしか記録が無い。

---

## 5. バージョンを上げる

3ファイルを同時に直す。**1つでも漏らすと、Play のアップロードで弾かれるまで気付けない。**

| ファイル | 直す場所 |
|---|---|
| `package.json` | `"version"` |
| `app.config.ts` | `version:` と `android.versionCode:` |
| `CHANGELOG.md` | `## [Unreleased]` → `## [X.Y.Z] - YYYY-MM-DD`、末尾のリンク定義に `[X.Y.Z]` を足し `[Unreleased]` の compare 元を更新 |

```bash
sed -i 's/^  "version": "1\.5\.0",$/  "version": "1.6.0",/' package.json
sed -i 's/^  version: "1\.5\.0",$/  version: "1.6.0",/' app.config.ts
sed -i 's/^    versionCode: 6,$/    versionCode: 7,/' app.config.ts
sed -i 's/^## \[Unreleased\]$/## [1.6.0] - 2026-09-22/' CHANGELOG.md
# 末尾のリンク定義も忘れずに（[Unreleased] の compare 元を新バージョンへ、[X.Y.Z] の行を追加）
```

`CHANGELOG` の中身は各PRが `[Unreleased]` に積んだもの。**リリース時に書き足さない**（書くべきことがあるならPRの側で直す）。`## [Unreleased]` の見出しは改名して消えるが、それでよい（次のPRが足し直す）。

- **`sed -i` は CHANGELOG の CRLF を LF に落とす。** `.gitattributes` が正規化するので `git diff` は意図した行だけを出すし、`warning: LF will be replaced by CRLF` も無視してよい。**`git diff --stat` が3ファイル・数行であることだけ確認する**（全行が差分になっていたら別の話）。
- **日付は「コミットする日」に合わせる。** ビルドに20分以上かかるので、夜に始めると日付をまたぐ。またいだら `## [X.Y.Z] - YYYY-MM-DD` を直してから `check` を通す。

---

## 6. ネイティブへ反映してビルド

```bash
pnpm release build      # prebuild + bundleRelease を通しで。約20分。出力はファイルへリダイレクトしてバックグラウンドで
```

- **`npx expo prebuild` / `gradlew bundleRelease` を素で叩かない。** RevenueCat・AdMob の値はビルド時に AAB へ焼き込まれるので、注入が無いと**課金が無効・広告がテストIDの AAB がエラー無しでできる**。`release.mjs build` は値が無ければ止まるが、gradle を直に叩くとその検査も通らない。手で分けて実行するなら両方に `pnpm bws` を前置する。

- **`expo prebuild` は android/ を丸ごと消して作り直す**（"Clearing android"）。ビルドキャッシュ（`.cxx` / `build`）も消えるのでフルビルドになる。これは想定どおり。
- `android/keystore.properties` は `plugins/withLocalReleaseSigning.js` が `credentials.json` から毎回生成する。**手で書かない。**
- `credentials.json` が無いと release はデバッグ鍵で署名され、Play に弾かれる。

成果物: `android/app/build/outputs/bundle/release/app-release.aab`

---

## 7. AAB を実物で検証

`pnpm release check` が全部やる。手でやるなら:

```bash
AAB=android/app/build/outputs/bundle/release/app-release.aab
sha1sum "$AAB"                                        # タグのメッセージに書く値
"$JAVA_HOME/bin/keytool" -printcert -jarfile "$AAB" | grep SHA1     # ↓と一致すること
KS=$(grep '^storeFile=' android/keystore.properties | cut -d= -f2-)
"$JAVA_HOME/bin/keytool" -list -v -keystore "$KS" -storepass "$(grep '^storePassword=' android/keystore.properties | cut -d= -f2-)" -alias "$(grep '^keyAlias=' android/keystore.properties | cut -d= -f2-)" | grep SHA1

MM=android/app/build/intermediates/merged_manifest/release/expoReleaseOverrideMaxSdkConflicts/AndroidManifest.xml
grep -o 'android:versionCode="[0-9]*"\|android:versionName="[^"]*"' "$MM" | head -2
grep -o '<uses-permission' "$MM" | wc -l               # 13
grep -c 'SYSTEM_ALERT_WINDOW' "$MM"                    # 0 でなければならない
```

- **権限は13個**（1.2.0 以降の実測値。内訳は `CLAUDE.md` の「権限の実測値」）。増えていたら依存が権限を持ち込んでいる＝Play Console のデータセーフティで説明が要る。
- **`SYSTEM_ALERT_WINDOW` が 0 であること。** `plugins/withoutReleaseOverlayPermission.js` が release からだけ外している。
- 署名証明書が upload key と一致すること（不一致ならデバッグ鍵で署名されている）。
- **R8 の mapping が AAB に同梱されていること**（`BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map`。`check` が見る）。release は R8 で難読化するので、これが無いと Play のクラッシュのスタックトレースが読めない。Play は AAB からこれを読むので、mapping.txt を別に送る必要は無い。
- **R8 を有効にしたビルドは端末で一度動かして確かめる。** 縮小はリフレクションで使うクラスを消すことがあり、型チェックにもテストにも出ない。release APK は Play 版に上書きできない（上の §3）ので、クローズドテストに出したあと Play から入れて、起動・計算ノート（KaTeX）・購入画面・広告を見る。

---

## 8. コミット・タグ・push

```bash
git add CHANGELOG.md app.config.ts package.json
git commit -m "Release vX.Y.Z"
git push origin main                                   # ← ブランチを先に
git tag -a vX.Y.Z -m "Release vX.Y.Z

Google Play AAB SHA-1: <sha1を大文字で>"
git push origin vX.Y.Z                                 # ← タグは別に push される
```

- **`git push origin vX.Y.Z` はタグだけを送る。ブランチの push は別に要る。** v1.3.0 で忘れて「タグは 1.3.0 なのに main は 1.2.0」が2日間残った。`git log origin/main..main` が空であることを確認してからタグを打つ。
- **タグのメッセージに AAB の sha1 を書く。** Play の `edits.bundles.list` が返す sha1 と突き合わせれば「Play にあるのはこのコミットのビルドか」が後から確定できる。
- **リポジトリは 2026-12 に `katahimo/si-unit-calculator` へ移管した。** 移管後は `katahimo-dev`（Organization の管理者）と `ohru131` のどちらでも push できる（2026-12-05 に確認）。移管前は active が `katahimo-dev` だと push が 403 になった（`Permission to ohru131/si-unit-calculator.git denied`）。push が 403 になったら、`gh auth status` で active のアカウントと remote の URL（`https://github.com/katahimo/si-unit-calculator.git`）を確認する。credential helper が gh なので gh の active がそのまま効く。

- 他人の作業が作業ツリーに混ざっているときは、**そのファイルを staging から外して自分の変更だけコミットする**。1ファイルの中で同居している場合は HEAD の内容に自分の変更だけ当てた blob を index に載せる:

```bash
git show HEAD:package.json > /tmp/pkg.json
sed -i 's/"version": "1.5.0"/"version": "1.6.0"/' /tmp/pkg.json
git update-index --cacheinfo 100644,$(git hash-object -w /tmp/pkg.json),package.json
```

---

## 9. リリースノート

`docs/release-notes/vX.Y.Z/<Playの掲載言語>.txt` に**7ロケール**置く: `en-US` / `ja-JP` / `es-ES` / `es-419` / `pt-BR` / `de-DE` / `fr-FR`。

```bash
pnpm release notes        # 雛形を作る（--from-play で Play にある前版を取り込む）
```

- **500字上限**（`check` が数える）。**ラテン系（es / fr / de / pt-BR）は日本語・英語より1〜2割長くなる**ので、英語で収まる文面をそのまま訳すと超える（v1.7.1 は es 503字・fr 509字で一度超えた）。書いたらその場で測る:

  ```bash
  cd docs/release-notes/vX.Y.Z && for f in *.txt; do
    python -c "import io; print('$f', len(io.open('$f',encoding='utf-8').read().strip()))"
  done
  ```

  削るのは前置きの修飾（`con un tamaño de letra grande del sistema` → `con letra grande del sistema`）。**実例の数値（`71 km/h` など）は残す**——そこが利用者に効く部分。
- 中身は CHANGELOG の該当節の要約。**機能の羅列ではなく「利用者にとって何が変わったか」**を1〜3文で。既存の `docs/release-notes/v1.5.0/` が長さと粒度の見本。
- **機械翻訳を素通ししない。** 訳語は `docs/i18n-glossary.md` に合わせる（独 `Spannung` は応力とも電圧とも読めるので文脈に注意、独のダッシュは `–`、西の電圧は `voltaje` など）。
- `es-419` は `es-ES` と同文でよい（掲載文と違い、ノートは市場差を付けていない）。

---

## 10. Play へ AAB を上げる

```bash
pnpm release upload                 # ドライラン（通信しない）
pnpm release upload --validate      # Play を読むだけ
pnpm release upload --commit        # 実行
```

鍵は `--key` を付けなければ、Bitwarden が注入した `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` → リポジトリ直下の `play-service-account-unitcalc.json` の順で使う。

- **必ず ドライラン → `--validate` → `--commit` の順で確かめる。** AAB は一度送ると versionCode が使用済みとして残りうるので、「お試しで送る」は存在しない。
- 既定は **alpha トラック / status completed**。本番へ出すなら `--track production` を明示する（**利用者の判断を仰ぐこと**）。
- **production への `--commit` は 403（`The caller does not have permission`）で失敗する**（v1.9.0 で確認）。サービスアカウント `unitcalc-play-api-20260912` に本番リリースの権限が無いため。edit は commit されないので Play は何も変わらない。本番は利用者が Play Console で alpha のリリースを昇格させるか、サービスアカウントに「製品版トラックへのリリース」の権限を付けてもらう。
- `check` に NG があると `--commit` は通らない。`--force` はあるが、**NG の中身がリリースと無関係だと確認できたときだけ**使う（例: 他セッションの未コミット変更）。
- 上げたあと、Play を読み直して `alpha: UnitCalc X.Y.Z [versionCode]` と sha1 がタグのメッセージと一致することを確認する。

---

## 11. 掲載情報（文言・スクショ・図版・アイコン）を反映

AAB とは**別系統**。スクショや掲載文が変わった PR が入っているときだけ実行すればよい。**まず要否を機械的に判定する**:

```bash
git log --oneline <前回リリースのタグ>..HEAD -- docs/store-listing-copy.md submission-assets/
```

出力が空なら**この手順は丸ごと飛ばす**（v1.7.1 はそうだった）。

```bash
pnpm bws node scripts/push-play-listing.mjs               # ドライラン
pnpm bws node scripts/push-play-listing.mjs --validate
pnpm bws node scripts/push-play-listing.mjs --commit
```

鍵は Bitwarden が注入する `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` を読む（`--key` で上書きできる）。

情報源は `docs/store-listing-copy.md`（文言）と `submission-assets/README.md`（言語ごとの8枚とその順）。**スクリプトに数字や文言を書かない。**

スクショ自体を撮り直すなら `node scripts/capture-submission-assets.mjs`、図版は `node scripts/generate-feature-graphic.mjs`。

---

## 12. 後片付け

- `gh auth switch` で元の active アカウントへ戻す
- `adb reverse --remove-all`
- GitHub Release を作るなら（過去版は全部作ってある）:

```bash
gh release create vX.Y.Z --verify-tag --title "vX.Y.Z" --notes-file docs/release-notes/vX.Y.Z/ja-JP.txt
```

**本文は `--notes-file` で渡す**（`--notes` にヒアドキュメントを渡すと改行が `\n` の literal で入る。v1.0.0 が実際にそうなっている）。**AAB は添付しない**（公開リポジトリ。Play Console が全版を保持している）。

---

## 過去に踏んだ落とし穴（再発防止）

| 症状 | 原因 | 対処 |
|---|---|---|
| Metro に繋がらない（`UND_ERR_SOCKET`） | McAfee `macmnsvc.exe` が 8081 を占有 | 8082 で起動し `adb reverse` を2本 |
| `git push` が 403 | gh の active アカウントに書き込み権が無い（移管前は `katahimo-dev` で発生） | `gh auth status` で確認し、`katahimo-dev` か `ohru131` に切り替える |
| タグはあるのに main が古い | `git push origin <tag>` はタグしか送らない | ブランチを先に push し `git log origin/main..main` が空を確認 |
| Play のアップロードが弾かれる | `app.config.ts` の `versionCode` 上げ忘れ / prebuild し忘れ | `android/app/build.gradle` の値を確認（`check` が拾う） |
| デバッグビルドが「Unable to load script」 | dev-client がディープリンクを取りこぼし assets から読もうとした | dev-client のホームから「Recently opened」をタップ |
| 実機の利用者データが消えかける | release APK を Play 版に上書きインストール | 確認は必ず `.debug` で |
| 掲載文と実機の食い違い | 資料は機能追加のたびに黙って陳腐化する | 掲載文を触るときは `git log -- docs/<file>` で書かれた時点を出し、そこから入った PR を数え上げる |
| `expo start` が起動直後に死ぬ | 出力を `\| head -N` に通して SIGPIPE | ログはファイルへリダイレクトし、起動判定は `/status` が 200 を返すか |
| キーパッドのタップが1つ隣に入る | 読んだスクショが縮小表示されている | 表示倍率を掛けてから `input tap`、打鍵ごとにスクショで確認 |
| リリースノートが500字を超える | ラテン系は英語より1〜2割長い | 書いた直後に `len()` で測る |
| `.env` が無く、ビルドに値が入らない | `.env` は使わない運用（Bitwarden から注入）。素の `node scripts/release.mjs build` を叩いた | `pnpm release build`。`.env` を復元しない |
| `bws secret list に失敗`（終了コード null） | `bws` が PATH に無い、または `$LOCALAPPDATA` で組んだ PATH が D: に化けた | 「Claude の bash から Bitwarden を使う」の `/c/Users/...` の PATH を足す |
| production への `--commit` が 403 | サービスアカウントに本番リリースの権限が無い | 利用者が Play Console で昇格させる |
| debug のリビルドに10分待った | JS だけの変更なら不要 | `git diff -- package.json pnpm-lock.yaml app.config.ts plugins/` が空なら既存の `.debug` を使う |
