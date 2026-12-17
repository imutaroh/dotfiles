// Drops in the tab bar: where a dragged tab lands, and which group it ends in.
// Runs main.js with Herdr stubbed out: node --test .config/herdr-app/mods/tab-groups/tests
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs
  .readFileSync(path.join(__dirname, "..", "main.js"), "utf8")
  .replace(/^import .*$/gm, "")
  .replace("export default class", "class");

function load(names, groups, tabs) {
  const space = { id: "sp", active: true, tabs: names.map((n) => ({ id: n, name: n, active: n === "active", settled: false })) };
  let store = { "tab-groups": { groups, tabs } };
  const run = (cmd, a) => {
    const list = space.tabs;
    const tab = list.find((t) => t.id === a.id);
    if (cmd === "tab.move") { list.splice(list.indexOf(tab), 1); list.splice(a.index - 1, 0, tab); }
    if (cmd === "tab.settle") tab.settled = true;
    if (cmd === "tab.unsettle") tab.settled = false;
  };
  const stubs = {
    View: class {}, spaces: () => [space], run, shared: (k) => store[k], setShared: (k, v) => { store[k] = v; },
    machines: () => [{ layout: "ready" }], panes: () => [],
  };
  const { Bar, gapTarget } = new Function(...Object.keys(stubs), source + "\nreturn { Bar, gapTarget };")(...Object.values(stubs));
  const bar = Object.create(Bar.prototype);
  return {
    drop: (from, to) => bar.drop(from, to, space),
    order: () => space.tabs.map((t) => t.id),
    groupOf: (id) => store["tab-groups"].tabs[id] ?? null,
    dropInGap: (from, slots, x) => bar.drop(from, gapTarget(slots, x), space),
  };
}

const GROUPS = [
  { id: "later", name: "Later", color: "ansi4", folded: true },
  { id: "work", name: "work", color: "ansi5", folded: false },
];
// The bar reads: [Later: L1 L2] [work: W1 W2 W3] master end
const setup = () => load(
  ["L1", "L2", "W1", "W2", "W3", "master", "end"],
  GROUPS,
  { L1: "later", L2: "later", W1: "work", W2: "work", W3: "work" },
);

test("dropped on the left half of a chip, a tab goes before the group and stays out of it", () => {
  const h = setup();
  h.drop({ tab: "master" }, { group: "later", after: false });
  assert.deepEqual(h.order(), ["master", "L1", "L2", "W1", "W2", "W3", "end"]);
  assert.equal(h.groupOf("master"), null);
});

test("dropped on the left half of the second chip, a tab goes between the groups", () => {
  const h = setup();
  h.drop({ tab: "master" }, { group: "work", after: false });
  assert.deepEqual(h.order(), ["L1", "L2", "master", "W1", "W2", "W3", "end"]);
  assert.equal(h.groupOf("master"), null);
});

test("dropped on the right half of a chip, a tab joins the group at its front", () => {
  const h = setup();
  h.drop({ tab: "master" }, { group: "work", after: true });
  assert.deepEqual(h.order(), ["L1", "L2", "master", "W1", "W2", "W3", "end"]);
  assert.equal(h.groupOf("master"), "work");
});

test("dropped on the right half of a group's last tab, a tab goes after the group and stays out of it", () => {
  const h = setup();
  h.drop({ tab: "end" }, { tab: "W3", after: true });
  assert.deepEqual(h.order(), ["L1", "L2", "W1", "W2", "W3", "end", "master"]);
  assert.equal(h.groupOf("end"), null);
});

test("dropped between two tabs of a group, a tab joins it there", () => {
  const h = setup();
  h.drop({ tab: "end" }, { tab: "W2", after: false });
  assert.deepEqual(h.order(), ["L1", "L2", "W1", "end", "W2", "W3", "master"]);
  assert.equal(h.groupOf("end"), "work");
});

test("a group's tab dropped on the right half of the last tab leaves the group and goes rightmost", () => {
  const h = setup();
  h.drop({ tab: "W1" }, { tab: "end", after: true });
  assert.deepEqual(h.order(), ["L1", "L2", "W2", "W3", "master", "end", "W1"]);
  assert.equal(h.groupOf("W1"), null);
});

test("a group's last tab dropped just before itself stays in the group", () => {
  const h = setup();
  h.drop({ tab: "W3" }, { tab: "W2", after: true });
  assert.deepEqual(h.order(), ["L1", "L2", "W1", "W2", "W3", "master", "end"]);
  assert.equal(h.groupOf("W3"), "work");
});

test("an ungrouped tab dropped on another ungrouped tab goes on the side it was dropped", () => {
  const h = setup();
  h.drop({ tab: "end" }, { tab: "master", after: false });
  assert.deepEqual(h.order(), ["L1", "L2", "W1", "W2", "W3", "end", "master"]);
});

// Folded Later shows only its chip: [Later] [work W1 W2 W3] master end, each slot 100 wide with a 3px gap.
const SLOTS = [{ group: "later" }, { group: "work" }, { tab: "W1" }, { tab: "W2" }, { tab: "W3" }, { tab: "master" }, { tab: "end" }]
  .map((to, i) => ({ to, x: 10 + i * 103, width: 100 }));

test("dropped in the gap before the first chip, a tab goes leftmost and out of every group", () => {
  const h = setup();
  h.dropInGap({ tab: "end" }, SLOTS, 5);
  assert.deepEqual(h.order(), ["end", "L1", "L2", "W1", "W2", "W3", "master"]);
  assert.equal(h.groupOf("end"), null);
});

test("dropped in the gap between two groups, a tab goes between them and out of both", () => {
  const h = setup();
  h.dropInGap({ tab: "end" }, SLOTS, 111);
  assert.deepEqual(h.order(), ["L1", "L2", "end", "W1", "W2", "W3", "master"]);
  assert.equal(h.groupOf("end"), null);
});

test("dropped in the gap between a chip and its first tab, a tab joins the group there", () => {
  const h = setup();
  h.dropInGap({ tab: "end" }, SLOTS, 214);
  assert.deepEqual(h.order(), ["L1", "L2", "end", "W1", "W2", "W3", "master"]);
  assert.equal(h.groupOf("end"), "work");
});

test("dropped in the gap after a group's last tab, a tab goes after the group and out of it", () => {
  const h = setup();
  h.dropInGap({ tab: "end" }, SLOTS, 523);
  assert.deepEqual(h.order(), ["L1", "L2", "W1", "W2", "W3", "end", "master"]);
  assert.equal(h.groupOf("end"), null);
});

test("dropped in the empty bar after the tabs, a tab goes rightmost", () => {
  const h = setup();
  h.dropInGap({ tab: "W1" }, SLOTS, 2000);
  assert.deepEqual(h.order(), ["L1", "L2", "W2", "W3", "master", "end", "W1"]);
  assert.equal(h.groupOf("W1"), null);
});
