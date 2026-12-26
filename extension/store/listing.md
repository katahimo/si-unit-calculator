# Chrome ウェブストアの掲載文

デベロッパー ダッシュボードの「ストアの掲載情報」に、言語ごとに貼り付ける。タイトルと概要（132字まで）は `extension/public/_locales/<言語>/messages.json` から自動で入るので、ここには書かない。

| 欄 | 入れるもの |
|---|---|
| カテゴリ | ツール |
| ストア アイコン | `extension/public/icons/128.png` |
| スクリーンショット | `images/<言語>/1-basic.png` から `5-local.png` まで番号順に5枚。言語ごとに入れる |
| プロモーション タイル（小） | `images/small-tile-440x280.png`（全言語共通） |
| マーキー プロモーション タイル | `images/marquee-1400x560.png`（全言語共通） |

- 打ち込む式の小数点は、どの言語でも `.` で書く（独・仏・西・葡で `,` を打つと `.` に直る）。答えの小数点は言語に従う。
- 拡張に無い機能（計算ノート・自作単位）は、Android 版の説明としてだけ書く。
- 同じ語を不自然にくり返さない（ストアの目安は5回まで）。キーワードの詰め込みとして掲載を止められることがある。
- 画像は `pnpm extension:build` のあと `pnpm extension:images` で作り直す。

## English (`en`)

```
UnitCalc is a calculator for Chrome's side panel that computes with units, not just numbers. Type an expression with its units and the answer appears next to the page you are reading.

(500m + 1km) ÷ 1min = 25 m/s
2kg × 9.8m/s² = 19.6 N
R = 4.7kΩ
12V ÷ R = 2.55319 mA

ONE CALCULATION PER LINE
Every line has a number. Write #1 to use the answer of line 1. Change an earlier line and the lines that use it update.
Name a value once, such as R = 4.7kΩ, and use R in the lines below.

CLICK A UNIT TO CONVERT
Click the unit in an answer to choose another one, for example m/s to km/h. Units you can use are suggested while you type.

UNIT MISTAKES, EXPLAINED
Type 3m + 2kg and the reason appears under the line: "Cannot add or subtract Length (m) and Mass (kg)."

FRACTIONS, SIGNIFICANT FIGURES, 10ⁿ
Read every answer another way with the buttons at the top: √8 as 2√2, 12V ÷ 4.7kΩ as ≈ 2.6 mA in significant figures, or whole numbers in binary, octal and hexadecimal. Times are also split, such as 27 h 46 m 40 s.

MADE FOR THE KEYBOARD
• Enter starts the next line, and the up and down arrows move between lines
• Type 4.7kohm to get 4.7kΩ
• Paste several lines at once
• Click an answer to copy it

Good for homework, lab reports, circuit calculations and checking a hand calculation.

PRIVATE
Your calculations are saved only in this browser. The extension does not read web pages, sends no data and needs no account. It is free and has no ads.

UnitCalc is also an Android app, which adds notebooks with ready-made formulas. Calculations are not synced between the two.
```

## 日本語 (`ja`)

```
UnitCalc は、数字だけでなく単位も含めて計算する電卓です。Chrome のサイドパネルに開くので、ページを見ながら計算できます。単位を付けて式を打つと、その場で答えが出ます。

(500m + 1km) ÷ 1min = 25 m/s
2kg × 9.8m/s² = 19.6 N
R = 4.7kΩ
12V ÷ R = 2.55319 mA

■ 1行に1つの計算
行には番号が付きます。#1 と書けば、1行目の答えを使えます。前の行を直すと、その答えを使う行も計算し直します。
R = 4.7kΩ のように名前を付けると、下の行で R と書くだけで使えます。

■ 単位を押して変換
答えの単位を押すと、m/s から km/h のように別の単位を選べます。打っている間は、使える単位の候補が出ます。

■ 単位の間違いを、理由つきで表示
3m + 2kg と打つと、式の下に「長さ (m) と 質量 (kg) は足し引きできません」と出ます。

■ 分数・有効数字・10ⁿ
上のボタンで、答えの読み方をまとめて切り替えられます。√8 は 2√2、12V ÷ 4.7kΩ は有効数字で ≈ 2.6 mA、整数は2進・8進・16進でも読めます。時間は 27 h 46 m 40 s のようにも表示します。

■ キーボードで速く打てる
・Enter で次の行へ、↑ と ↓ で行を移動
・4.7kohm と打つと 4.7kΩ に変換
・複数行をまとめて貼り付け
・答えを押すとコピー

電験・電工の勉強、実験レポート、回路の計算、手計算の確認に使えます。

■ データはブラウザの中だけ
計算はこのブラウザにだけ保存します。閲覧中のページは読まず、データも送信しません。登録は不要で、無料・広告なしです。

Android アプリの UnitCalc もあります。アプリでは、公式が入った計算ノートも使えます。拡張機能とアプリの計算は同期しません。
```

## Español (`es`)

```
UnitCalc es una calculadora para el panel lateral de Chrome que calcula con las unidades, no solo con los números. Escribe una expresión con sus unidades y el resultado aparece junto a la página que estás leyendo.

(500m + 1km) ÷ 1min = 25 m/s
2kg × 9.8m/s² = 19,6 N
R = 4.7kΩ
12V ÷ R = 2,55319 mA

UN CÁLCULO POR LÍNEA
Cada línea tiene un número. Escribe #1 para usar el resultado de la línea 1. Si cambias una línea anterior, se recalculan las que la usan.
Da nombre a un valor, por ejemplo R = 4.7kΩ, y usa R en las líneas siguientes.

HAZ CLIC EN LA UNIDAD PARA CONVERTIR
Haz clic en la unidad de un resultado para elegir otra, por ejemplo de m/s a km/h. Mientras escribes, aparecen sugerencias.

ERRORES EXPLICADOS
Escribe 3m + 2kg y verás el motivo debajo: «No se puede sumar ni restar Longitud (m) y Masa (kg)».

FRACCIONES, CIFRAS SIGNIFICATIVAS, 10ⁿ
Con los botones de arriba eliges cómo leer los resultados: √8 como 2√2, 12V ÷ 4.7kΩ como ≈ 2,6 mA con cifras significativas, y los enteros en binario, octal o hexadecimal. Los tiempos también se desglosan: 27 h 46 m 40 s.

PENSADA PARA EL TECLADO
• Intro pasa a la línea siguiente, y las flechas arriba y abajo cambian de línea
• Escribe 4.7kohm y obtienes 4.7kΩ
• Pega varias líneas a la vez
• Haz clic en un resultado para copiarlo

Útil para problemas de física, informes de laboratorio, circuitos y para comprobar un cálculo a mano.

PRIVADA
Los cálculos se guardan solo en este navegador. La extensión no lee páginas web, no envía datos y no necesita cuenta. Es gratuita y no tiene anuncios.

UnitCalc también es una app para Android, que añade cuadernos con fórmulas listas para usar. Los cálculos no se sincronizan entre ambas.
```

## Português (Brasil) (`pt_BR`)

```
UnitCalc é uma calculadora para o painel lateral do Chrome que calcula com as unidades, não só com os números. Digite uma expressão com as unidades e o resultado aparece ao lado da página que você está lendo.

(500m + 1km) ÷ 1min = 25 m/s
2kg × 9.8m/s² = 19,6 N
R = 4.7kΩ
12V ÷ R = 2,55319 mA

UM CÁLCULO POR LINHA
Cada linha tem um número. Escreva #1 para usar o resultado da linha 1. Se você mudar uma linha anterior, as que dependem dela são recalculadas.
Dê nome a um valor, como R = 4.7kΩ, e use R nas linhas seguintes.

CLIQUE NA UNIDADE PARA CONVERTER
Clique na unidade de um resultado para escolher outra, por exemplo de m/s para km/h. Enquanto você digita, aparecem sugestões.

ERROS EXPLICADOS
Digite 3m + 2kg e o motivo aparece embaixo: "Não é possível somar nem subtrair Comprimento (m) e Massa (kg)."

FRAÇÕES, ALGARISMOS SIGNIFICATIVOS, 10ⁿ
Com os botões de cima você escolhe como ler os resultados: √8 como 2√2, 12V ÷ 4.7kΩ como ≈ 2,6 mA com algarismos significativos, e os inteiros em binário, octal ou hexadecimal. Os tempos também são separados: 27 h 46 m 40 s.

FEITA PARA O TECLADO
• Enter vai para a próxima linha, e as setas para cima e para baixo mudam de linha
• Digite 4.7kohm para obter 4.7kΩ
• Cole várias linhas de uma vez
• Clique em um resultado para copiá-lo

Útil para exercícios de física, relatórios de laboratório, circuitos e para conferir uma conta feita à mão.

PRIVADA
Os cálculos ficam salvos apenas neste navegador. A extensão não lê páginas da web, não envia dados e não exige conta. É gratuita e não tem anúncios.

O UnitCalc também é um app para Android, que inclui cadernos com fórmulas prontas. Os cálculos não são sincronizados entre os dois.
```

## Deutsch (`de`)

```
UnitCalc ist ein Einheitenrechner für die Seitenleiste von Chrome. Er rechnet mit den Einheiten, nicht nur mit den Zahlen. Du tippst einen Ausdruck mit Einheiten ein, und das Ergebnis steht neben der Seite, die du gerade liest.

(500m + 1km) ÷ 1min = 25 m/s
2kg × 9.8m/s² = 19,6 N
R = 4.7kΩ
12V ÷ R = 2,55319 mA

EINE BERECHNUNG PRO ZEILE
Jede Zeile hat eine Nummer. Mit #1 rechnest du mit dem Ergebnis von Zeile 1 weiter. Änderst du eine frühere Zeile, werden alle Zeilen neu berechnet, die sie verwenden.
Gib einem Wert einen Namen, zum Beispiel R = 4.7kΩ, und schreib darunter einfach R.

EINHEIT ANKLICKEN, UMRECHNEN
Klicke im Ergebnis auf die Einheit und wähle eine andere, zum Beispiel km/h statt m/s. Beim Tippen erscheinen passende Vorschläge.

EINHEITENFEHLER, GLEICH ERKLÄRT
Bei 3m + 2kg steht der Grund direkt unter der Zeile: „Länge (m) und Masse (kg) können nicht addiert oder subtrahiert werden.“

BRÜCHE, SIGNIFIKANTE STELLEN, 10ⁿ
Mit den Tasten oben wählst du, wie du die Ergebnisse liest: √8 als 2√2, 12V ÷ 4.7kΩ mit signifikanten Stellen als ≈ 2,6 mA, ganze Zahlen binär, oktal oder hexadezimal. Zeiten werden zusätzlich aufgeteilt, etwa 27 h 46 m 40 s.

FÜR DIE TASTATUR GEMACHT
• Enter beginnt die nächste Zeile, die Pfeiltasten nach oben und unten wechseln die Zeile
• Aus 4.7kohm wird 4.7kΩ
• Mehrere Zeilen auf einmal einfügen
• Ein Klick auf das Ergebnis kopiert es

Für Ausbildung und Klausurvorbereitung, Laborberichte, Schaltungen und zum Gegenprüfen einer Handrechnung.

BLEIBT IN DEINEM BROWSER
Berechnungen werden nur in diesem Browser gespeichert. Die Erweiterung liest keine Webseiten, sendet keine Daten und braucht kein Konto. Sie ist kostenlos und werbefrei.

UnitCalc gibt es auch als Android-App, dort zusätzlich mit Rechenheften und fertigen Formeln. Berechnungen werden zwischen beiden nicht synchronisiert.
```

## Français (`fr`)

```
UnitCalc est une calculatrice pour le panneau latéral de Chrome qui calcule avec les unités, pas seulement avec les nombres. Tapez une expression avec ses unités : le résultat s'affiche à côté de la page que vous lisez.

(500m + 1km) ÷ 1min = 25 m/s
2kg × 9.8m/s² = 19,6 N
R = 4.7kΩ
12V ÷ R = 2,55319 mA

UN CALCUL PAR LIGNE
Chaque ligne a un numéro. Écrivez #1 pour reprendre le résultat de la ligne 1. Si vous modifiez une ligne, celles qui l'utilisent se recalculent.
Donnez un nom à une valeur, par exemple R = 4.7kΩ, puis écrivez R plus bas.

CLIQUEZ SUR L'UNITÉ POUR CONVERTIR
Cliquez sur l'unité d'un résultat pour en choisir une autre, par exemple km/h au lieu de m/s. Des suggestions apparaissent pendant la saisie.

LES ERREURS SONT EXPLIQUÉES
Tapez 3m + 2kg et la raison s'affiche juste en dessous : « Impossible d'additionner ou de soustraire Longueur (m) et Masse (kg). »

FRACTIONS, CHIFFRES SIGNIFICATIFS, 10ⁿ
Les boutons du haut changent la lecture des résultats : √8 devient 2√2, 12V ÷ 4.7kΩ devient ≈ 2,6 mA en chiffres significatifs, et les entiers se lisent en binaire, octal ou hexadécimal. Les durées sont aussi décomposées : 27 h 46 m 40 s.

PENSÉE POUR LE CLAVIER
• Entrée passe à la ligne suivante, les flèches haut et bas changent de ligne
• 4.7kohm devient 4.7kΩ
• Collez plusieurs lignes à la fois
• Cliquez sur un résultat pour le copier

Utile en physique-chimie, pour les comptes rendus de TP, les circuits et la vérification d'un calcul à la main.

TOUT RESTE DANS VOTRE NAVIGATEUR
Les calculs sont enregistrés uniquement dans ce navigateur. L'extension ne lit aucune page web, n'envoie aucune donnée et ne demande pas de compte. Elle est gratuite et sans publicité.

UnitCalc existe aussi en application Android, avec en plus des carnets de formules prêtes à l'emploi. Les calculs ne sont pas synchronisés entre les deux.
```
