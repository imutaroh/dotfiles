// The sidebar as a tree: the first tab in the bar (the orchestrator, master) at the root with
// a crown (its own panes aren't listed; drag another tab onto it, or it onto another tab, and the two swap), then the tab groups, each group's tabs, each tab's panes
// (an agent's session, or the program in it: Neovim, zsh · folder), and sub-agents under agents.
// Only the space on screen is listed; the icons at the top (a laptop: this computer, a house: another
// machine) or Cmd+Alt+1 / 2 (space.select) change it, and the tree with it.
//
// Changed from the `agents` mod shipped with Herdr (https://github.com/herdrdev/herdr-app, Apache-2.0):
// the list is a tree of tab groups, tabs and panes (the sort menu, the Priority view and pins are
// gone), a right-click menu on the rows, and agent rows named after the agent's session.
// keys.json "agents-groups.next" / ".prev" move to the next or previous pane in the tree's order.
// Cmd+H from the leftmost pane puts the keyboard here ("focusable" in mod.json), like Neovim's file
// tree: j / k pick a row, Enter folds a group or a tab, or goes to a pane. Cmd+L goes back.
// Showing the sidebar with Cmd+E does too (status-keys' toggleSidebar).
// d on a tab or a pane asks on the row, and d again puts it in the trash (dd, as in Neovim). u lists the
// trash, and Enter brings the picked one back, its programs still running (see remove / undo). tab-groups, which always runs, ends what's been there 30 minutes.
//
// The groups belong to the tab-groups mod and live in its shared state; nothing is stored here.
//   Header click      folds the group, the same as its chip in the tab bar; tab-groups' sync does the settling
//   Folded group      keeps only agents whose tabs still show in the bar (shown or needing input)
//   Row right-click   opens tab-groups' tab menu, to move the tab to another group

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay, window, layout, nextCommand, checking, exec, home, hc, notify } from "herdr";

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
// A pane sits under its tab in a lower, smaller row.
const PANE_ROW = 28;
// Each tree level steps in this far.
const STEP = 16;
// The orchestrator's badge behind its crown.
const ROOT_COLOR = "#e8c46b";
// What d asks about: the muted red of the group colors.
const REMOVE_COLOR = "#cf8fa3";
// The globe of a browser pane.
const BROWSER_COLOR = "#6ea8fe";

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

// tab-groups' tab.move ordering, so a moved tab lands after its new group's last tab.
function applyOrder(space, ids) {
  const now = space.tabs.map((t) => t.id);
  ids.forEach((id, i) => {
    if (now[i] === id) return;
    run("tab.move", { id, index: i + 1 });
    now.splice(now.indexOf(id), 1);
    now.splice(i, 0, id);
  });
}

// Puts a tab in a tab group (null: in none), after the group's last tab, like tab-groups' join.
function moveTab(tabId, gid) {
  const tg = shared(GROUPS_KEY) ?? { groups: [], tabs: {} };
  if ((tg.tabs[tabId] ?? null) === gid) return;
  const tabs = { ...tg.tabs };
  if (gid) tabs[tabId] = gid;
  else delete tabs[tabId];
  const space = spaces().find((sp) => sp.tabs.some((x) => x.id === tabId));
  if (space && gid) {
    const ids = space.tabs.map((x) => x.id).filter((id) => id !== tabId);
    const last = ids.findLastIndex((id) => tg.tabs[id] === gid);
    if (last >= 0) {
      ids.splice(last + 1, 0, tabId);
      applyOrder(space, ids);
    }
  }
  setShared(GROUPS_KEY, { ...tg, tabs });
}

// Puts a tab just before (or after) another tab, in that tab's group. Dragging down lands after the
// target, dragging up before it, so the tab ends where the line under the pointer showed.
function placeTab(tabId, targetId) {
  const tg = shared(GROUPS_KEY) ?? { groups: [], tabs: {} };
  const space = spaces().find((sp) => sp.tabs.some((x) => x.id === tabId));
  if (!space || tabId === targetId) return;
  const now = space.tabs.map((x) => x.id);
  const after = now.indexOf(tabId) < now.indexOf(targetId);
  const ids = now.filter((id) => id !== tabId);
  ids.splice(ids.indexOf(targetId) + (after ? 1 : 0), 0, tabId);
  applyOrder(space, ids);
  const gid = tg.tabs[targetId] ?? null;
  const tabs = { ...tg.tabs };
  if (gid) tabs[tabId] = gid;
  else delete tabs[tabId];
  setShared(GROUPS_KEY, { ...tg, tabs });
}

// The first tab and another tab trade places and groups. The two moves come out the same whichever
// runs first: run() only queues them.
function swapFirst(tabId) {
  const space = spaces().find((sp) => sp.tabs.some((x) => x.id === tabId));
  const at = space ? space.tabs.findIndex((x) => x.id === tabId) : -1;
  if (at < 1) return;
  const first = space.tabs[0].id;
  run("tab.move", { id: tabId, index: 1 });
  if (at > 1) run("tab.move", { id: first, index: at + 1 });
  const tg = shared(GROUPS_KEY) ?? { groups: [], tabs: {} };
  const { [tabId]: mine, [first]: its, ...tabs } = tg.tabs;
  if (its) tabs[tabId] = its;
  if (mine) tabs[first] = mine;
  setShared(GROUPS_KEY, { ...tg, tabs });
}

// The tabs of the space on screen.
const shownTabsOfSpace = () => spaces().find((s) => s.active)?.tabs ?? [];

// Moves a terminal pane into another tab, beside targetPane: its pane is taken away (the program
// keeps running) and a new one is made for it there. run() only queues a command, so each step
// waits until the last one shows in panes() / focused(): keep does nothing for a terminal that still
// has a pane, and placed before the focus lands it goes beside the wrong pane. If anything doesn't
// land in time, the terminal gets a tab of its own rather than being left without a pane.
function movePane(p, targetPane, cx) {
  const term = p.terminal;
  const paneOf = () => panes().find((x) => x.terminal === term);
  cx.spawn(async (cx) => {
    // Up to 3 s for each step to show.
    const waitFor = async (ok) => {
      for (let i = 0; i < 30; i++) {
        if (ok()) return true;
        await cx.sleep(100);
      }
      return ok();
    };
    run("terminal.park", { terminal: term });
    if (!(await waitFor(() => !paneOf()))) return;
    run("pane.focus", { pane: targetPane });
    const there = await waitFor(() => focused()?.pane === targetPane);
    run("terminal.keep", { terminal: term, place: there ? "right" : "tab" });
    if (!(await waitFor(() => Boolean(paneOf())))) run("terminal.keep", { terminal: term, place: "tab" });
  });
}

// What d put away, oldest first, shared with tab-groups (emptyTrash there):
//   { kind: "tab", tab, name, at }                    settled, so its splits and pages stay as they are
//   { kind: "pane", terminal, tab, prev, next, sizes, paneName, name, at }  parked: running, with no pane
//   { kind: "browser", tab, name, at }                closed; herdr-browser keeps a tab's pages
const TRASH_KEY = "trash";
const trash = () => shared(TRASH_KEY) ?? [];

// A terminal's columns and rows, or null.
async function sizeOf(terminal) {
  try {
    const t = JSON.parse((await hc(["get", terminal, "--json"])).stdout);
    return { w: t.cols, h: t.rows };
  } catch {
    return null;
  }
}

const isBrowser = (p) => !p.terminal && /browser/i.test(`${p.mod ?? ""} ${p.title ?? ""}`);

// Enter in the tree: goes to a pane. pane.focus tells a mod pane nothing when it's already the focused
// one (you came here from it), and the browser's keys go to its own window, so ask the browser itself.
function enterPane(p) {
  run("pane.focus", { pane: p.pane });
  if (isBrowser(p) && focused()?.pane === p.pane) exec(`${home()}/.local/bin/herdr-browser`, ["focus"], { timeout: 5000 }).catch(() => null);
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
    // Tabs shown as one row (their panes put away), kept across restarts. Click a tab's chevron, Cmd+Shift+E for the tab you're on, Cmd+Alt+Shift+E for all.
    this.tabFold = new Set(JSON.parse(localStorage.getItem("tabFold") ?? "[]"));
    // Each agent's last state and when it changed (ms), kept across restarts.
    this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}");
    // The keyboard in the tree: the rows j / k go through, as last drawn, and the one picked.
    this.keys = cx.focus_handle();
    this.keyed = false;
    this.nav = [];
    this.cursor = null;
    this.cursorAt = 0;
    // The row d asks about, waiting for the second d.
    this.asking = null;
    // The place picked in the list u opens, newest first; null: closed.
    this.undoAt = null;
    this.undoScroll = ScrollHandle.new();
    this.scroll = ScrollHandle.new();
    cx.timer.every(30000, (cx) => cx.notify());
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "focus") {
          // Just shown (Cmd+E), the tree has no rows until it's drawn: wait for them, up to 2 s.
          for (let i = 0; i < 40 && !this.nav.length; i++) await cx.sleep(50);
          this.takeKeys(cx);
        }
        else if (c === "next") this.step(1);
        else if (c === "prev") this.step(-1);
        else if (c === "fold-tabs") this.foldAll();
        else if (c === "fold-tab") this.foldShown();
        else if (c === "undo") this.undo(cx);
        // "remove:<row>": dd on that row, without asking (for scripts and checks).
        else if (c.startsWith("remove:")) this.remove(this.nav.find((r) => r.id === c.slice(7)), cx);
        // "swap-first:<tab>": what dropping a tab on the first one does (for scripts and checks).
        else if (c.startsWith("swap-first:")) swapFirst(c.slice("swap-first:".length));
        // "move-pane:<terminal>:<pane>": what dropping a pane on another tab does (for scripts and checks).
        else if (c.startsWith("move-pane:")) { const [, term, target] = c.split(":"); movePane({ terminal: term }, target, cx); }
        cx.notify();
      }
    });
  }

  // pane.go landed here: start on the row of the pane you came from, or its tab's when it has none.
  takeKeys(cx) {
    // The rail has no tree to go through.
    if (narrow()) return run("pane.go", { direction: "right" });
    const f = focused();
    const at = [`pn-${f?.pane}`, `tb-${f?.tab}`].map((id) => this.nav.findIndex((r) => r.id === id)).find((i) => i >= 0);
    this.pick(at ?? 0);
    this.hold(cx);
  }

  // Takes the keyboard, and lets go of the mark once it's gone elsewhere.
  hold(cx) {
    this.keys.focus();
    if (this.keyed) return;
    this.keyed = true;
    // Nothing tells a mod it lost the keyboard, so look, to take the mark off.
    cx.spawn(async (cx) => {
      do await cx.sleep(100); while (this.keys.is_focused());
      this.keyed = false;
      this.asking = null;
      this.undoAt = null;
      cx.notify();
    });
  }

  pick(i) {
    this.cursorAt = Math.max(0, Math.min(this.nav.length - 1, i));
    this.cursor = this.nav[this.cursorAt]?.id ?? null;
    // The master row (first) is above the scrolled list.
    if (this.cursorAt > 0) this.scroll.scroll_to_item(this.cursorAt - 1);
  }

  key(e, cx) {
    const m = e.modifiers;
    if (m.control || m.alt || m.platform) return;
    if (this.asking) {
      // Holding d down repeats it: only a second press counts. Any other key calls it off.
      if (!e.is_held) {
        const r = this.asking;
        this.asking = null;
        if (e.key === "d") this.remove(r, cx);
      }
      cx.stop_propagation();
      cx.notify();
      return;
    }
    const items = [...trash()].reverse();
    // The list closes by itself when the last of it ran out.
    if (!items.length) this.undoAt = null;
    if (this.undoAt !== null) {
      this.undoAt = Math.max(0, Math.min(items.length - 1, this.undoAt + (e.key === "j" ? 1 : e.key === "k" ? -1 : 0)));
      this.undoScroll.scroll_to_item(this.undoAt);
      if (e.key === "enter") this.undo(cx, items[this.undoAt]);
      if (["enter", "escape", "u", "q"].includes(e.key)) this.undoAt = null;
      cx.stop_propagation();
      cx.notify();
      return;
    }
    const at = this.nav.findIndex((r) => r.id === this.cursor);
    // The picked row is gone (its tab closed): the key only picks the one now in its place.
    if (at < 0 && ["j", "k", "enter", "d"].includes(e.key)) this.pick(this.cursorAt);
    else if (e.key === "j") this.pick(at + 1);
    else if (e.key === "k") this.pick(at - 1);
    else if (e.key === "enter") this.nav[at].enter();
    // Groups, sub-agents and the master tab have nothing to remove.
    else if (e.key === "d") this.asking = this.nav[at].drop ? this.nav[at] : null;
    else if (e.key === "u") this.undoAt = trash().length ? 0 : null;
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  // Puts a row's tab or pane in the trash (dd). A pane alone in its tab takes the tab with it.
  remove(r, cx) {
    const d = r?.drop;
    if (!d) return;
    const held = this.keyed;
    // On to the row after it, or before it at the end.
    const gone = new Set([r.id, ...(d.tab ? [`tb-${d.tab}`, ...panes().filter((p) => p.tab === d.tab).map((p) => `pn-${p.pane}`)] : [])]);
    const from = this.nav.findIndex((x) => gone.has(x.id));
    this.cursor = (this.nav.slice(from).find((x) => !gone.has(x.id) && !x.id.startsWith("sub-")) ?? this.nav[from - 1])?.id ?? null;
    const put = (item) => setShared(TRASH_KEY, [...trash(), { ...item, name: d.name, at: Date.now() }]);
    cx.spawn(async (cx) => {
      const waitFor = this.waiter(cx);
      if (d.tab) {
        const shown = () => spaces().some((s) => s.tabs.some((x) => x.id === d.tab && x.active));
        if (shown()) {
          // Leave it first: a tab in the trash that's on screen counts as brought back.
          const i = this.treeTabs.indexOf(d.tab);
          run("tab.select", { id: this.treeTabs[i + 1] ?? this.treeTabs[i - 1] });
          await waitFor(() => !shown());
        }
        put({ kind: "tab", tab: d.tab });
        run("tab.settle", { id: d.tab });
      } else {
        const p = d.pane;
        const mates = panes().filter((x) => x.tab === p.tab);
        const i = mates.findIndex((x) => x.pane === p.pane);
        const gonePane = () => !panes().some((x) => x.pane === p.pane);
        if (p.terminal) {
          // The neighbors' sizes before, to tell a split right from a split down when it comes back.
          const near = [mates[i - 1], mates[i + 1]];
          const sizes = await Promise.all(near.map((x) => (x?.terminal ? sizeOf(x.terminal) : null)));
          run("terminal.park", { terminal: p.terminal });
          if (await waitFor(gonePane)) put({ kind: "pane", terminal: p.terminal, tab: p.tab, prev: near[0]?.pane ?? null, next: near[1]?.pane ?? null, sizes, paneName: p.name ?? null });
          else notify({ title: "Couldn't delete the pane", body: d.name, level: "warning" });
        } else {
          run("pane.close", { pane: p.pane });
          if (await waitFor(gonePane) && isBrowser(p)) put({ kind: "browser", tab: p.tab });
        }
      }
      // What went may have had the focus, and Herdr hands it to a pane.
      await cx.sleep(150);
      if (held) this.hold(cx);
      cx.notify();
    });
  }

  // Brings back something removed (the last one when not told which), and its tab with it if that went too.
  undo(cx, item = trash().at(-1)) {
    if (!item) return;
    const held = this.keyed;
    const same = (x) => x.at === item.at && x.name === item.name;
    const tabToo = trash().some((x) => x.kind === "tab" && x.tab === item.tab);
    setShared(TRASH_KEY, trash().filter((x) => !same(x) && !(x.kind === "tab" && x.tab === item.tab)));
    if (tabToo && item.kind !== "tab") run("tab.unsettle", { id: item.tab });
    if (item.kind === "tab") {
      run("tab.unsettle", { id: item.tab });
      this.cursor = `tb-${item.tab}`;
      return;
    }
    cx.spawn(async (cx) => {
      const waitFor = this.waiter(cx);
      const inTab = (id) => id && panes().find((x) => x.pane === id && x.tab === item.tab);
      if (item.kind === "browser") {
        // herdr-browser puts the pane back in the tab on screen, with the pages it had.
        run("tab.select", { id: item.tab });
        if (!(await waitFor(() => focused()?.tab === item.tab))) return;
        if (!panes().some((x) => x.tab === item.tab && isBrowser(x))) exec(`${home()}/.local/bin/herdr-browser`, ["toggle"], { timeout: 5000 }).catch(() => null);
        return;
      }
      const term = item.terminal;
      const paneOf = () => panes().find((x) => x.terminal === term);
      const near = [inTab(item.prev), inTab(item.next)];
      let beside = near[0] ?? near[1] ?? panes().find((x) => x.tab === item.tab);
      let place = "tab";
      if (beside) {
        run("pane.focus", { pane: beside.pane });
        if (await waitFor(() => focused()?.pane === beside.pane)) {
          place = "right";
          // Shown, the tab's terminals take their sizes: the neighbor that grew took the pane's room.
          await cx.sleep(400);
          for (const [i, x] of near.entries()) {
            const was = item.sizes[i];
            const now = x?.terminal && was ? await sizeOf(x.terminal) : null;
            if (!now || (now.w <= was.w + 1 && now.h <= was.h + 1)) continue;
            place = now.h > was.h + 1 && now.w <= was.w + 1 ? "down" : "right";
            if (x.pane !== beside.pane) {
              run("pane.focus", { pane: x.pane });
              if (await waitFor(() => focused()?.pane === x.pane)) beside = x;
            }
            break;
          }
        }
      }
      run("terminal.keep", { terminal: term, place });
      if (!(await waitFor(() => Boolean(paneOf())))) {
        run("terminal.keep", { terminal: term, place: "tab" });
        if (!(await waitFor(() => Boolean(paneOf())))) return notify({ title: "Couldn't restore the pane", body: item.name, level: "warning" });
      }
      const back = paneOf().pane;
      if (place !== "tab" && beside.pane === item.next) run("pane.swap", { pane: back, target: beside.pane });
      if (item.paneName) run("pane.rename", { pane: back, name: item.paneName });
      this.cursor = `pn-${back}`;
      await cx.sleep(150);
      if (held) this.hold(cx);
      cx.notify();
    });
  }

  // run() only queues a command: waits up to 3 s for what it did to show.
  waiter(cx) {
    return async (ok) => {
      for (let i = 0; i < 60 && !ok(); i++) await cx.sleep(50);
      return ok();
    };
  }

  // The question d asks, in place of the row and as tall: what goes, a word on it only when it matters, and the keys.
  ask(t, r) {
    const d = r.drop;
    const pane = r.id.startsWith("pn-");
    const lost = d.pane && !d.pane.terminal && !isBrowser(d.pane);
    const note = [lost ? "can't undo" : null, d.working ? "running" : null, d.count > 1 ? `${d.count} panes` : null].filter(Boolean).join(" · ");
    const h = pane ? PANE_ROW : ROW;
    // The tree's lines, the icon and the name stay where the row had them.
    const box = h_flex().id("ag-ask").h(h).flex_1().min_w(0).ml(pane ? 0 : 10).pl(pane ? 7 : 12).pr(6).gap(8).items_center().rounded(8)
      .bg(t.raised).border_1().border_color(`${REMOVE_COLOR}66`)
      .child(div().flex_none().w(pane ? 16 : 14).children([d.pic()].filter(Boolean)))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_medium().text_color(t.foreground).child(d.name))
      .when(Boolean(note), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(note)))
      .child(h_flex().id("ag-ask-yes").gap(5).flex_none().items_center().text_size(11.5).font_medium().text_color(REMOVE_COLOR)
        .cursor_pointer().hover((s) => s.opacity(0.8))
        .on_click((_e, cx) => { this.asking = null; this.remove(r, cx); cx.notify(); })
        .child("Delete").child(this.cap(t, "d")))
      .child(div().id("ag-ask-no").flex_none().cursor_pointer().hover((s) => s.opacity(0.8))
        .on_click((_e, cx) => { this.asking = null; cx.notify(); })
        .child(this.cap(t, "esc")));
    return h_flex().w_full().flex_none().items_center().gap(0).children(this.rail(t, d.lead, h)).child(box);
  }

  // The bottom of the tree: what u can bring back. One line, or the list once it's open.
  undoBar(t, removed, now) {
    const items = [...removed].reverse();
    if (this.undoAt === null) {
      return h_flex().id("ag-undo").flex_none().h(30).mx(8).mb(6).px(10).gap(8).items_center().rounded(8).text_size(11.5).text_color(t.dim)
        .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { this.undoAt = 0; this.hold(cx); cx.notify(); })
        .child(div().flex_1().min_w(0).truncate().child(items[0].name))
        .when(items.length > 1, (el) => el.child(div().flex_none().child(`+${items.length - 1}`)))
        .child(div().flex_none().font_medium().text_color(t.muted).child("Undo"))
        .child(this.cap(t, "u"));
    }
    const at = Math.min(this.undoAt, items.length - 1);
    const all = terminals();
    const pic = (x) => x.kind === "tab" ? svg("mods/agents-groups/tab.svg").size(14).text_color(t.dim)
      : x.kind === "browser" ? svg("mods/agents-groups/globe.svg").size(14).text_color(BROWSER_COLOR)
      : icon(all.find((k) => k.address === x.terminal)?.program, 14, t.foreground);
    return v_flex().id("ag-undo-list").flex_none().mx(8).mb(8).p(4).rounded(10).bg(t.raised).border_1().border_color(t.border)
      .child(h_flex().h(26).pl(8).pr(4).gap(5).flex_none().items_center().text_size(11).text_color(t.dim)
        .child(div().flex_1().font_medium().child("Undo"))
        .child(this.cap(t, "j")).child(this.cap(t, "k")).child(this.cap(t, "⏎")).child(this.cap(t, "esc")))
      .child(v_flex().id("ag-undo-items").max_h(PANE_ROW * 8).overflow_y_scrollbar().track_scroll(this.undoScroll).children(items.map((x, i) => h_flex().id(`undo-${x.at}-${i}`)
        .h(PANE_ROW).px(8).gap(8).flex_none().items_center().rounded(6).text_size(12.5).cursor_pointer()
        .text_color(i === at ? t.foreground : t.muted)
        .when(i === at, (el) => el.bg(t.selected))
        .when(i !== at, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => { this.undoAt = null; this.undo(cx, x); cx.notify(); })
        .child(div().w(14).flex_none().children([pic(x)].filter(Boolean)))
        .child(div().flex_1().min_w(0).truncate().child(x.name))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - x.at))))));
  }

  // A key, drawn as a small key cap.
  cap(t, key) {
    return div().h(17).min_w(17).px(4).flex_none().flex().items_center().justify_center().rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(key);
  }

  // Lists a row for j / k; Enter runs `enter`, d removes `drop` ({ tab } or { pane }, and what the
  // question shows of it). Called in the order the rows are drawn.
  row(t, id, enter, el, drop = null) {
    this.nav.push({ id, enter, drop });
    if (this.asking?.id === id) return this.ask(t, this.asking);
    return el.when(this.keyed && this.cursor === id, (el) => el.bg(t.selected).border_1().border_color(t.accent));
  }

  toggleTab(id) {
    this.tabFold.has(id) ? this.tabFold.delete(id) : this.tabFold.add(id);
    this.saveTabFold();
  }

  saveTabFold() {
    localStorage.setItem("tabFold", JSON.stringify([...this.tabFold]));
  }

  // Folds or unfolds the tab you're on (Cmd+Shift+E).
  foldShown() {
    const tab = spaces().find((s) => s.active)?.tabs.find((x) => x.active);
    if (tab) this.toggleTab(tab.id);
  }

  // Folds every tab of the space on screen to one row; if they all already are, unfolds them all.
  foldAll() {
    const ids = shownTabsOfSpace().map((x) => x.id);
    if (ids.every((id) => this.tabFold.has(id))) ids.forEach((id) => this.tabFold.delete(id));
    else ids.forEach((id) => this.tabFold.add(id));
    this.saveTabFold();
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
    return this.row(t, `sub-${k.address}`, () => this.peek(k.address), h_flex()
      .id(`sub-${k.address}`)
      .pr(6)
      .h(PANE_ROW)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12.5)
      .when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_click(() => this.peek(k.address))
      .children(this.rail(t, [...lead, ...s.lines], PANE_ROW))
      .when(Boolean(pic), el => el.child(div().ml(2).mr(6).child(pic)))
      .child(div().flex_1().truncate().text_color(on ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))
      .child(this.status(t, { status: st })));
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

  // Cmd+] / [ (keys.json "agents-groups.next" / ".prev"): the next or previous pane
  // in the tree's order, across tabs.
  step(by) {
    const order = this.navPanes ?? [];
    if (!order.length) return;
    const at = order.indexOf(focused()?.pane);
    const to = order[(at + by + order.length) % order.length];
    run("pane.focus", { pane: to });
  }

  // A button per space, to show it: beside each other, or stacked in the rail. Nothing with only one space.
  spaceBar(t, rail) {
    const all = spaces();
    if (all.length < 2) return null;
    const here = all.filter((s) => !s.machine).length;
    const button = (s) => h_flex()
      .id(`sp-${s.id}`)
      .h(30)
      .when(!rail, (el) => el.flex_1().min_w(0))
      .px(6)
      .gap(7)
      .items_center()
      .justify_center()
      .rounded(8)
      .cursor_pointer()
      .text_size(12.5)
      .text_color(s.active ? t.foreground : t.dim)
      .when(s.active, (el) => el.bg(t.selected).font_semibold())
      .when(!s.active, (el) => el.hover((h) => h.bg(t.hover).text_color(t.foreground)))
      .on_click(() => run("space.select", { id: s.id }))
      .child(svg(`mods/agents-groups/${s.machine ? "house" : "laptop"}.svg`).size(16).flex_none().text_color(s.active ? t.accent : t.dim))
      .when(!rail, (el) => el.child(div().min_w(0).truncate().child(!s.machine && here === 1 ? "このMac" : s.name)));
    return (rail ? v_flex() : h_flex()).id("ag-spaces").flex_none().gap(4).p(6).border_b(1).border_color(t.border).children(all.map(button));
  }

  render(cx) {
    const t = theme();
    const collapsed = narrow();
    const every = agents();
    this.listed = new Map(every.map((a) => [a.address, a.status]));
    const all = terminals();
    const shown = focused()?.agent;
    const focusedPane = focused()?.pane;
    const now = Date.now();
    this.track(every, now);
    this.nav = [];
    const tg = shared(GROUPS_KEY) ?? { groups: [], tabs: {} };
    const removed = trash();
    const spaceTabs = shownTabsOfSpace();
    const tabs = spaceTabs.filter((x) => !removed.some((r) => r.tab === x.id && r.kind === "tab"));
    const list = every.filter((a) => spaceTabs.some((x) => x.id === a.tab));
    const allPanes = panes();
    const panesOf = (tabId) => allPanes.filter((p) => p.tab === tabId);
    const agentOf = new Map(list.map((a) => [a.pane, a]));

    // A row reads the agent's own session title, since a tab can hold several agents;
    // before it has one, just the program ("Claude Code"), not a name borrowed from the tab.
    const label = (a) => sessionTitle(a) ?? a.program?.name ?? "";
    const detail = new Map(list.map(a => [a.address, /^\d+$/.test(label(a)) ? null : label(a)]));
    const seen = {};
    for (const a of list) { const k = detail.get(a.address) ?? ""; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[""] > 1) detail.set(a.address, label(a));
    }

    if (collapsed) {
      setAgentOrder([...list, ...every.filter((a) => !list.includes(a))].map((a) => a.address));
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
        .children([this.spaceBar(t, true)].filter(Boolean))
        .child(v_flex().id("ag-list").flex_1().min_h(0).overflow_y_scrollbar().mode("always").children(rows))
        .child(h_flex().h(28).items_center().justify_center()
          .child(div().id("collapse").text_size(13).text_color(t.dim).hover((s) => s.text_color(t.foreground)).on_click(toggleSidebar).child("»")));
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

    const order = []; // the listed panes, in the tree's order, for agent.next
    const lines = (lead, h = ROW) => h_flex().gap(0).flex_none().children(this.rail(t, lead, h));
    const base = (path) => (path ?? "").split("/").filter(Boolean).pop() ?? "";

    const tabName = (tab) => clean(tab?.name) || `Tab ${tabs.indexOf(tab) + 1}`;
    const dropTab = (tab, lead) => ({ lead, pic: () => svg("mods/agents-groups/tab.svg").size(14).text_color(t.dim), tab: tab.id, name: tabName(tab), count: panesOf(tab.id).length, working: list.some((a) => a.tab === tab.id && a.status === "working") });

    // A pane's row: an agent's session, or the program in it (Neovim, zsh · folder), or a mod's name.
    const paneRows = (p, lead) => {
      order.push(p.pane);
      const a = agentOf.get(p.pane);
      const subs = a ? this.tree(all, a.address) : [];
      const browser = isBrowser(p);
      const picture = () => (browser ? svg("mods/agents-groups/globe.svg").size(16).flex_none().text_color(BROWSER_COLOR) : icon(p.program, 16, t.foreground));
      const pic = picture();
      const on = p.pane === focusedPane;
      const name = a
        ? detail.get(a.address) ?? a.program?.name ?? label(a)
        : p.name || (!p.terminal ? p.title : p.program?.shell ? `${p.program.name} · ${base(p.cwd)}` : p.program?.name || p.title);
      // An agent on another machine (`vps/t7`) says which.
      const machine = a?.address.includes("/") ? a.address.split("/")[0] : null;
      const when = a ? this.since(a) : 0;
      const row = this.row(t, `pn-${p.pane}`, () => enterPane(p), h_flex()
        .id(`pn-${p.pane}`)
        .pr(8)
        .h(PANE_ROW)
        .text_size(12.5)
        .flex_none()
        .items_center()
        .gap(8)
        .rounded(8)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_click(() => run("pane.focus", { pane: p.pane }))
        // Only a terminal can be moved to another tab (a mod's pane, like the browser, can't).
        .when(Boolean(p.terminal), (el) => el.on_mouse_down("left", (_e, cx) => { this.dragPane = p; cx.notify(); }))
        .when(this.dragPane?.pane === p.pane, (el) => el.opacity(0.5))
        // A pane dropped on a pane of another tab goes to that tab too, beside it.
        .on_mouse_move((_e, cx) => { if (this.dragPane && this.over !== p.pane) { this.over = p.pane; cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { const dp = this.dragPane; if (dp && dp.tab !== p.tab) movePane(dp, p.pane, cx); })
        .when(Boolean(this.dragPane) && this.over === p.pane && this.dragPane.tab !== p.tab, (el) => el.bg(`${t.accent}33`).border_1().border_color(t.accent))
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: GROUPS_KEY, kind: "popup", width: 240, props: { target: { id: p.tab, space: a?.space } } });
        })
        .child(lines(lead, PANE_ROW))
        // Where you are: a short accent bar before the focused pane, nothing around it.
        .child(div().w(3).h(14).ml(-5).mr(-6).flex_none().rounded(2).when(on, (el) => el.bg(t.accent)))
        .child(div().id(`pic-${p.pane}`).w(16).flex_none()
          .when(subs.length > 0, (el) => el.on_click((_e, cx) => {
            cx.stop_propagation();
            this.folded.has(a.address) ? this.folded.delete(a.address) : this.folded.add(a.address);
            cx.notify();
          }))
          .when(Boolean(pic), (el) => el.child(pic)))
        .child(div().flex_1().min_w(0).truncate().text_color(on ? t.foreground : t.muted).when(on, (el) => el.font_medium()).child(name))
        .when(Boolean(machine), (el) => el.child(div().text_size(10).text_color(t.dim).child(machine)))
        .when(subs.length > 0, (el) => el.child(fold(a, subs)))
        .when(Boolean(when), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(duration(now - when))))
        .when(Boolean(a), (el) => el.child(this.status(t, a))),
        { ...(panesOf(p.tab).length > 1 ? { pane: p, name, working: a?.status === "working" } : dropTab(tabs.find((x) => x.id === p.tab))), lead, pic: picture });
      if (!a || this.folded.has(a.address)) return [row];
      const under = lead.map((l) => (l === "├" || l === "│" ? "│" : ""));
      return [row, ...subs.map((s) => this.subRow(t, s, shown, under))];
    };

    // The most urgent state among a tab's agents.
    const topOf = (tabIds) => list.filter((a) => tabIds.includes(a.tab)).reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);

    // A tab's row; its panes hang under it.
    // The number Cmd+N (tab.select:N) goes to, as tab-groups counts it: settled tabs (in folded groups) are skipped. Only 1-9 have a key.
    const numbers = new Map(tabs.filter((x) => !x.settled).slice(0, 9).map((x, i) => [x.id, i + 1]));
    // Left of the tab's icon, in a fixed width so the names stay lined up when a tab has no number.
    const keyHint = (tab) => div().w(9).mr(-3).flex_none().text_right().text_size(11).font_semibold().text_color(tab.active ? t.accent : t.dim).child(numbers.has(tab.id) ? String(numbers.get(tab.id)) : "");
    // extra (folded tabs only): solo (the tab's most urgent agent, its time and state on the tab's row) and browsers (a globe each).
    const tabRow = (tab, lead, extra = {}) => {
      const top = topOf([tab.id]);
      const solo = extra.solo;
      const soloOn = solo && solo.p.pane === focusedPane;
      const when = solo ? this.since(solo.a) : 0;
      return this.row(t, `tb-${tab.id}`, () => this.toggleTab(tab.id), h_flex()
        .id(`tb-${tab.id}`)
        .pr(8)
        .h(ROW)
        .flex_none()
        .items_center()
        .gap(8)
        .rounded(8)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        // A click anywhere on the row folds or unfolds the tab, and goes to it.
        .on_click((_e, cx) => {
          this.toggleTab(tab.id);
          if (!tab.active) run("tab.select", { id: tab.id });
          cx.notify();
        })
        // Drag a tab onto another tab to put it there (a line shows where), or onto a group's row.
        // Drag a pane onto a tab to move the pane into it (the tab lights up).
        .relative()
        .on_mouse_down("left", (_e, cx) => { this.drag = tab.id; cx.notify(); })
        .on_mouse_move((_e, cx) => { if ((this.drag || this.dragPane) && this.over !== tab.id) { this.over = tab.id; cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => {
          if (this.drag && this.drag === tabs[0].id) swapFirst(tab.id);
          else if (this.drag && this.drag !== tab.id) placeTab(this.drag, tab.id);
          const dp = this.dragPane;
          const into = panesOf(tab.id);
          if (dp && dp.tab !== tab.id && into.length) movePane(dp, into[into.length - 1].pane, cx);
        })
        .when(this.drag === tab.id, (el) => el.opacity(0.5))
        .when(Boolean(this.dragPane) && this.over === tab.id && this.dragPane.tab !== tab.id, (el) => el.bg(`${t.accent}33`).border_1().border_color(t.accent))
        // The first tab swaps with the tab it's dropped on, so that tab lights up instead of a line.
        .when(this.drag === tabs[0].id && this.over === tab.id, (el) => el.bg(`${t.accent}33`).border_1().border_color(t.accent))
        .when(Boolean(this.drag) && this.drag !== tab.id && this.drag !== tabs[0].id && this.over === tab.id, (el) => {
          const ids = tabs.map((x) => x.id);
          const after = ids.indexOf(this.drag) < ids.indexOf(tab.id);
          return el.child(div().absolute().left(STEP * 2).right(4).h(2).rounded(1).bg(t.accent).when(after, (d) => d.bottom(-1)).when(!after, (d) => d.top(-1)));
        })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          openOverlay({ mod: GROUPS_KEY, kind: "popup", width: 240, props: { target: { id: tab.id } } });
        })
        .child(lines(lead))
        .child(keyHint(tab))
        .child(svg("mods/agents-groups/tab.svg").size(14).flex_none().text_color(tab.active ? t.accent : t.dim))
        .child(div().flex_1().min_w(0).truncate().font_semibold().text_color(tab.active || soloOn ? t.foreground : t.muted).child(tabName(tab)))        .children((extra.browsers ?? []).map((b) => div().id(`gl-${b.pane}`).flex_none().p(2).rounded(4).hover((s) => s.bg(t.hover))
          .when(b.pane === focusedPane, (el) => el.bg(t.selected))
          .on_click((_e, cx) => { cx.stop_propagation(); run("pane.focus", { pane: b.pane }); })
          .child(svg("mods/agents-groups/globe.svg").size(13).text_color(BROWSER_COLOR))))
        .when(Boolean(when), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(duration(now - when))))
        .when(Boolean(solo), (el) => el.child(this.status(t, solo.a)))        .child(div().flex_none().p(2).text_color(t.dim)
          .child(svg(`mods/workspace-chrome/chevron-${this.tabFold.has(tab.id) ? "right" : "down"}.svg`).size(11))), dropTab(tab, lead));
    };

    // The first tab in the bar is the orchestrator (master): the root of the tree.
    const rootTab = tabs[0];
    // The other tabs by tab group, in the bar's order; tabs in no group last.
    const groups = [];
    for (const tab of tabs.slice(1)) {
      const tabGroup = groupOf(tg, tab.id);
      const id = `tg-${tabGroup?.id ?? "none"}`;
      const g = groups.find((x) => x.id === id);
      if (g) g.tabs.push(tab);
      else groups.push({ id, label: tabGroup?.name ?? "No group", tabGroup, tabs: [tab] });
    }
    groups.sort((x, y) => (x.tabGroup ? 0 : 1) - (y.tabGroup ? 0 : 1));
    const isOpen = (g) => (g.tabGroup ? !g.tabGroup.folded : !this.folded.has(g.id));
    const shownOf = (g) => (isOpen(g) ? g.tabs : g.tabGroup ? g.tabs.filter((x) => !tucked(x, g.tabGroup)) : []);

    // A group's row; it folds the group. Folded, it says the most urgent state.
    const header = (g, lead) => {
      const open = isOpen(g);
      const top = topOf(g.tabs.map((x) => x.id));
      const color = g.tabGroup ? (COLORS[g.tabGroup.color] ?? "#888888") : "#888888";
      const toggle = () => {
        if (g.tabGroup) toggleGroup(g.tabGroup.id);
        else open ? this.folded.add(g.id) : this.folded.delete(g.id);
      };
      return this.row(t, g.id, toggle, h_flex()
        .id(g.id)
        .pr(8)
        .h(36)
        .flex_none()
        .gap(8)
        .items_center()
        .mt(6)
        .rounded(8)
        .bg(`${color}26`)
        .text_size(13.5)
        .cursor_pointer()
        .hover((s) => s.bg(`${color}40`))
        // While a tab is being dragged, the row under the pointer says it will take it.
        .when(Boolean(this.drag) && (tg.tabs[this.drag] ?? null) !== (g.tabGroup?.id ?? null), (el) => el.hover((s) => s.bg(`${color}66`).border_1().border_color(color)))
        .on_mouse_up("left", () => { if (this.drag) moveTab(this.drag, g.tabGroup?.id ?? null); })
        .on_mouse_down("left", () => { this.drag = null; this.dragPane = null; })
        .on_mouse_move((_e, cx) => { if (this.drag && this.over !== g.id) { this.over = g.id; cx.notify(); } })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          if (g.tabGroup) openOverlay({ mod: GROUPS_KEY, kind: "popup", width: 250, props: { group: g.tabGroup.id } });
        })
        .on_click((_e, cx) => {
          toggle();
          cx.notify();
        })
        .child(lines(lead, 36))
        .child(div().size(10).rounded(5).flex_none().bg(color))
        .child(div().truncate().font_bold().text_color(t.foreground).child(g.label))
        .child(div().px(6).rounded(9).bg(`${color}40`).text_size(11).font_semibold().text_color(t.foreground).child(String(g.tabs.length)))
        .child(div().flex_1())
        .when(!open, (el) => el
          .when(Boolean(top) && top !== "idle", (el) => el.child(this.status(t, { status: top })))
          .child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim))));
    };

    const rootTop = rootTab ? topOf([rootTab.id]) : null;
    // From the tree: tab.select on the tab you're already on would leave the keyboard here, so go to a pane.
    const enterTab = (tab) => {
      const ps = panesOf(tab.id);
      const p = ps.find((x) => x.pane === focused()?.pane) ?? ps[0];
      if (p) enterPane(p);
    };
    const root = rootTab && this.row(t, `tb-${rootTab.id}`, () => enterTab(rootTab), h_flex()
      .id("ag-root")
      .h(48)
      .pl(6)
      .pr(12)
      .flex_none()
      .gap(10)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => run("tab.select", { id: rootTab.id }))
      // It's a tab like the others: drop another tab here, or this one on another tab, and they swap.
      .on_mouse_down("left", (_e, cx) => { this.drag = rootTab.id; cx.notify(); })
      .on_mouse_move((_e, cx) => { if (this.drag && this.over !== rootTab.id) { this.over = rootTab.id; cx.notify(); } })
      .on_mouse_up("left", () => { if (this.drag && this.drag !== rootTab.id) swapFirst(this.drag); })
      .when(this.drag === rootTab.id, (el) => el.opacity(0.5))
      .when(Boolean(this.drag) && this.drag !== rootTab.id && this.over === rootTab.id, (el) => el.bg(`${t.accent}33`).border_1().border_color(t.accent))
      .child(keyHint(rootTab))
      .child(div().size(24).flex_none().rounded(7).bg(ROOT_COLOR).flex().items_center().justify_center()
        .child(svg("mods/agents-groups/crown.svg").size(16).text_color("#1d2026")))
      .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().text_color(t.foreground).child(clean(rootTab.name) || "master"))
      .when(Boolean(rootTop) && rootTop !== "idle", (el) => el.child(this.status(t, { status: rootTop }))));

    // The master tab's own panes aren't listed: its row stands for the whole tab.
    const kids = groups.map((g) => ({ group: g }));
    const rows = kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      const branch = last ? "└" : "├", pass = last ? "" : "│";
      const shownTabs = shownOf(k.group);
      return [header(k.group, [branch]), ...shownTabs.flatMap((tab, j) => {
        const tl = j === shownTabs.length - 1;
        const ps = panesOf(tab.id);
        // Folded: one row, with the most urgent agent's time and state and a globe per browser pane.
        if (this.tabFold.has(tab.id)) {
          const mine = ps.map((p) => ({ p, a: agentOf.get(p.pane) })).filter((x) => x.a);
          mine.filter((x) => x.p.pane !== focusedPane).forEach((x) => order.push(x.p.pane));
          const solo = mine.reduce((m, x) => (!m || (RANK[x.a.status] ?? 0) > (RANK[m.a.status] ?? 0) ? x : m), null);
          // The pane you're on stays in sight under its folded tab.
          const here = ps.find((p) => p.pane === focusedPane);
          return [tabRow(tab, [pass, tl ? "└" : "├"], { solo }), ...(here ? paneRows(here, [pass, tl ? "" : "│", "└"]) : [])];
        }
        return [tabRow(tab, [pass, tl ? "└" : "├"]), ...ps.flatMap((p, m) => paneRows(p, [pass, tl ? "" : "│", m === ps.length - 1 ? "└" : "├"]))];
      })];
    });
    // Cmd+] / [ go through every pane: the master tab's first, then every tab of every
    // group in the tree's order, folded groups too, terminals, agents and mods alike.
    const treeTabs = [rootTab, ...groups.flatMap((g) => g.tabs)].filter(Boolean);
    this.navPanes = treeTabs.flatMap((tab) => panesOf(tab.id).map((p) => p.pane));
    // The tabs on show, in the tree's order, for where to go when the one on screen is removed.
    this.treeTabs = [rootTab, ...groups.flatMap(shownOf)].filter(Boolean).map((x) => x.id);
    const byPane = new Map(list.map((a) => [a.pane, a.address]));
    const agentOrder = order.map((p) => byPane.get(p)).filter(Boolean);
    setAgentOrder([...agentOrder, ...every.map((a) => a.address).filter((x) => !agentOrder.includes(x))]);

    return v_flex()
      .id("agents-tree")
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      // A drag ends with the button, wherever it's let go.
      .on_mouse_up("left", (_e, cx) => { if (this.drag || this.dragPane) { this.drag = null; this.dragPane = null; this.over = null; cx.notify(); } })
      .on_mouse_down_out((_e, cx) => { if (this.drag || this.dragPane) { this.drag = null; this.dragPane = null; this.over = null; cx.notify(); } })
      .text_size(13.5)
      // The keys land on an element of its own: on the tree itself, a click on any row would take the keyboard from the terminal.
      .child(div().id("agents-keys").absolute().size(0).track_focus(this.keys).on_key_down((e, cx) => this.key(e, cx)))
      .children([this.spaceBar(t, false)].filter(Boolean))
      .when(Boolean(root), (el) => el.child(root))
      .child(v_flex().id("ag-list").flex_1().min_h(0).pl(8).pr(4).pt(6).pb(12).overflow_y_scrollbar().track_scroll(this.scroll).mode("always").children(rows))
      .when(removed.length > 0, (el) => el.child(this.undoBar(t, removed, now)));
  }
}
