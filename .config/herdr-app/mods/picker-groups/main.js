// Go to a tab. Tabs are listed in the tab bar's order, split by tab group. Type to filter,
// ↑/↓ and Enter to go, ctrl+d to close a tab, Esc to leave. The last row makes a new tab.
// Spaces are not shown: this setup keeps one space and works in tabs.
//
// Changed from the `picker` mod shipped with Herdr (https://github.com/herdrdev/herdr-app, Apache-2.0):
// tabs are split by tab group, with a header for each group and its tabs under it, and the
// space headers, the "earlier" fold for quiet spaces and the new space rows are gone.
//
// The groups belong to the tab-groups mod and live in its shared state; this only reads them.
//   Order        the tab bar's: a group sits where its first tab is, with its members together
//   No group     the tab stays where it is in that order, without a header and without the indent
//   Folded       still listed, so every tab can be reached from here
//   Filter       matches what the shipped list matches; a header shows while one of its tabs does

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, spaces, terminals, run, theme, settings, props, closeOverlay, openOverlay, shared, setShared } from "herdr";

const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

// The same rule as tab-groups' inOrder: members sit together, where the group's first tab is.
const tabGroups = () => shared("tab-groups") ?? { groups: [], tabs: {} };
const groupOf = (s, id) => s.groups.find((g) => g.id === s.tabs[id]);
function inOrder(tabs, s) {
  const out = [];
  for (const tab of tabs) {
    if (out.includes(tab)) continue;
    const g = groupOf(s, tab.id);
    if (g) out.push(...tabs.filter((x) => groupOf(s, x.id) === g));
    else out.push(tab);
  }
  return out;
}
// The sidebar's rule: a tab's name without the spinner or emoji in front of it.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
// Every row can be selected: Enter on a group's row folds or unfolds it.
const selectable = (rows) => rows;
// Folds a group the way the sidebar does: tab-groups' shared state, so its tabs are put away for real.
function toggleFold(g) {
  const s = tabGroups();
  setShared("tab-groups", { ...s, groups: s.groups.map((x) => (x.id === g.id ? { ...x, folded: !x.folded } : x)) });
}

export default class Picker extends View {
  init(_props, cx) {
    this.filter = "";
    this.input = InputState.new({ placeholder: "Go to a tab or agent…" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.at = this.filter ? Math.max(0, selectable(this.rows()).findIndex(r => r.kind === "ctx")) : 0;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => { this.go(selectable(this.rows())[this.at]); cx.notify(); });
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.at = null;
    this.scroll = 0;
    this.handle = cx.focus_handle();
  }

  close() {
    closeOverlay(props().overlay);
  }

  rows() {
    const f = this.filter.toLowerCase();
    const all = agents();
    const live = terminals().filter((x) => x.state === "live");
    const teamOf = (addrs) => {
      let n = 0;
      const walk = (a) => live.filter((x) => x.parent === a).forEach((k) => (n++, walk(k.address)));
      addrs.forEach(walk);
      return n;
    };
    const s = tabGroups();
    const out = [];
    // The number Cmd+N goes to, counted like the sidebar: settled tabs (in folded groups) are skipped. Only 1-9.
    this.numbers = new Map(spaces().flatMap((w) => w.tabs).filter((x) => !x.settled).slice(0, 9).map((x, i) => [x.id, i + 1]));
    for (const w of spaces()) {
      let last;
      for (const ctx of inOrder(w.tabs, s)) {
        const mine = all.filter((a) => a.tab === ctx.id);
        if (f && ![ctx.name, ...mine.map((a) => a.program?.name ?? "")].join(" ").toLowerCase().includes(f)) continue;
        const g = groupOf(s, ctx.id);
        if (g && g !== last) out.push({ kind: "group", g, n: w.tabs.filter((x) => s.tabs[x.id] === g.id).length });
        last = g;
        // A folded group lists only its header (and the tab you're on), unless you're searching.
        if (g?.folded && !f && !ctx.active) continue;
        out.push({ kind: "ctx", w, ctx, mine, team: teamOf(mine.map((a) => a.address)), g, root: ctx === w.tabs[0] });
      }
    }
    out.push({ kind: "new" });
    return out;
  }

  go(r) {
    if (!r) return;
    if (r.kind === "group") return toggleFold(r.g);
    this.close();
    if (r.kind === "ctx") run("tab.select", { id: r.ctx.id });
    else if (r.kind === "new") run("tab.new");
  }

  glyph(t, st) {
    if (st === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
    if (st === "blocked" || st === "done") return div().size(7).mx(2).flex_none().rounded(4).bg(t[st]);
    return div().w(12).flex_none();
  }

  render() {
    const t = theme();
    const rows = this.rows();
    const pickable = selectable(rows);
    // Opens on where you are.
    if (this.at === null) this.at = Math.max(0, pickable.findIndex((r) => r.kind === "ctx" && r.w.active && r.ctx.active));
    this.at = Math.min(this.at, pickable.length - 1);
    const sel = pickable[this.at];
    // One continuous strip: each row (and the group title before it) at a fixed
    // y. Scrolling moves the strip only as far as it takes to keep the selected
    // row in view, so the arrows can't run the selection off the list.
    const H = { group: 34, new: 40, ctx: 32 };
    const tops = [];
    let y = 0;
    rows.forEach((r) => { tops.push(y); y += H[r.kind] ?? 32; });
    const total = y;
    const height = Math.min(520, this.listHeight ?? 520);
    const fixed = total > height;
    const maxScroll = Math.max(0, total - height);
    this.scroll = Math.max(0, Math.min(this.scroll, maxScroll));
    const si = rows.indexOf(sel);
    if (si >= 0) {
      if (tops[si] < this.scroll) this.scroll = tops[si];
      if (tops[si] + (H[sel.kind] ?? 32) > this.scroll + height) this.scroll = tops[si] + (H[sel.kind] ?? 32) - height;
    }
    const place = (el, i) =>
      fixed
        ? el.absolute().left(0).right(0).top(tops[i] - this.scroll).bottom(height - (tops[i] + (H[rows[i].kind] ?? 32) - this.scroll))
        : el;
    const visible = (i) => !fixed || (tops[i] + (H[rows[i].kind] ?? 32) > this.scroll && tops[i] < this.scroll + height);

    const row = (r) => {
      if (r.kind === "group") {
        const n = r.n;
        const gOn = r === sel;
        return h_flex()
          .id(`pk-g-${r.g.id}`)
          .h(H.group - 4)
          .flex_none()
          .mx(4)
          .mt(4)
          .pl(10)
          .pr(10)
          .gap(8)
          .items_center()
          .rounded(7)
          .cursor_pointer()
          .when(gOn, (el) => el.bg(t.hover))
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { toggleFold(r.g); cx.notify(); })
          .text_size(12.5)
          .font_semibold()
          .text_color(t.foreground)
          .child(div().size(8).flex_none().rounded(4).bg(MARK[r.g.color] ?? t.accent))
          .child(div().truncate().child(r.g.name))
          .child(div().text_size(11).font_normal().text_color(t.dim).child(String(n)))
          .child(div().flex_1())
          .child(svg(`mods/workspace-chrome/chevron-${r.g.folded ? "right" : "down"}.svg`).size(11).flex_none().text_color(t.dim));
      }
      const on = r === sel;
      if (r.kind === "new") {
        return h_flex()
          .id("pk-new")
          .mx(4)
          .mt(4)
          .px(10)
          .h(32)
          .items_center()
          .rounded(7)
          .gap(8)
          .text_color(t.muted)
          .cursor_pointer()
          .when(on, (el) => el.bg(t.hover))
          .hover((s) => s.bg(t.hover))
          .on_click(() => this.go(r))
          .child(div().w(14).flex_none().child("+"))
          .child("New tab");
      }
      const here = r.w.active && r.ctx.active;
      const icon = r.root
        ? div().size(16).flex_none().rounded(4).bg("#e8c46b").flex().items_center().justify_center().child(svg("mods/agents-groups/crown.svg").size(11).text_color("#3a2a00"))
        : svg("mods/agents-groups/tab.svg").size(14).flex_none().text_color(here ? t.accent : t.dim);
      return h_flex()
        .id(`pk-${r.ctx.id}`)
        .mx(4)
        .px(10)
        .h(32)
        .rounded(7)
        .gap(10)
        .items_center()
        .cursor_pointer()
        .when(on, (el) => el.bg(t.hover))
        .hover((s) => s.bg(t.hover))
        .on_click(() => this.go(r))
        // The row's gap adds to this, so a group's tabs start 18px further in.
        .when(Boolean(r.g), (el) => el.child(div().w(8).flex_none()))
        .child(div().w(9).mr(-3).flex_none().text_right().text_size(11).font_semibold().text_color(here ? t.accent : t.dim).child(this.numbers.has(r.ctx.id) ? String(this.numbers.get(r.ctx.id)) : ""))
        .child(icon)
        .child(div().flex_1().truncate().text_color(here || on ? t.foreground : t.muted).when(here || r.root, (d) => d.font_semibold()).child(clean(r.ctx.name) || r.ctx.name))
        .when(r.ctx.status === "blocked", (el) => el.child(div().text_size(11).text_color(t.blocked).child("needs you")))
        .when(r.ctx.status === "done", (el) => el.child(div().text_size(11).text_color(t.done).child("finished")))
        .child(this.glyph(t, r.ctx.status));
    };

    return v_flex()
      .id("picker")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(12)
      .gap(8)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => {
        const k = e.key;
        if (k === "escape") return this.close();
        // Tab: move the selected tab to another group, in tab-groups' own picker (1-9, n new, x out).
        if (k === "tab" && sel?.kind === "ctx") {
          this.close();
          openOverlay({ mod: "tab-groups", kind: "popup", at: "top", offset: 40, width: 340, props: { tab: sel.ctx.id } });
          cx.stop_propagation();
          return;
        }
        if (k === "down") this.at = (this.at + 1) % pickable.length;
        else if (k === "up") this.at = (this.at + pickable.length - 1) % pickable.length;
        else if (k === "d" && e.modifiers.control) {
          if (sel?.kind === "ctx") {
            this.close();
            run("tab.close", { id: sel.ctx.id });
          }
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(
        h_flex().h(40).flex_none().px(12).gap(10).items_center().rounded(10).bg(t.background)
          .child(svg("mods/workspace-chrome/search.svg").size(15).text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(14).text_color(t.foreground))
          .child(div().id("picker-esc").px(6).py(2).rounded(5).text_size(11).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(() => this.close()).child("esc")),
      )
      .child(
        v_flex()
          .id("pk-list")
          .on_size_change((size, cx) => {
            this.listHeight = size.height / settings().zoom;
            cx.notify();
          })
          .h(Math.min(520, total))
          .min_h(0)
          .mb(6)
          .when(fixed, (el) =>
            el.overflow_hidden().on_scroll_wheel((e, cx) => {
              this.scroll = Math.max(0, Math.min(this.scroll - e.delta.y, maxScroll));
              // The selection follows the wheel, so the next frame doesn't scroll back to it.
              while (this.at < pickable.length - 1 && tops[rows.indexOf(pickable[this.at])] < this.scroll) this.at++;
              while (this.at > 0 && tops[rows.indexOf(pickable[this.at])] + (H[pickable[this.at].kind] ?? 32) > this.scroll + height) this.at--;
              cx.notify();
            }))
          .children(rows.map((r, i) => (visible(i) ? place(row(r), i) : null)).filter(Boolean)),
      )
      .child(h_flex().px(10).pb(2).gap(14).text_size(11).text_color(t.dim)
        .child("↵ go / fold").child("tab move to group").child("ctrl+d close tab"));
  }
}
