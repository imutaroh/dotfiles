// The sidebar's agents as a tree: the first tab in the bar (the orchestrator, master) at the
// root with a crown, the tab groups under it, each group's agents under the group, and
// their sub-agents under them. No title row and no padding.
//
// Changed from the `agents` mod shipped with Herdr (https://github.com/herdrdev/herdr-app, Apache-2.0):
// the list is a tree split by tab group (the sort menu and the Priority view are gone),
// a right-click menu on the rows, and rows named after each agent's session instead of its tab.
//
// The groups belong to the tab-groups mod and live in its shared state; nothing is stored here.
//   Header click      folds the group, the same as its chip in the tab bar; tab-groups' sync does the settling
//   Folded group      keeps only agents whose tabs still show in the bar (shown or needing input)
//   Row right-click   opens tab-groups' tab menu, to move the tab to another group

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, window, layout } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

// What the agent's own terminal title says about its session, or null when it only
// names the program, a folder or a host. A folder is looked for in the raw title,
// because `clean` takes a leading "~/" or "/" off along with the spinner.
function sessionTitle(a) {
  const live = clean(a.title);
  const folder = /^[^\p{L}\p{N}~/]*[~/]/u.test(a.title ?? "") || /^[A-Za-z]:\\/.test(live);
  const telling = live && !folder && live !== a.program?.name && !live.includes("@") && live.toLowerCase() !== a.program?.key;
  return telling ? live : null;
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
const kidStatus = (k, listed) => {
  const s = listed.get(k.address) ?? k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
const ROW = 32;
// Each tree level steps in this far.
const STEP = 16;
// The orchestrator's badge behind its crown.
const ROOT_COLOR = "#e8c46b";

const GROUPS_KEY = "tab-groups";
// The same colors as tab-groups.
const COLORS = { ansi2: "#9fc08f", ansi4: "#81a2be", ansi3: "#d9a679", ansi5: "#b294bb", ansi6: "#8abeb7", ansi1: "#cf8fa3" };
const groupOf = (tg, tabId) => tg.groups.find((g) => g.id === tg.tabs[tabId]);
// The same rule as hidden in tab-groups.
const tucked = (tab, g) => Boolean(g?.folded) && !tab?.active && tab?.status !== "blocked";

// The tab bar's order: a group sits where its first tab is, and ungrouped agents go last.
function byTabGroup(list, tg, tabs) {
  const position = (a) => {
    const g = groupOf(tg, a.tab);
    return g ? tabs.findIndex((t) => tg.tabs[t.id] === g.id) : tabs.length;
  };
  return [...list].sort((x, y) => position(x) - position(y));
}

function toggleGroup(gid) {
  const tg = shared(GROUPS_KEY);
  setShared(GROUPS_KEY, { ...tg, groups: tg.groups.map((g) => (g.id === gid ? { ...g, folded: !g.folded } : g)) });
}

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// The agent's icon from the app's program table: a one-color glyph or a picture.
function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

export default class Agents extends View {
  init(_props, cx) {
    this.folded = new Set();
    // Each agent's last state and when it changed (ms), kept across restarts.
    this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}");
    this.pins = JSON.parse(localStorage.getItem("pins") ?? "[]");
    cx.timer.every(30000, (cx) => cx.notify());
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    // Gone and old: the list alone is empty right after a start.
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > 30 * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  setPins(pins) {
    this.pins = pins;
    localStorage.setItem("pins", JSON.stringify(pins));
  }

  // Drops pins of agents that ended. Only for machines the list has heard from:
  // right after a start, or while a machine connects, its agents aren't listed yet.
  prunePins(all) {
    const machine = (addr) => (addr.includes("/") ? addr.split("/")[0] : "");
    const heard = new Set(all.map((k) => machine(k.address)));
    const live = new Set(all.filter((k) => k.state === "live").map((k) => k.address));
    const kept = this.pins.filter((p) => !heard.has(machine(p)) || live.has(p));
    if (kept.length !== this.pins.length) this.setPins(kept);
  }

  since(a) {
    return this.changed[a.address]?.at ?? 0;
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
  tree(all, addr, lead = []) {
    const kids = all.filter((k) => k.parent === addr && k.state === "live");
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"] },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"]),
      ];
    });
  }

  subRow(t, s, shown, lead) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const pic = icon(k.program, 14, t.foreground);
    const on = k.address === shown;
    return h_flex()
      .id(`sub-${k.address}`)
      .pr(6)
      .h(ROW)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12.5)
      .when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_click(() => this.peek(k.address))
      .children(this.rail(t, [...lead, ...s.lines]))
      .when(Boolean(pic), el => el.child(div().ml(2).mr(6).child(pic)))
      .child(div().flex_1().truncate().text_color(on ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))
      .child(this.status(t, { status: st }));
  }

  status(t, a) {
    const color = t[a.status] ?? t.dim;
    if (a.status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (a.status === "blocked") return div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    // Idle: a ring; done: a dot.
    if (a.status === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    return div().size(7).mx(3).flex_none().rounded(4).bg(a.status === "done" ? color : t.dim + "00");
  }

  // One column of the tree's lines, 12px wide and as tall as a row:
  // "│" passes by, "├" branches off, "└" is the last branch, "" is empty.
  rail(t, lines, h = ROW) {
    return lines.map((l) => div().w(STEP).h(h).flex_none().relative()
      .when(l === "│" || l === "├", (el) => el.child(div().absolute().left(6).top(0).bottom(0).w(1).bg(t.border)))
      .when(l === "└", (el) => el.child(div().absolute().left(6).top(0).h(h / 2).w(1).bg(t.border)))
      .when(l === "├" || l === "└", (el) => el.child(div().absolute().left(6).top(h / 2).w(STEP - 8).h(1).bg(t.border))));
  }

  render(cx) {
    const t = theme();
    const collapsed = narrow();
    let list = agents();
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    const shown = focused()?.agent;
    const now = Date.now();
    this.track(list, now);
    const tg = shared(GROUPS_KEY) ?? { groups: [], tabs: {} };
    const tabs = spaces().flatMap(s => s.tabs);
    list = byTabGroup(list, tg, tabs);
    this.prunePins(all);
    // The first tab in the bar is the orchestrator (master): the root of the tree.
    const rootTab = tabs[0];
    const rootAgents = list.filter((a) => a.tab === rootTab?.id);
    const pinned = this.pins.map((p) => list.find((a) => a.address === p)).filter((a) => a && a.tab !== rootTab?.id);
    const rest = list.filter((a) => !this.pins.includes(a.address) && a.tab !== rootTab?.id);
    list = [...rootAgents, ...pinned, ...rest];
    setAgentOrder(list.map((a) => a.address));

    // A row reads the agent's own session title, since a tab can hold several agents;
    // before it has one, the tab's name. Never an automatic tab number unless two rows
    // would otherwise read the same.
    const label = (a) => sessionTitle(a) ?? a.tab_name ?? a.program?.name ?? "";
    const detail = new Map(list.map(a => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
    const seen = {};
    for (const a of list) { const k = detail.get(a.address) ?? ""; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[""] > 1) detail.set(a.address, label(a));
    }

    // The fold chevron of an agent's sub-agents; folded, the count too, colored by the most urgent one.
    const fold = (a, subs) => {
      const sts = subs.map((s) => kidStatus(s.t, this.listed));
      const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
      const open = !this.folded.has(a.address);
      return div()
        .id(`fold-${a.address}`)
        .h(18)
        .px(3)
        .gap(3)
        .flex()
        .items_center()
        .rounded(4)
        .text_size(11)
        .text_color(open ? t.dim : (t[top] ?? t.dim))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          open ? this.folded.add(a.address) : this.folded.delete(a.address);
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
        .when(!open, (el) => el.child(String(subs.length)));
    };

    if (collapsed) {
      const rows = list.map((a, i) => h_flex()
        .id(`ag-${a.address}`)
        .h(26)
        .px(8)
        .flex_none()
        .items_center()
        .gap(4)
        .hover((s) => s.bg(t.hover))
        .on_click(() => run("pane.focus", { pane: a.pane }))
        .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(t.muted).child(String(i + 1)))
        .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a))));
      return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
        .child(v_flex().id("ag-list").flex_1().min_h(0).overflow_y_scrollbar().mode("always").children(rows))
        .child(h_flex().h(28).items_center().justify_center()
          .child(div().id("collapse").text_size(13).text_color(t.dim).hover((s) => s.text_color(t.foreground)).on_click(toggleSidebar).child("»")));
    }

    // An agent's row, after the tree lines `lead`, then its live sub-agents under it.
    const agentRows = (a, lead) => {
      const subs = this.tree(all, a.address);
      const pic = icon(a.program, 16, t.foreground);
      const more = detail.get(a.address);
      // An agent on another machine (`vps/t7`) says which.
      const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
      const when = this.since(a);
      const idle = a.status === "idle" && !a.focused;
      const isPinned = this.pins.includes(a.address);
      const pin = div()
        .id(`pin-${a.address}`)
        .flex_none()
        .p(2)
        .rounded(4)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(isPinned ? "Unpin" : "Pin to the top")
        .on_click((_e, cx) => {
          cx.stop_propagation();
          this.setPins(isPinned ? this.pins.filter((p) => p !== a.address) : [...this.pins, a.address]);
          // The row moves away from under the pointer, and no hover-out comes.
          this.hovered = null;
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
      // An automatic tab number says nothing.
      const name = more ?? (/^\d+$/.test(label(a)) ? a.program?.name || label(a) : label(a));
      const row = h_flex()
        .id(`ag-${a.address}`)
        .pr(8)
        .h(ROW)
        .flex_none()
        .items_center()
        .gap(8)
        .rounded(8)
        .when(a.focused, el => el.bg(t.selected))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => {
          if (on) this.hovered = a.address;
          else if (this.hovered === a.address) this.hovered = null;
          cx.notify();
        })
        .on_click(() => run("pane.focus", { pane: a.pane }))
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: GROUPS_KEY, kind: "popup", width: 240, props: { target: { id: a.tab, space: a.space } } });
        })
        .child(h_flex().gap(0).flex_none().children(this.rail(t, lead)))
        .when(Boolean(pic), el => el.child(div().id(`agent-fold-${a.address}`)
          .when(subs.length > 0, el => el.on_click((_e, cx) => {
            cx.stop_propagation();
            this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);
            cx.notify();
          })).child(pic)))
        .child(div().flex_1().min_w(0).truncate().text_color(idle ? t.muted : t.foreground).child(name))
        .when(Boolean(machine), el => el.child(div().text_size(10).text_color(t.dim).child(machine)))
        .when(subs.length > 0, el => el.child(fold(a, subs)))
        .when(this.hovered === a.address, el => el.child(pin))
        .when(this.hovered !== a.address && Boolean(when), el => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(duration(now - when))))
        .child(this.status(t, a));
      if (this.folded.has(a.address)) return [row];
      const under = lead.map((l) => (l === "├" || l === "│" ? "│" : ""));
      return [row, ...subs.map((s) => this.subRow(t, s, shown, under))];
    };

    // Groups in the tab bar's order: pinned first, then each tab group, then the agents in no group.
    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", members: pinned }] : [];
    for (const a of rest) {
      const tabGroup = groupOf(tg, a.tab);
      const id = `tg-${tabGroup?.id ?? "none"}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
      else groups.push({ id, label: tabGroup?.name ?? "No group", tabGroup, members: [a] });
    }
    const isOpen = (g) => (g.tabGroup ? !g.tabGroup.folded : !this.folded.has(g.id));
    const shownOf = (g) => {
      if (isOpen(g)) return g.members;
      return g.tabGroup ? g.members.filter((a) => !tucked(tabs.find((x) => x.id === a.tab), g.tabGroup)) : [];
    };

    // A group's row; it folds the group. Folded, it says the most urgent state.
    const header = (g, lead) => {
      const open = isOpen(g);
      const top = g.members.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);
      return h_flex()
        .id(g.id)
        .pr(6)
        .h(ROW)
        .flex_none()
        .gap(6)
        .items_center()
        .mt(4)
        .text_size(12.5)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          if (g.tabGroup) toggleGroup(g.tabGroup.id);
          else open ? this.folded.add(g.id) : this.folded.delete(g.id);
          cx.notify();
        })
        .child(h_flex().gap(0).flex_none().children(this.rail(t, lead)))
        .child(div().size(8).rounded(4).flex_none().bg(g.tabGroup ? (COLORS[g.tabGroup.color] ?? t.accent) : t.dim))
        .child(div().truncate().text_color(t.muted).child(g.label))
        .child(div().text_color(t.dim).child(String(g.members.length)))
        .child(div().flex_1())
        .when(!open, (el) => el
          .when(Boolean(top) && top !== "idle", (el) => el.child(this.status(t, { status: top })))
          .child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
    };

    // The root: the master tab. One agent there is the root row itself; several hang under it.
    const rootTop = rootAgents.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m?.status] ?? 0) ? a : m), rootAgents[0]);
    const lone = rootAgents.length === 1 ? rootAgents[0] : null;
    const root = rootTab && h_flex()
      .id("ag-root")
      .h(48)
      .pl(12)
      .pr(12)
      .flex_none()
      .gap(10)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .when(Boolean(lone?.focused) || (!lone && rootTab.active), (el) => el.bg(t.selected))
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => (lone ? run("pane.focus", { pane: lone.pane }) : run("tab.select", { id: rootTab.id })))
      .child(div().size(24).flex_none().rounded(7).bg(ROOT_COLOR).flex().items_center().justify_center()
        .child(svg("mods/agents-groups/crown.svg").size(16).text_color("#1d2026")))
      .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().text_color(t.foreground).child(clean(rootTab.name) || "master"))
      .when(Boolean(rootTop), (el) => el.child(this.status(t, rootTop)));

    const kids = [
      ...(lone ? [] : rootAgents.map((a) => ({ agent: a }))),
      ...groups.map((g) => ({ group: g })),
    ];
    const rows = kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      const branch = last ? "└" : "├", pass = last ? "" : "│";
      if (k.agent) return agentRows(k.agent, [branch]);
      const members = shownOf(k.group);
      return [header(k.group, [branch]), ...members.flatMap((a, j) => agentRows(a, [pass, j === members.length - 1 ? "└" : "├"]))];
    });

    return v_flex()
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .text_size(13.5)
      .when(Boolean(root), (el) => el.child(root))
      .when(list.length === 0, (el) =>
        el.child(div().px(8).py(6).text_size(12).text_color(t.dim).child("No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.")),
      )
      .child(v_flex().id("ag-list").flex_1().min_h(0).pl(12).pr(4).pt(6).pb(12).overflow_y_scrollbar().mode("always").children(rows));
  }
}
