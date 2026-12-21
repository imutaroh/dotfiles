import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, panes, focused, theme, run, window, layout, nextCommand, exec, hc, home, notify } from "herdr";
import { parse, pick, plan } from "./equalize.js";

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
// Herdr にあるのは境界を px だけ動かす pane.resize だけなので、端末の桁と行を測る → 動かす → 測り直す、をそろうまで繰り返す（計算は equalize.js）。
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
