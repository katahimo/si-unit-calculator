import { describe, expect, it } from "vitest";

import {
  analyzeExpression,
  getCommonUnitSuggestions,
  getSameDimensionUnitSuggestions,
  getUnitInputHint,
  getUnitInsertionRange,
  hasDivisionOperator,
  getUnitSuggestions,
  getPrefixedUnitSuggestions,
  getUnitGroupSuggestions,
  insertUnitAtEnd,
  replaceExpressionRange,
  requiredUnitGroupFromError,
  shouldResetPaletteForKey,
  shouldResetPaletteForInput,
  insertedTextBetween,
} from "../lib/unit-input";
import { diagnoseCalculatorInput } from "../lib/calculator-input";

const kinds = (input: string, identifiers: string[] = []) =>
  analyzeExpression(input, identifiers).segments.filter((segment) => segment.kind !== "space").map((segment) => `${segment.text}:${segment.kind}`);

describe("式の単位ハイライト", () => {
  it("数値と単位と演算子を区別する", () => {
    expect(kinds("5cm + 1mm")).toEqual(["5:number", "cm:unit", "+:operator", "1:number", "mm:unit"]);
  });

  it("m/s のような複合単位を一つの単位として扱う", () => {
    expect(kinds("10m/s × 2min")).toEqual(["10:number", "m/s:unit", "×:operator", "2:number", "min:unit"]);
  });

  it("保存済み定数と関数は単位ではなく識別子として扱う", () => {
    expect(kinds("W × H", ["W", "H"])).toEqual(["W:identifier", "×:operator", "H:identifier"]);
    expect(kinds("sin(30deg)")).toEqual(["sin:identifier", "(:operator", "30:number", "deg:unit", "):operator"]);
    expect(kinds("a1 + 2cm", ["a1"])).toEqual(["a1:identifier", "+:operator", "2:number", "cm:unit"]);
  });

  it("定義中の定数名は未登録として警告しない", () => {
    expect(kinds("W = 3cm")).toEqual(["W:identifier", "=:operator", "3:number", "cm:unit"]);
  });

  it("別表記の単位も単位として認識し、正式な記号を添える", () => {
    const analysis = analyzeExpression("2hours + 30min");
    const hours = analysis.segments.find((segment) => segment.text === "hours");
    expect(hours?.kind).toBe("unit");
    expect(hours?.canonical).toBe("h");
    expect(analysis.unresolved).toEqual([]);
  });

  it("登録も計算もできない単位だけを未解決として抜き出す", () => {
    const analysis = analyzeExpression("5kmh + 3cm");
    expect(analysis.unresolved.map((segment) => segment.text)).toEqual(["kmh"]);
    const target = analysis.unresolved[0];
    expect(replaceExpressionRange("5kmh + 3cm", target.start, target.end, "km/h")).toBe("5km/h + 3cm");
  });
});

describe("πの識別子としてのハイライト", () => {
  it("単体のπを未解決ではなく識別子として扱う", () => {
    expect(kinds("π")).toEqual(["π:identifier"]);
    expect(kinds("2*π")).toEqual(["2:number", "*:operator", "π:identifier"]);
  });

  it("数値に*なしで続くπも識別子として扱う（単位サフィックスの空文字区間にしない）", () => {
    expect(kinds("2π")).toEqual(["2:number", "π:identifier"]);
  });

  it("πの直後に単位が続いても、πと単位それぞれを識別子・単位として切り分ける", () => {
    expect(kinds("πrad")).toEqual(["π:identifier", "rad:unit"]);
    expect(kinds("2πrad")).toEqual(["2:number", "π:identifier", "rad:unit"]);
    expect(analyzeExpression("2πrad").unresolved).toEqual([]);
  });

  it("πradという名前の既知の識別子がある場合は、π×radへ分割せず1つの識別子として扱う", () => {
    expect(kinds("πrad", ["πrad"])).toEqual(["πrad:identifier"]);
  });
});

describe("単位の候補提示", () => {
  it("記号の先頭一致で候補を返す", () => {
    const symbols = getUnitSuggestions("cm", { system: "metric" }).map((suggestion) => suggestion.unit.symbol);
    expect(symbols[0]).toBe("cm");
    expect(symbols).toContain("cm²");
  });

  it("英語表記や読みからも登録済み単位へ導く", () => {
    expect(getUnitSuggestions("hour", { system: "metric" })[0].unit.symbol).toBe("h");
    expect(getUnitSuggestions("sec", { system: "metric" })[0].unit.symbol).toBe("s");
    expect(getUnitSuggestions("inch", { system: "us" })[0].unit.symbol).toBe("in");
    expect(getUnitSuggestions("キロメートル", { system: "metric" })[0].unit.symbol).toBe("km");
  });

  it("日本語IMEが挟む空白を無視して記号に当てる", () => {
    // Google日本語入力は `kPa` を `k Pa` のように空白入りで確定することがある（実機で報告）。
    // 空白ありのまま完全一致として扱えないと、登録済みの単位が1位に来ない。
    expect(getUnitSuggestions("k Pa", { system: "metric" })[0].unit.symbol).toBe("kPa");
    expect(getUnitSuggestions("M Pa", { system: "metric" })[0].unit.symbol).toBe("MPa");
    expect(getUnitSuggestions("k m / h", { system: "metric" })[0].unit.symbol).toBe("km/h");
  });

  it("空白を含む単位名は空白ありのままでも引ける", () => {
    // **入力から空白を落とす実装にしてはいけない**——単位の名前には "square meter"・
    // "astronomical unit" のように空白を含むものが327件あり、落とすと引けなくなる。
    expect(getUnitSuggestions("square meter", { system: "metric" })[0].unit.symbol).toBe("m²");
    expect(getUnitSuggestions("astronomical unit", { system: "metric" })[0].unit.symbol).toBe("au");
    expect(getUnitSuggestions("light year", { system: "metric" })[0].unit.symbol).toBe("ly");
  });

  it("打ち間違いにも近い候補を返す", () => {
    expect(getUnitSuggestions("kmh", { system: "metric" }).map((suggestion) => suggestion.unit.symbol)).toContain("km/h");
    expect(getUnitSuggestions("hoir", { system: "metric" }).map((suggestion) => suggestion.unit.symbol)).toContain("h");
  });

  it("表示から外している単位は候補にも出さない", () => {
    const symbols = getUnitSuggestions("k", { system: "metric", includeUnit: (_, unitOption) => unitOption.symbol !== "kt" }).map((suggestion) => suggestion.unit.symbol);
    expect(symbols).not.toContain("kt");
  });

  it("よく使う単位は直近に使ったものを先に並べる", () => {
    const symbols = getCommonUnitSuggestions("metric", ["km/h", "min"]).map((suggestion) => suggestion.unit.symbol);
    expect(symbols.slice(0, 2)).toEqual(["km/h", "min"]);
    expect(new Set(symbols).size).toBe(symbols.length);
  });
});

describe("入力補助の切り替え", () => {
  it("数値だけのときは単位付けを案内する", () => {
    const hint = getUnitInputHint("120", { system: "metric" });
    expect(hint.kind).toBe("attach");
    expect(hint.start).toBe(3);
    expect(hint.candidates.length).toBeGreaterThan(0);
    expect(replaceExpressionRange("120", hint.start, hint.end, "km")).toBe("120km");
  });

  it("書きかけの単位は補完として案内する", () => {
    const hint = getUnitInputHint("5c", { system: "metric" });
    expect(hint.kind).toBe("complete");
    expect(hint.fragment).toBe("c");
    expect(hint.candidates.map((suggestion) => suggestion.unit.symbol)).toContain("cm");
    expect(replaceExpressionRange("5c", hint.start, hint.end, "cm")).toBe("5cm");
  });

  it("式の途中に解釈できない単位があれば修正として案内する", () => {
    const hint = getUnitInputHint("5kmh + 1cm", { system: "metric" });
    expect(hint.kind).toBe("fix");
    expect(hint.fragment).toBe("kmh");
    expect(hint.candidates.map((suggestion) => suggestion.unit.symbol)).toContain("km/h");
  });

  it("末尾が単位まで書き終えていれば追加ではなく差し替えとして案内する", () => {
    const hint = getUnitInputHint("5cm + 1mm", { system: "metric", recentUnits: ["mm"] });
    expect(hint.kind).toBe("replace");
    expect(hint.fragment).toBe("mm");
    expect(hint.candidates[0].unit.symbol).toBe("mm");
    expect(replaceExpressionRange("5cm + 1mm", hint.start, hint.end, "cm")).toBe("5cm + 1cm");
  });

  it("末尾に空白があっても直前の単位を差し替え対象として案内する", () => {
    const hint = getUnitInputHint("5cm + 1mm ", { system: "metric" });
    expect(hint.kind).toBe("replace");
    expect(hint.fragment).toBe("mm");
  });

  it("単位まで入力済みなら挿入候補に戻す", () => {
    const hint = getUnitInputHint("5cm + ", { system: "metric", recentUnits: ["cm"] });
    expect(hint.kind).toBe("insert");
    expect(hint.start).toBe(6);
    expect(hint.candidates[0].unit.symbol).toBe("cm");
  });

  it("未定義の定数・関数参照は単位の修正候補として扱わない", () => {
    // a1 は履歴が無い段階では未定義の識別子であり、「使えない単位」ではない。
    const hint = getUnitInputHint("a1 + 2cm", { system: "metric" });
    expect(hint.kind).not.toBe("fix");
    expect(hint.kind).not.toBe("complete");
  });

  it("同じ式の解析結果を渡せば再解析せずそのまま使う", () => {
    const analysis = analyzeExpression("5kmh + 1cm");
    const hint = getUnitInputHint("5kmh + 1cm", { system: "metric", analysis });
    expect(hint.kind).toBe("fix");
    expect(hint.fragment).toBe("kmh");
  });
});

describe("べき乗を含む複合単位", () => {
  it("m/s^2 のような ^ を含む別表記も一つの単位として認識する", () => {
    expect(kinds("10m/s^2")).toEqual(["10:number", "m/s^2:unit"]);
  });
});

describe("insertUnitAtEnd", () => {
  it("末尾が単位なら差し替える", () => {
    expect(insertUnitAtEnd("5cm + 1mm", "cm")).toBe("5cm + 1cm");
  });

  it("末尾に空白があっても直前の単位を差し替える", () => {
    expect(insertUnitAtEnd("5cm + 1mm ", "cm")).toBe("5cm + 1cm ");
  });

  it("末尾が数値のみなら末尾へ挿入する", () => {
    expect(insertUnitAtEnd("120", "km")).toBe("120km");
  });

  it("既知の識別子（他の定数の参照）は単位記号と同じ綴りでも上書きせず、末尾へ追加する", () => {
    // min という名前のローカル定数を参照しているとき、min が単位記号でもあるからといって差し替えてはならない。
    expect(insertUnitAtEnd("2 * min", "s", ["min"])).toBe("2 * mins");
  });

  it("キャレットを指定すれば末尾ではなくその位置の単位を差し替える", () => {
    // "5cm + 1mm" の cm（インデックス1〜3）の上にキャレットがあるとき、末尾の mm ではなく cm を差し替える。
    expect(insertUnitAtEnd("5cm + 1mm", "km", [], 2)).toBe("5km + 1mm");
  });

  it("キャレットが数値の途中にあれば、数値の直後へ単位付けする", () => {
    // "12" の途中（インデックス1）にキャレットがあっても、数値をまたいで単位が入り込まないよう数値の直後へ付ける。
    expect(insertUnitAtEnd("12 + 3cm", "km", [], 1)).toBe("12km + 3cm");
  });

  it("キャレットが単位でも数値でもない位置なら、そのままキャレット位置へ挿入する", () => {
    expect(insertUnitAtEnd("+3cm", "km", [], 0)).toBe("km+3cm");
  });
});

describe("getUnitInsertionRange", () => {
  it("単位の上なら単位の範囲を返す", () => {
    expect(getUnitInsertionRange("5cm + 1mm", 2)).toEqual({ start: 1, end: 3 });
  });

  it("数値の途中なら数値の直後（挿入のみ）を返す", () => {
    expect(getUnitInsertionRange("120", 1)).toEqual({ start: 3, end: 3 });
  });
});

describe("キャレット位置に応じた入力補助", () => {
  it("式の途中にある単位の上にキャレットがあれば、末尾ではなくその単位を差し替え対象にする", () => {
    // "5cm + 1mm" の cm（インデックス1〜3）の直後（インデックス3）にキャレットを置く。
    const hint = getUnitInputHint("5cm + 1mm", { system: "metric", caret: 3 });
    expect(hint.kind).toBe("replace");
    expect(hint.fragment).toBe("cm");
    expect(hint.start).toBe(1);
    expect(hint.end).toBe(3);
    expect(replaceExpressionRange("5cm + 1mm", hint.start, hint.end, "km")).toBe("5km + 1mm");
  });

  it("キャレットが単位の途中にあっても同じ単位を対象にする", () => {
    const hint = getUnitInputHint("5cm + 1mm", { system: "metric", caret: 2 });
    expect(hint.kind).toBe("replace");
    expect(hint.fragment).toBe("cm");
  });

  it("差し替え候補は同じ次元（長さ）の単位だけに絞られる", () => {
    const hint = getUnitInputHint("5cm + 1mm", { system: "metric", caret: 2 });
    const symbols = hint.candidates.map((suggestion) => suggestion.unit.symbol);
    expect(symbols).toContain("mm");
    expect(symbols).toContain("m");
    expect(symbols).not.toContain("kg");
    expect(symbols).not.toContain("s");
  });

  it("キャレットが数値の途中にあれば、その数値への単位付けを案内する", () => {
    const hint = getUnitInputHint("120 + 3cm", { system: "metric", caret: 1 });
    expect(hint.kind).toBe("attach");
    expect(hint.start).toBe(3);
  });

  it("複数の不正な単位があっても、キャレットが乗っている方を優先して修正候補を出す", () => {
    // kmz と kmh の両方が不正だが、キャレットは前半の kmz（インデックス1〜4）の上にある。
    const hint = getUnitInputHint("5kmz + 1kmh", { system: "metric", caret: 3 });
    expect(hint.kind).toBe("fix");
    expect(hint.fragment).toBe("kmz");
  });

  it("キャレットが末尾のときは従来どおり最後に見つかった不正な単位を案内する", () => {
    // 末尾ではない位置の書き間違いなので、caret省略時（末尾扱い）は complete ではなく fix になる。
    const hint = getUnitInputHint("5kmz + 1kmh + 2cm", { system: "metric" });
    expect(hint.kind).toBe("fix");
    expect(hint.fragment).toBe("kmh");
  });
});

describe("getSameDimensionUnitSuggestions", () => {
  it("同じ次元の単位だけを返す", () => {
    const symbols = getSameDimensionUnitSuggestions("cm", { system: "metric" }).map((suggestion) => suggestion.unit.symbol);
    expect(symbols).toContain("mm");
    expect(symbols).toContain("km");
    expect(symbols).not.toContain("kg");
  });

  it("解決できない単位テキストには空配列を返す（呼び出し側でのフォールバックを促す）", () => {
    expect(getSameDimensionUnitSuggestions("notaunit", { system: "metric" })).toEqual([]);
  });

  it("表示から外している単位は候補にも出さない", () => {
    const symbols = getSameDimensionUnitSuggestions("m", { system: "metric", includeUnit: (_, unitOption) => unitOption.symbol !== "au" }).map((suggestion) => suggestion.unit.symbol);
    expect(symbols).not.toContain("au");
  });
});

describe("指数表記の数値", () => {
  // 評価器（lib/units.ts）は 2e-6C や 8.99e9N を正しく計算できるのに、解析側だけが独自の
  // 「[0-9.]の並び」で数値を切っていたため、指数部が「使えない単位」として赤く表示されていた。
  // プリセット（クーロンの法則の q₁ = 2e-6C、k = 8.99e9N*m^2/C^2）が実際に踏んでいたケース。
  it("指数部を数値トークンに含める（2e-6C）", () => {
    const segments = analyzeExpression("2e-6C").segments.map((segment) => [segment.kind, segment.text]);
    expect(segments).toEqual([["number", "2e-6"], ["unit", "C"]]);
  });

  it("正の指数でも単位と分離できる（8.99e9N）", () => {
    const segments = analyzeExpression("8.99e9N").segments.map((segment) => [segment.kind, segment.text]);
    expect(segments).toEqual([["number", "8.99e9"], ["unit", "N"]]);
  });

  it("指数表記を含む式に「使えない単位」が残らない", () => {
    expect(analyzeExpression("2e-6C").unresolved).toEqual([]);
    expect(analyzeExpression("8.99e9N*m^2/C^2").unresolved).toEqual([]);
    expect(analyzeExpression("6.674e-11N*m^2/kg^2").unresolved).toEqual([]);
  });

  // e を単独で書いたとき（自然対数の底）は従来どおり識別子として扱われ、指数表記に吸われない。
  it("指数部として成立しない e は数値に吸収しない", () => {
    const segments = analyzeExpression("2*e").segments.map((segment) => [segment.kind, segment.text]);
    expect(segments).toEqual([["number", "2"], ["operator", "*"], ["identifier", "e"]]);
  });
});

describe("数値直後の単位サフィックス", () => {
  // 数値の直後は、評価器が識別子より先に単位として貪欲に読む区間（lib/units.ts の unitSuffixEnd）。
  // 解析側が識別子集合を先に見て語を切っていたため、定数名 m を持つノート（運動方程式など）で
  // "3m/s^2" が m（識別子）・/・s^2 に割れ、単位チップが s^2 だけを差し替えて "3m/G" になっていた。
  it("定数名と同じ綴りの単位でも複合単位を丸ごと1区間にする", () => {
    const segments = analyzeExpression("3m/s^2", ["m", "a"]).segments.map((segment) => [segment.kind, segment.text]);
    expect(segments).toEqual([["number", "3"], ["unit", "m/s^2"]]);
  });

  it("単位チップの差し替えが複合単位の全体に効く", () => {
    expect(insertUnitAtEnd("3m/s^2", "G", ["m", "a"])).toBe("3G");
    expect(insertUnitAtEnd("9.8m/s²", "G", ["m", "a"])).toBe("9.8G");
  });

  // "*" で繋いだ複合単位（N*m など）も1区間にする。以前は "*" を区切りとして扱っておらず、
  // "3N*m" の m だけが差し替え対象（定数名に m があると識別子扱いで追記）になっていた。
  it("アスタリスクで繋いだ複合単位も1区間にする", () => {
    const segments = analyzeExpression("3N*m", ["m"]).segments.map((segment) => [segment.kind, segment.text]);
    expect(segments).toEqual([["number", "3"], ["unit", "N*m"]]);
    expect(insertUnitAtEnd("3N*m", "J", ["m"])).toBe("3J");
  });

  // 区切りの綴りは評価器の normalize() が受け付けるもの（* / × · ÷）に揃える。揃えないと、
  // SI表記そのままの "3N·m"（formatQuantityが · を使う）で N までしか読まず、単位チップが
  // m だけを差し替えて "3N·J" になる。
  it("· × ÷ で繋いだ複合単位も1区間にする", () => {
    expect(analyzeExpression("3N·m").segments.map((segment) => [segment.kind, segment.text])).toEqual([["number", "3"], ["unit", "N·m"]]);
    expect(analyzeExpression("3N×m").segments.map((segment) => [segment.kind, segment.text])).toEqual([["number", "3"], ["unit", "N×m"]]);
    expect(analyzeExpression("6m÷s").segments.map((segment) => [segment.kind, segment.text])).toEqual([["number", "6"], ["unit", "m÷s"]]);
    expect(insertUnitAtEnd("3N·m", "J")).toBe("3J");
  });

  // 数値と単位の間の空白は評価器が読み飛ばすので、解析側も同じ扱いにする。
  it("数値と単位の間に空白があっても単位として読む", () => {
    const segments = analyzeExpression("3 m/s^2", ["m"]).segments.map((segment) => [segment.kind, segment.text]);
    expect(segments).toEqual([["number", "3"], ["space", " "], ["unit", "m/s^2"]]);
  });

  // 単位の始まりでない文字が続くときは取り込まない（"2m*3" は m まで）。
  it("区切りの先が単位でなければ取り込まない", () => {
    const segments = analyzeExpression("2m*3", ["m"]).segments.map((segment) => [segment.kind, segment.text]);
    expect(segments).toEqual([["number", "2"], ["unit", "m"], ["operator", "*"], ["number", "3"]]);
  });

  // 数値の直後でない語は従来どおり識別子が優先される（"m*a" は定数の掛け算）。
  it("数値の直後でなければ識別子の解決を優先する", () => {
    const segments = analyzeExpression("m*a", ["m", "a"]).segments.map((segment) => [segment.kind, segment.text]);
    expect(segments).toEqual([["identifier", "m"], ["operator", "*"], ["identifier", "a"]]);
  });

  // 区切りの先が既知の識別子なら単位側へ巻き込まない（"kg*s" は単位として成立してしまうため、
  // s が手順の結果記号のときに式の意味が変わる）。
  it("区切りの先が既知の識別子なら単位に巻き込まない", () => {
    const segments = analyzeExpression("kg*s", ["s"]).segments.map((segment) => [segment.kind, segment.text]);
    expect(segments).toEqual([["unit", "kg"], ["operator", "*"], ["identifier", "s"]]);
  });
});

describe("式が要求している次元の単位を出す", () => {
  const requiredGroupFor = (expression: string) => requiredUnitGroupFromError(diagnoseCalculatorInput(expression, []).error);

  it("裸の数値を足し引きしている式から、反対側の単位グループを読む", () => {
    // 2kg×0.25×9.8m/s²-5 の 5 に付けるべき単位は力。よく使う単位（m・km・g・s）では見当違いになる。
    expect(requiredGroupFor("2kg×0.25×9.8m/s²-5")).toBe("force");
    expect(requiredGroupFor("5cm + 1")).toBe("length");
    expect(requiredGroupFor("3 + 12V")).toBe("voltage");
  });

  it("どちらへ寄せたいか決められない式では何も返さない", () => {
    // 両辺とも次元を持つ式は、キャレットが単位の上にあり同じ次元での差し替え候補が出る経路になる。
    expect(requiredGroupFor("3m + 2kg")).toBeUndefined();
    // 次元不一致以外のエラー・エラーなしの式も対象外。
    expect(requiredGroupFor("3m × 2kg")).toBeUndefined();
    expect(requiredGroupFor("1 ÷ 0")).toBeUndefined();
    expect(requiredUnitGroupFromError(null)).toBeUndefined();
    expect(requiredUnitGroupFromError(new Error("boom"))).toBeUndefined();
  });

  it("グループidを渡すと、その次元の単位だけを地域優先で並べる", () => {
    const force = getUnitGroupSuggestions("force", { system: "metric" });
    expect(force.length).toBeGreaterThan(0);
    expect(force.every((suggestion) => suggestion.group.id === "force")).toBe(true);
    expect(force.map((suggestion) => suggestion.unit.symbol)).toContain("N");
    // 未知のid・空文字は空を返す（呼び出し側でよく使う単位へフォールバックできるようにするため）。
    expect(getUnitGroupSuggestions("", { system: "metric" })).toEqual([]);
    expect(getUnitGroupSuggestions("no-such-group", { system: "metric" })).toEqual([]);
  });

  it("単位付けの候補が、要求されている次元の単位に入れ替わる", () => {
    const expression = "2kg×0.25×9.8m/s²-5";
    const common = getUnitInputHint(expression, { system: "metric", caret: expression.length });
    const required = getUnitInputHint(expression, { system: "metric", caret: expression.length, requiredGroup: requiredGroupFor(expression) });
    expect(common.kind).toBe("attach");
    expect(required.kind).toBe("attach");
    // 案内する範囲（単位を差し込む位置）は変えず、候補だけを差し替える。
    expect(required.start).toBe(common.start);
    expect(required.end).toBe(common.end);
    expect(required.candidates.map((candidate) => candidate.unit.symbol)).toContain("N");
    expect(required.candidates.every((candidate) => candidate.group.id === "force")).toBe(true);
  });

  it("要求が読めないときは従来どおりよく使う単位を出す", () => {
    const hint = getUnitInputHint("5", { system: "metric", caret: 1, requiredGroup: undefined });
    expect(hint.kind).toBe("attach");
    expect(hint.candidates.map((candidate) => candidate.unit.symbol)).toEqual(
      getCommonUnitSuggestions("metric", [], { limit: 8 }).map((candidate) => candidate.unit.symbol),
    );
  });
});

describe("接頭語を打った直後の候補", () => {
  const after = (expression: string) =>
    getUnitInputHint(expression, { system: "metric", caret: expression.length, limit: 6 }).candidates.map((candidate) => candidate.unit.symbol);

  it("その接頭語で始まる単位を先に出す（大文字小文字を取り違えない）", () => {
    // 接頭語キー（app/(tabs)/index.tsx の PREFIX_KEYS）を押した直後に見える候補。
    // m=ミリ / M=メガ・k=キロ / K=ケルビン は別物なので、綴りが一致する候補を先に出す。
    expect(after("4.7M")[0]).toBe("MHz");
    expect(after("4.7M")).toContain("MΩ");
    expect(after("4.7M")).toContain("MPa");
    // 以前は大文字小文字を無視した完全一致が勝ち、M の1位が m（メートル）・k の1位が K（ケルビン）だった。
    expect(after("4.7k")[0]).not.toBe("K");
    expect(after("4.7k")[0]).toBe("km");
    expect(after("2n")[0]).toBe("nC");
    expect(after("100µ")[0]).toBe("µA");
    expect(after("5c")[0]).toBe("cm");
  });

  it("綴りが崩れた入力では従来のスコア順のまま（打ち間違いを拾い続ける）", () => {
    // 綴り一致をスコアより強くしても、全候補が同じ扱いになる入力では並びが変わらない。
    const suggest = (query: string) => getUnitSuggestions(query, { system: "metric", limit: 4 }).map((candidate) => candidate.unit.symbol);
    expect(suggest("mpa")[0]).toBe("MPa");
    expect(suggest("MPA")[0]).toBe("MPa");
    expect(suggest("newtn")[0]).toBe("N");
    expect(suggest("ohm")[0]).toBe("Ω");
    // 今回足した圧力・応力の単位も別表記から引ける。
    expect(suggest("n/mm2")[0]).toBe("N/mm²");
    expect(suggest("kgf/cm2")[0]).toBe("kgf/cm²");
    expect(suggest("pascal")).toContain("hPa");
  });
});

describe("接頭語キーの候補（記号そのものが単位でもある接頭語）", () => {
  const after = (prefix: string) =>
    getPrefixedUnitSuggestions(prefix, { system: "metric", limit: 8 }).map((candidate) => candidate.unit.symbol);

  it("m を押したら milli の単位が出る（メートルの差し替え候補にならない）", () => {
    // `m` は単体でメートルとして解決できるので、接頭語キーで入れたという意図を状態で持たないと
    // 「単位の差し替え」の経路に入り、レールが長さの単位（cm・km・µm・in・ft）だけになって
    // mA・mV・ms が消える（app/(tabs)/index.tsx の prefixEntry）。
    expect(after("m")).toContain("mA");
    expect(after("m")).toContain("mV");
    expect(after("m")).toContain("ms");
    // 押した本人がメートルを打ちたかった場合もあるので、完全一致は先頭に残す。
    expect(after("m")[0]).toBe("m");
    // 長さの差し替え候補（cm・km）はここには出ない。接頭語 m で始まらないため。
    expect(after("m")).not.toContain("cm");
    expect(after("m")).not.toContain("km");
  });

  it("G も同じ穴だった（標準重力として解決するため）", () => {
    expect(after("G")).toEqual(["G", "GPa", "Gal"]);
  });

  it("接頭語＋単位に分解できる記号を、同じ長さの別物より先に出す", () => {
    // 記号の長さだけで並べると mi（マイル）・m²・m³ が mA・mV を8件の枠から押し出す。
    const m = after("m");
    expect(m.indexOf("mA")).toBeLessThan(8);
    expect(m).not.toContain("mi");
    // 判定に isBuiltInUnitSymbol は使えない（接頭辞分解も通るので Gal の残り "al" が
    // a(アト)+l(リットル) として真になる）。登録済み単位の一覧で見ていることの担保。
    expect(after("G").indexOf("GPa")).toBeLessThan(after("G").indexOf("Gal"));
  });

  it("接頭語で始まる単位が無ければ空（呼び出し側が困らないこと）", () => {
    expect(getPrefixedUnitSuggestions("", { system: "metric" })).toEqual([]);
    expect(getPrefixedUnitSuggestions("zz", { system: "metric" })).toEqual([]);
  });
});

describe("接頭語キーの候補を今の式の文脈へ寄せる", () => {
  const after = (prefix: string, options: { recentUnits?: string[]; contextUnits?: string[] } = {}) =>
    getPrefixedUnitSuggestions(prefix, { system: "metric", limit: 8, ...options }).map((candidate) => candidate.unit.symbol);

  it("接頭語の分解でしか解決されない単位（kWh）も文脈として数える", () => {
    // `2kWh / 3` で k を押した人に欲しいのは kW・kJ。kWh は UnitOption が無いので
    // findRegisteredUnit では引けず、登録の有無だけで判定すると文脈が丸ごと落ちていた。
    const withKwh = after("k", { contextUnits: ["kWh"] });
    expect(withKwh).toEqual(after("k", { contextUnits: ["J"] }));
    expect(withKwh.indexOf("kJ")).toBeLessThan(withKwh.indexOf("km"));
  });

  it("文脈が無ければ従来どおりの並び", () => {
    // 回帰の目印として先頭3件を固定する（文脈を渡さない限り並びは変わらない）。
    expect(after("k").slice(0, 3)).toEqual(["km", "kg", "kt"]);
  });

  it("式に V があれば、レールの8件が電気の単位で埋まる（kΩ が km・kg より前）", () => {
    // `12V / 4.7k` で欲しいのは kΩ。**抵抗は電圧と別のグループ**なので、グループ一致だけでは
    // 何も持ち上がらない（UNIT_GROUP_CLUSTERS が「同じ分野」を表す）。
    const withVolt = after("k", { contextUnits: ["V"] });
    // 同じグループ（電圧）が先頭、その次は分野の中の順位（UNIT_GROUP_CLUSTERS の並び）。
    expect(withVolt.slice(0, 4)).toEqual(["kV", "kΩ", "kW", "kJ"]);
    expect(withVolt.indexOf("kΩ")).toBeLessThan(withVolt.indexOf("km"));
    expect(withVolt.indexOf("kW")).toBeLessThan(withVolt.indexOf("kg"));
  });

  it("直近に使った単位は完全一致の次に来る", () => {
    expect(after("k", { recentUnits: ["kN"] })[0]).toBe("kN");
    // 記号そのものが単位でもある接頭語では、完全一致の方が先。
    expect(after("m", { recentUnits: ["mA"] }).slice(0, 2)).toEqual(["m", "mA"]);
  });

  it("完全一致は文脈より強い（メートルの近道を奪わない）", () => {
    const withVolt = after("m", { contextUnits: ["V"] });
    expect(withVolt[0]).toBe("m");
    expect(withVolt.slice(1, 4)).toEqual(["mV", "mA", "mΩ"]);
  });

  it("式に長さがあれば力学側が上がる（分野が違えば結果も違う）", () => {
    expect(after("k", { contextUnits: ["m"] })[0]).toBe("km");
    expect(after("k", { contextUnits: ["m"] })).not.toContain("kV");
  });

  it("解決できない記号は文脈として無視する", () => {
    expect(after("k", { contextUnits: ["zzz"] })).toEqual(after("k"));
  });
});

describe("掛け算・割り算の相手の候補をレールへ渡す", () => {
  // lib/unit-context-suggestions.ts が組み立てた候補（ここではその形だけを模す）。
  const companion = getUnitGroupSuggestions("resistance", { system: "metric", limit: 3 });

  it("要求されている次元が無いときは、渡された候補をそのまま出す", () => {
    // `12V ÷ ` は次元不一致のエラーが出ない（掛け算・割り算はどんな次元でも通る）ので、
    // 従来はよく使う単位（mm・cm・m・km・g…）が並んでいた場面。
    const insert = getUnitInputHint("12V ÷ ", { system: "metric", caret: 6, companionCandidates: companion });
    expect(insert.kind).toBe("insert");
    expect(insert.candidates.map((candidate) => candidate.unit.symbol)).toEqual(companion.map((candidate) => candidate.unit.symbol));
    // 数値を打ち始めた「単位付け」の場面でも同じ候補を出す（`12V/4.7` → kΩ）。
    const attach = getUnitInputHint("12V/4.7", { system: "metric", caret: 7, companionCandidates: companion });
    expect(attach.kind).toBe("attach");
    expect(attach.candidates.map((candidate) => candidate.unit.symbol)).toEqual(companion.map((candidate) => candidate.unit.symbol));
  });

  it("要求されている次元がある式では、そちらを優先する", () => {
    // 式が数学的に要求している次元（力）の方が、実例からの推測より確か。
    const expression = "2kg×0.25×9.8m/s²-5";
    const hint = getUnitInputHint(expression, { system: "metric", caret: expression.length, requiredGroup: "force", companionCandidates: companion });
    expect(hint.candidates.every((candidate) => candidate.group.id === "force")).toBe(true);
  });

  it("渡された候補が空なら、従来どおりよく使う単位へ落とす", () => {
    const hint = getUnitInputHint("5", { system: "metric", caret: 1, companionCandidates: [] });
    expect(hint.candidates.map((candidate) => candidate.unit.symbol)).toEqual(
      getCommonUnitSuggestions("metric", [], { limit: 8 }).map((candidate) => candidate.unit.symbol),
    );
  });
});

describe("入力欄の書き換えで新しく入った文字", () => {
  it("末尾への打ち込みと途中への挿入", () => {
    expect(insertedTextBetween("12", "12+")).toBe("+");
    expect(insertedTextBetween("1m", "1km")).toBe("k");
  });

  it("範囲選択の置き換えは式が短くなっても同じ長さでも拾う", () => {
    // 選択した `5m` を `+` で置き換えると式は短くなる。長くなった分だけ見ていると空になり、
    // 演算子を打ったのにパレットが解除されなかった（CodeRabbitが#69で検出）。
    expect(insertedTextBetween("3+5m", "3++")).toBe("+");
    expect(insertedTextBetween("12", "1+")).toBe("+");
    expect(insertedTextBetween("12V/4.7", "12V*4.7")).toBe("*");
  });

  it("削除だけなら空", () => {
    expect(insertedTextBetween("12+", "12")).toBe("");
    expect(insertedTextBetween("", "")).toBe("");
  });

  it("貼り付けた文字列のどこかに演算子があればパレットを解除する", () => {
    // `12` を選んで `+3` を貼り付けると末尾は `3`。末尾だけ見ると演算子を入れたのに解除されない
    // （CodeRabbitが#69で検出）。
    expect(shouldResetPaletteForInput("12", "+3")).toBe(true);
    expect(shouldResetPaletteForInput("12", "12+")).toBe(true);
    expect(shouldResetPaletteForInput("3+5m", "3++")).toBe(true);
    expect(shouldResetPaletteForInput("1", "1×10^")).toBe(true);
    // OSのキーボードから打った `=`（定数定義 `W = 3cm` の区切り）。キーパッドの = は
    // submitCalculation が解除するが、この経路はそこを通らない。
    expect(shouldResetPaletteForInput("W", "W=")).toBe(true);
    expect(shouldResetPaletteForKey("=")).toBe(true);
    // 数字・単位の綴りだけなら解除しない（同じ項を書いている途中）。
    expect(shouldResetPaletteForInput("12", "123")).toBe(false);
    expect(shouldResetPaletteForInput("1", "1km")).toBe(false);
    expect(shouldResetPaletteForInput("12+", "12")).toBe(false);
  });
});

describe("単位パレットのカテゴリ選択を解除するキー", () => {
  it("演算子・括弧・べき乗・数学関数で解除する", () => {
    // 長さを選んで cm を入れたあと ÷ を押した人が次に入れたいのは時間で、長さではない。
    ["+", "-", "×", "÷", "*", "/", "(", ")", "^"].forEach((key) => expect(shouldResetPaletteForKey(key), key).toBe(true));
    // 複数文字のキー（編集キーの ×10^ と数学シートの関数）は末尾の1文字で判断する。
    expect(shouldResetPaletteForKey("×10^")).toBe(true);
    expect(shouldResetPaletteForKey("sin(")).toBe(true);
    expect(shouldResetPaletteForKey("atan2(")).toBe(true);
  });

  it("同じ項を書いている途中の操作では解除しない", () => {
    // 数字・小数点・削除・全消し・上付き・接頭語キー・定数記号。ここで解除すると、選んだ
    // カテゴリが1文字打つたびに消えて選び直しになる。
    ["0", "7", ".", "⌫", "AC", "²", "³", "k", "M", "µ", "m", "π", "e", ""].forEach((key) => expect(shouldResetPaletteForKey(key), key).toBe(false));
  });
});

describe("hasDivisionOperator", () => {
  const segmentsOf = (expression: string) => analyzeExpression(expression).segments;

  it("割り算の演算子があれば true（キーパッドの ÷ と OSキーボードの / の両方）", () => {
    expect(hasDivisionOperator(segmentsOf("1/5"))).toBe(true);
    expect(hasDivisionOperator(segmentsOf("1 ÷ 5"))).toBe(true);
    expect(hasDivisionOperator(segmentsOf("12V / 4.7kΩ"))).toBe(true);
  });

  it("単位の中の / は割り算として数えない", () => {
    // `0.25m/s` の `/` は複合単位の一部。ここを true にすると、割り算を打っていない式まで
    // 「分数が見たい」と判定して結果カードに分数チップが出る。
    expect(hasDivisionOperator(segmentsOf("0.25m/s"))).toBe(false);
    expect(hasDivisionOperator(segmentsOf("3m/s^2"))).toBe(false);
    expect(hasDivisionOperator(segmentsOf("15km/L"))).toBe(false);
  });

  it("割り算が無い式は false", () => {
    expect(hasDivisionOperator(segmentsOf("5cm + 1mm"))).toBe(false);
    expect(hasDivisionOperator(segmentsOf("2kg * 9.8m/s^2"))).toBe(false);
    expect(hasDivisionOperator(segmentsOf(""))).toBe(false);
  });
});

describe("定数の累乗", () => {
  const kinds = (expression: string, identifiers: string[]) => analyzeExpression(expression, identifiers).segments.map((segment) => `${segment.kind}:${segment.text}`);

  it("単位と同じ綴りの定数は、指数が付いても定数として読む", () => {
    expect(kinds("0.5*a*t^2", ["a", "t"])).toEqual(["number:0.5", "operator:*", "identifier:a", "operator:*", "identifier:t", "operator:^", "number:2"]);
    expect(kinds("t²", ["t"])).toEqual(["identifier:t", "operator:²"]);
  });

  it("単位の区切りの先が定数の累乗なら、単位へ巻き込まない", () => {
    expect(kinds("kg/t^2", ["t"])).toEqual(["unit:kg", "operator:/", "identifier:t", "operator:^", "number:2"]);
  });

  it("数値の直後と、定数が無いときは単位のまま", () => {
    expect(kinds("2m/s^2", ["s"])).toEqual(["number:2", "unit:m/s^2"]);
    expect(kinds("m^2", [])).toEqual(["unit:m^2"]);
  });
});
