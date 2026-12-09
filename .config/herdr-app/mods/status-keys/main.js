import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, theme, run, window, layout, nextCommand, exec, home } from "herdr";

// Herdr 付属の workspace-status を複製して改変したもの（Apache-2.0。LICENSES/Herdr-Apache-2.0.txt を参照）。
// 表示は元のまま、キーの受け口を足しただけ。
// keys.json の "status-keys.cycle"（閉→Files→Changes→Issues→閉）と、
// "status-keys.files" / ".changes" / ".issues" で右パネルを操作する。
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

export default class WorkspaceStatus extends View {
  init(_props, cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "cycle") cyclePanel();
        else if (c === "unread") nextWaiting();
        // Cmd+Shift+B: 今見ているタブのアプリ内ブラウザのペインを出す／閉じる（herdr-browser が無ければ何も起きない）
        else if (c === "browser") exec(`${home()}/.local/bin/herdr-browser`, ["toggle"], { timeout: 5000 }).catch(() => null);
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
