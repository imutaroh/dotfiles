import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, panes, focused, theme, run, window, layout, nextCommand, exec, hc, home, notify } from "herdr";

// Herdr 付属の workspace-status を複製して改変したもの（Apache-2.0。LICENSES/Herdr-Apache-2.0.txt を参照）。
// 表示は元のまま、キーの受け口を足しただけ。
// keys.json の "status-keys.cycle"（閉→Files→Changes→Issues→閉）と、
// "status-keys.files" / ".changes" / ".issues" で右パネルを操作する。"status-keys.equalize" は今のタブのペインを等分する。
// 動きはタブバー右端のボタンと同じ（表示中なら閉じる、それ以外なら切り替えて開く）。
// issues は fork の imutaroh/herdr-github-panels の mod（無ければ cycle は layout.select が空振りする）。
const PANELS = ["files", "changes", "issues"];

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

function togglePanel(id) {
  const root = layout();
  const panel = find(root, "panel"), body = find(root, "panel-body");
  if (!panel) return;
  if (!panel.hidden && body?.active === id) run("layout.hide", { id: "panel" });
  else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
}

// 閉じている → Files → Changes → 閉じる、の順に1段進める
function cyclePanel() {
  const root = layout();
  const panel = find(root, "panel"), body = find(root, "panel-body");
  if (!panel) return;
  const now = panel.hidden ? null : body?.active ?? null;
  const next = now === null ? PANELS[0] : PANELS[PANELS.indexOf(now) + 1];
  if (!next) run("layout.hide", { id: "panel" });
  else { run("layout.select", { stack: "panel-body", child: next }); run("layout.show", { id: "panel" }); }
}

// 待っているエージェントへ順に飛ぶ。入力待ち（blocked）を先、見ていない間に終わったもの（done）を後にし、
// 同じ組の中は新しく変わった順。いまフォーカスしているものの次へ進む（tanuuuuuuu/dotfiles の my-keys の考え方を自分で書き直した）
function nextWaiting() {
  const rank = { blocked: 0, done: 1 };
  const list = agents().filter(a => a.status in rank).sort((a, b) => rank[a.status] - rank[b.status] || b.seq - a.seq);
  if (!list.length) return;
  const at = list.findIndex(a => a.focused);
  run("agent.focus", { terminal: list[(at + 1) % list.length].address });
}

// ---- ペインの等分（"status-keys.equalize"）の計算。ここから plan までは Herdr に触らず、数だけを扱う（tests/equalize.test.cjs が確かめる）。
// 別ファイルに分けない: リンクで置いた mod は、フォルダの外を指す import を Herdr が読まない
// Herdr は「どのペインがどの分割に入っているか」を mod に見せないので、各ペインの大きさ（桁と行）と並び順から分割の形を読み取る。
// 読み取った形の上で、同じ分割に並ぶペイン（と、ペインのかたまり）を同じ大きさにそろえる境界の動かし方を返す。

// 隣り合うペインのあいだに挟まる枠・見出し・すき間の大きさの見積もり（横は桁、縦は行）。
// layouts/mine.json で測ると横も縦も 5 前後、付属の main では 2〜4。文字の大きさでも変わるので、1 か所につき ±GAP_SLACK の幅を見る
const GAP = { w: 4, h: 4 };
const GAP_SLACK = 2;
// 同じ分割に並ぶもの同士の、分割と直交する向きの大きさのずれをここまで許す（桁・行の丸めの分）。すき間を含むかたまりには、その分の幅を足す
const TOLERANCE = 2;

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const shape = (node) => (node.kids ? node.dir + "(" + node.kids.map(shape).join(",") + ")" : node.pane);

// a と b を dir（"row": 横並び、"col": 縦並び）の 1 つの分割としてつなぐ。直交する向きの大きさが合わなければ null。
// Herdr は同じ向きの分割を入れ子にしない（横に 3 枚なら 3 枚で 1 つの分割）ので、同じ向きの子はほどいて並べる
function join(dir, a, b, gap) {
  const along = dir === "row" ? "w" : "h", across = dir === "row" ? "h" : "w";
  const kids = [a, b].flatMap((n) => (n.dir === dir ? n.kids : [n]));
  const sizes = kids.map((k) => k[across]);
  const miss = Math.max(...sizes) - Math.min(...sizes);
  if (miss > TOLERANCE + Math.max(...kids.map((k) => k.slack?.[across] ?? 0))) return null;
  return {
    dir, kids,
    [along]: sum(kids.map((k) => k[along])) + (kids.length - 1) * gap[along],
    [across]: sum(sizes) / sizes.length,
    // すき間の見積もりの誤差で、この大きさがどこまでずれうるか
    slack: {
      [along]: sum(kids.map((k) => k.slack?.[along] ?? 0)) + (kids.length - 1) * GAP_SLACK,
      [across]: Math.max(...kids.map((k) => k.slack?.[across] ?? 0)),
    },
    miss: miss + sum(kids.map((k) => k.miss ?? 0)),
  };
}

// leaves: [{ pane, w, h }]。panes() の順（分割の木をたどった順。左から右、上から下）に並んだ 1 つのタブのペイン。
// 大きさが合う分割の木（{ dir, kids, w, h, slack, miss } とペインそのもの）を、ずれの小さい順に全部返す。
// 同じ大きさのペインが並ぶと、横並びとも縦並びとも読めて 1 つに決まらない。そのときは pick で表示域の大きさと照らして選ぶ
function parse(leaves, gap = GAP) {
  const memo = new Map();
  const read = (from, to) => {
    if (to - from === 1) return [leaves[from]];
    const key = from + ":" + to;
    if (memo.has(key)) return memo.get(key);
    const found = new Map();
    for (let cut = from + 1; cut < to; cut++) {
      for (const a of read(from, cut)) for (const b of read(cut, to)) for (const dir of ["row", "col"]) {
        const node = join(dir, a, b, gap);
        if (node && !found.has(shape(node))) found.set(shape(node), node);
      }
    }
    const list = [...found.values()].sort((a, b) => a.miss - b.miss);
    memo.set(key, list);
    return list;
  };
  return leaves.length > 1 ? read(0, leaves.length) : [];
}

// 読み方の候補から、全体の大きさがタブの表示域 area（{ w, h }。ペイン 1 枚をズームしたときの桁と行）にいちばん近いものを選ぶ
function pick(trees, area) {
  const off = (t) => Math.abs(t.w - area.w) / area.w + Math.abs(t.h - area.h) / area.h;
  return trees.reduce((best, t) => (off(t) < off(best) ? t : best));
}

// node の右端（dir が "row"）か下端（"col"）に接しているペインを 1 つ返す。pane.resize はペインを指して境界を動かすので、その指す先
const edge = (node, dir) => (node.kids ? edge(node.dir === dir ? node.kids[node.kids.length - 1] : node.kids[0], dir) : node);

// 分割ごとに、子を同じ大きさにする境界の動かし方（pane.resize の引数）を返す。cell は 1 桁・1 行のピクセル数の見積もり。
// 1 桁・1 行に満たないずれは動かさない（端数は割り切れないので、追い続けると行ったり来たりする）
function plan(node, cell) {
  if (!node?.kids) return [];
  const along = node.dir === "row" ? "w" : "h";
  const sizes = node.kids.map((k) => k[along]), each = sum(sizes) / sizes.length;
  const moves = [];
  let before = 0;
  node.kids.slice(0, -1).forEach((kid, i) => {
    before += sizes[i];
    const cells = (i + 1) * each - before;
    if (Math.abs(cells) >= 1) moves.push({ pane: edge(kid, node.dir).pane, direction: node.dir === "row" ? "right" : "down", px: Math.round(cells * cell[along]) });
  });
  return moves.concat(node.kids.flatMap((kid) => plan(kid, cell)));
}

// 1 桁・1 行のピクセル数の見積もり。ずれていても、動かしたあとに測り直してもう一度動かすので、数回でそろう
const CELL = { w: 8, h: 17 };
const PASSES = 5;
let equalizing = false;
// タブの表示域の大きさ（桁と行）。分割の読み方が割れたときにだけ、ペインを 1 枚ズームして測り、覚えておく
let area = null;

const pause = () => exec("sleep", ["0.2"]); // 動かした結果が端末の桁と行に出るのを待つ（mod に setTimeout は無い）
const size = async terminal => { const t = JSON.parse((await hc(["get", terminal, "--json"])).stdout); return { w: t.cols, h: t.rows }; };
const near = (tree, area) => Math.abs(tree.w - area.w) <= 4 + tree.slack.w && Math.abs(tree.h - area.h) <= 4 + tree.slack.h;

// Cmd+Ctrl+E: 今見ているタブのペインを等分する。同じ分割に並ぶペイン（と、ペインのかたまり）を同じ大きさにそろえる。
// Herdr にあるのは境界を px だけ動かす pane.resize だけなので、端末の桁と行を測る → 動かす → 測り直す、をそろうまで繰り返す。
// 大きさが取れるのは端末だけなので、端末でないペイン（アプリ内ブラウザなど）があるタブでは何もしない
async function equalize() {
  if (equalizing) return;
  equalizing = true;
  try {
    const at = focused();
    const mine = panes().filter(p => p.tab === at?.tab);
    if (mine.length < 2 || mine.some(p => p.zoomed)) return;
    const fail = body => void notify({ title: "ペインを等分できません", body, level: "warning" });
    if (mine.some(p => !p.terminal)) return fail("端末でないペイン（ブラウザなど）があるタブには未対応です");
    for (let pass = 0; pass < PASSES; pass++) {
      const sizes = await Promise.all(mine.map(p => size(p.terminal)));
      const trees = parse(mine.map((p, i) => ({ pane: p.pane, ...sizes[i] })));
      if (!trees.length) return fail("ペインの並びを大きさから読み取れませんでした");
      let tree = trees[0];
      // 読み方で動かし方が変わるときだけ、表示域の大きさと照らして選ぶ。覚えている大きさがどの読み方とも合わなければ（窓やパネルの幅が変わった）測り直す
      if (new Set(trees.map(t => JSON.stringify(plan(t, CELL)))).size > 1) {
        if (!area || !trees.some(t => near(t, area))) {
          const whole = mine.find(p => p.pane === at.pane) ?? mine[0];
          run("pane.zoom", { pane: whole.pane });
          await pause();
          area = await size(whole.terminal);
          run("pane.zoom", { pane: whole.pane });
          await pause();
        }
        tree = pick(trees, area);
      }
      const moves = plan(tree, CELL);
      if (!moves.length) return;
      for (const move of moves) run("pane.resize", move);
      await pause();
    }
  } catch {
    // hc が読めないなど。そこで終える
  } finally {
    equalizing = false;
  }
}

export default class WorkspaceStatus extends View {
  init(_props, cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "cycle") cyclePanel();
        else if (c === "unread") nextWaiting();
        // Cmd+Shift+B: 今見ているタブのアプリ内ブラウザのペインを出す／閉じる（herdr-browser が無ければ何も起きない）
        else if (c === "browser") exec(`${home()}/.local/bin/herdr-browser`, ["toggle"], { timeout: 5000 }).catch(() => null);
        else if (c === "equalize") equalize();
        else if (PANELS.includes(c)) togglePanel(c);
        cx.notify();
      }
    });
  }

  render() {
    const t = theme();
    const space = spaces().find(s => s.active);
    const list = agents();
    const needs = list.filter(a => a.status === "blocked").length;
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    return h_flex().size_full().px(14).gap(16).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), el => el.child(label("branch", space.branch)))
      .child(h_flex().gap(6).items_center().child(div().size(6).rounded(3).bg(t.dim)).child(`${list.length} agents`)
        .when(needs > 0, el => el.child(div().text_color(t.blocked).child(`· ${needs} needs you`))))
      .child(div().flex_1())
      .child(div().id("palette").text_color(t.dim).on_click(() => run("app.palette")).child(`${window()?.platform === "macos" ? "⌘" : "Ctrl"} Shift P  commands`));
  }
}
