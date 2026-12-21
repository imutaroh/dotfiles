// ペインの等分: 大きさから分割の形を読み取り、境界の動かし方を出す。
// 実行: node --test .config/herdr-app/mods/status-keys/tests/equalize.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// main.js を、Herdr の import を外して読み込む（計算の部分は Herdr を呼ばない）
const source = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8").replace(/^import .*$/gm, "").replace("export default class", "class");
const { parse, pick, plan } = new Function("View", source + "\nreturn { parse, pick, plan };")(class {});

const CELL = { w: 8, h: 17 };
const leaf = (pane, w, h) => ({ pane, w, h });
const shape = (n) => (n.kids ? n.dir + "(" + n.kids.map(shape).join(",") + ")" : n.pane);

test("横に 2 枚: 広いほうから狭いほうへ境界を動かす", () => {
  const [tree] = parse([leaf("A", 200, 50), leaf("B", 100, 50)]);
  assert.equal(shape(tree), "row(A,B)");
  assert.deepEqual(plan(tree, CELL), [{ pane: "A", direction: "right", px: -400 }]);
});

test("横に 3 枚: 1 つの分割として 3 等分する", () => {
  const [tree] = parse([leaf("A", 150, 50), leaf("B", 75, 50), leaf("C", 75, 50)]);
  assert.equal(shape(tree), "row(A,B,C)");
  assert.deepEqual(plan(tree, CELL), [{ pane: "A", direction: "right", px: -400 }, { pane: "B", direction: "right", px: -200 }]);
});

test("左に 1 枚、右に上下 2 枚: 左右を半分ずつ、右の上下も半分ずつ", () => {
  const [tree] = parse([leaf("A", 200, 50), leaf("B", 100, 34), leaf("C", 100, 14)]);
  assert.equal(shape(tree), "row(A,col(B,C))");
  assert.deepEqual(plan(tree, CELL), [{ pane: "A", direction: "right", px: -400 }, { pane: "B", direction: "down", px: -170 }]);
});

test("上下 2 枚の上が左右 2 枚: 境界は下端・右端に接するペインを指す", () => {
  const [tree] = parse([leaf("A", 100, 10), leaf("B", 195, 10), leaf("C", 300, 38)]);
  assert.equal(shape(tree), "col(row(A,B),C)");
  assert.deepEqual(plan(tree, CELL), [{ pane: "A", direction: "down", px: 238 }, { pane: "A", direction: "right", px: 380 }]);
});

test("そろっていれば何も動かさない（1 桁に満たない端数は追わない）", () => {
  for (const tree of parse([leaf("A", 154, 52), leaf("B", 155, 52)])) assert.deepEqual(plan(tree, CELL), []);
});

test("大きさが合う読み方が無ければ空", () => {
  assert.deepEqual(parse([leaf("A", 200, 50), leaf("B", 100, 20)]), []);
  assert.deepEqual(parse([leaf("A", 200, 50)]), []);
});

test("幅がそろった「左 1 枚、右に上下 2 枚」は縦 3 枚とも読める: 表示域の大きさで選ぶ", () => {
  const trees = parse([leaf("A", 150, 50), leaf("B", 150, 34), leaf("C", 150, 14)]);
  assert.deepEqual(trees.map(shape).sort(), ["col(A,B,C)", "row(A,col(B,C))"]);
  const tree = pick(trees, { w: 305, h: 50 });
  assert.equal(shape(tree), "row(A,col(B,C))");
  assert.deepEqual(plan(tree, CELL), [{ pane: "B", direction: "down", px: -170 }]);
  assert.equal(shape(pick(trees, { w: 150, h: 102 })), "col(A,B,C)");
});

// 以下は layouts/mine.json の実画面で測った値（1 枚だけのときは 313 桁 × 52 行）
const AREA = { w: 313, h: 52 };

test("実測: 左 1 枚、右に上下 2 枚（そろった状態）は動かさない", () => {
  const tree = pick(parse([leaf("A", 154, 52), leaf("B", 154, 24), leaf("C", 154, 23)]), AREA);
  assert.equal(shape(tree), "row(A,col(B,C))");
  assert.deepEqual(plan(tree, CELL), []);
});

test("実測のすき間: 左 1 枚、右に上下 3 枚", () => {
  const tree = pick(parse([leaf("A", 154, 52), leaf("B", 154, 22), leaf("C", 154, 10), leaf("D", 154, 10)]), AREA);
  assert.equal(shape(tree), "row(A,col(B,C,D))");
  assert.deepEqual(plan(tree, CELL), [{ pane: "B", direction: "down", px: -136 }, { pane: "C", direction: "down", px: -68 }]);
});

test("実測のすき間: 上に横 3 枚、下に 1 枚", () => {
  const tree = pick(parse([leaf("A", 150, 24), leaf("B", 51, 24), leaf("C", 101, 24), leaf("D", 313, 23)]), AREA);
  assert.equal(shape(tree), "col(row(A,B,C),D)");
  assert.deepEqual(plan(tree, CELL).map((m) => m.pane + " " + m.direction), ["A right"]);
});
