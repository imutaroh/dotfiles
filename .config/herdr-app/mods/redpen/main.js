// Comment on Claude Code's replies, block by block, and send the comments back together.
//
// Opens as a dialog over the window (keys.json: "cmd-u": "mod.open:redpen"), drawn like a chat app:
// Claude's replies are bubbles on the left, your prompts are bubbles on the right, and each comment
// you write appears on the right, under the block it answers. Everything works from the keyboard.
//
// Target: the focused Claude > the Claude last chosen in this tab > the first Claude in the tab.
// A SessionStart hook stores the transcript path in the terminal label claude.transcript.
// There is deliberately no fallback to "the newest transcript" when the label is missing:
// that would silently open a different conversation.
//
// Unsent comments are kept as a draft per conversation (in shared state), so closing the dialog,
// a new reply or a restart does not lose them. While open it rereads the transcript every few seconds.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Textarea, TextareaState, TextView, ScrollHandle } from "gpui-base";
import { appHome, checking, closeOverlay, exec, focused, hc, panes, props, run, shared, setShared, terminals, theme } from "herdr";

const MOD = "redpen";
const LAST = "redpen.last";
const DRAFTS = "redpen.drafts"; // shared: { <transcript path>: { comments: [[row key, text], ...], overall } }, newest last
const DRAFTS_KEPT = 30;
const POLL_MS = 4000;
const QUOTE_LINES = 5;
const QUOTE_LINE_CHARS = 200;
const PROMPT_CHARS = 600;
const JUMP = 5;                // Blocks that Ctrl+D / Ctrl+U move
// The look follows the glass layout: dark translucent cards, thin white borders, the theme accent for your side.
const CARD = "#ffffff0d";      // Claude's bubble
const LINE = "#ffffff1f";      // Thin borders
const INK = "#15171d";         // Text on a filled accent button
const PROSE = "Hiragino Sans"; // The UI font falls back to a heavy weight for Japanese, which is hard to read
const BUBBLE_W = 600;         // The widest a bubble of yours gets (the dialog is 920 wide)

// Splits Markdown into commentable blocks: blank-line separated paragraphs, headings and
// top-level list items. Code blocks and tables stay whole.
export function splitBlocks(markdown) {
  const out = [];
  let current = [], fence = null, inTable = false;
  const flush = () => {
    if (current.length) out.push(current.join("\n"));
    current = [];
    inTable = false;
  };
  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      current.push(line);
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && line.trim() === marker[1]) {
        fence = null;
        flush();
      }
      continue;
    }
    if (marker) {
      flush();
      fence = marker[1];
      current.push(line);
    } else if (!line.trim()) {
      flush();
    } else if (/^#{1,6}\s/.test(line)) {
      flush();
      out.push(line);
    } else if (/^([-*+]|\d+[.)])\s+/.test(line)) {
      flush();
      current.push(line);
    } else {
      const table = /^\s*\|/.test(line);
      if (table !== inTable && current.length) flush();
      inTable = table;
      current.push(line);
    }
  }
  flush();
  return out;
}

function quote(block) {
  const lines = block.split("\n").filter((line) => !/^\s*(`{3,}|~{3,})/.test(line));
  const shown = lines.slice(0, QUOTE_LINES).map((line) => (line.length > QUOTE_LINE_CHARS ? `${line.slice(0, QUOTE_LINE_CHARS)}…` : line));
  if (lines.length > QUOTE_LINES) shown.push("…");
  return shown.map((line) => `> ${line}`).join("\n");
}

// The message sent to Claude. Comments follow the order of the blocks.
// The message sent to Claude. picked is [{ text, comment }] in conversation order.
export function compose(picked, overall) {
  const items = picked.map((x) => `${quote(x.text)}\n${x.comment}`);
  if (!items.length && !overall) return "";
  const parts = ["Comments on your replies (each quote is from one of them). Please address them.", ...items];
  if (overall) parts.push(`Overall comment:\n${overall}`);
  return parts.join("\n\n");
}

// The conversation as rows: one per prompt, one per block of a reply. Comments attach to block rows by key.
export function rowsOf(items) {
  const rows = [];
  for (const item of items) {
    if (item.role === "user") {
      const text = item.text.length > PROMPT_CHARS ? `${item.text.slice(0, PROMPT_CHARS)}…` : item.text;
      rows.push({ kind: "user", key: `u:${item.id}`, text, timestamp: item.timestamp });
    } else {
      splitBlocks(item.text).forEach((text, i) => rows.push({ kind: "block", key: `${item.id}:${i}`, reply: item.id, first: i === 0, text, timestamp: item.timestamp }));
    }
  }
  return rows;
}

const clock = (timestamp) => {
  const d = timestamp ? new Date(timestamp) : null;
  return d && !Number.isNaN(d.getTime()) ? `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : "";
};

export default class Redpen extends View {
  init(_props, cx) {
    this.rows = [];
    this.comments = new Map(); // row key -> comment
    this.active = null;        // row key being commented
    this.cursor = 0;           // index into rows (always a block row once loaded)
    this.scroll = ScrollHandle.new();
    this.reveals = [];         // Rows still to be scrolled into view, one per frame (see reveal)
    this.handle = cx.focus_handle();
    this.comment = TextareaState.new({ placeholder: "Comment on this part", rows: 2 });
    this.overall = TextareaState.new({ placeholder: "Overall comment (optional)", rows: 2 });
    this.comment.on("focus", (_e, cx) => { this.commentFocused = true; cx.notify(); });
    this.comment.on("blur", (_e, cx) => { this.commentFocused = false; cx.notify(); });
    this.overall.on("focus", (_e, cx) => { this.overallFocused = true; cx.notify(); });
    this.overall.on("blur", (_e, cx) => { this.overallFocused = false; cx.notify(); });
    this.overall.on("change", (_e, cx) => { this.persist(); cx.notify(); });
    // ⌘↵ saves the comment and moves the selection to the next block (Enter there opens the next box).
    // ⇧⌘↵ sends everything. Plain Enter is a line break.
    this.comment.on("submit", (e, cx) => {
      if (!e.secondary) return;
      if (e.shift) this.send(cx);
      else this.saveAndNext();
      cx.notify();
    });
    this.overall.on("submit", (e, cx) => {
      if (!e.secondary) return;
      if (e.shift) this.send(cx);
      else this.handle.focus(); // The overall comment is saved as it is typed
      cx.notify();
    });
    if (checking()) return;
    this.pick();
    this.load(cx);
    // Follow the conversation while open (quietly: no loading state, errors keep what is shown).
    cx.timer.every(POLL_MS, (cx) => { if (!this.loading && !this.error) this.load(cx, true); });
    cx.timer.every(60, (cx) => {
      if (!this.reveals.length) return;
      this.scroll.scroll_to_item(this.reveals.shift());
      cx.notify();
    });
    // The app takes the keyboard back right after a dialog opens, so ask again a little later.
    this.handle.focus();
    cx.timer.after(150, () => this.takeKeyboard());
    cx.timer.after(600, () => this.takeKeyboard());
  }

  takeKeyboard() {
    if (this.active !== null) this.comment.focus();
    else if (!this.overallFocused) this.handle.focus();
  }

  // Chooses the Claude to talk to and remembers it for this tab.
  pick() {
    const f = focused();
    const here = panes().filter((x) => x.tab === f?.tab);
    const claudes = here.filter((x) => x.terminal && (x.app === "claude-code" || x.program?.key === "claude"));
    const saved = (shared(LAST) ?? {})[f?.tab];
    const chosen = claudes.find((x) => x.pane === f?.pane) ?? claudes.find((x) => x.terminal === saved) ?? claudes[0];
    this.terminal = chosen?.terminal ?? null;
    if (!chosen) return;
    const tabs = new Set(panes().map((x) => x.tab));
    const kept = Object.entries(shared(LAST) ?? {}).filter(([tab]) => tabs.has(tab));
    setShared(LAST, { ...Object.fromEntries(kept), [f.tab]: chosen.terminal });
  }

  // ─── Loading the conversation ───

  load(cx, quiet) {
    if (this.polling) return;
    this.polling = true;
    if (!quiet) this.loading = true;
    cx.spawn(async (cx) => {
      let changed = !quiet;
      try {
        const got = await this.fetch();
        if (got.error) {
          if (!quiet) this.error = got.error;
        } else {
          this.error = null;
          changed = this.apply(got) || changed;
        }
      } catch (err) {
        // Don't stay in loading after a failure: Reload would stop working too.
        if (!quiet) this.error = String(err);
      }
      this.polling = false;
      if (!quiet) this.loading = false;
      if (changed) cx.notify();
    });
  }

  async fetch() {
    if (!this.terminal) return { error: "No Claude Code in this tab." };
    const got = await hc(["get", this.terminal, "--json"]);
    if (got.code !== 0) return { error: `Terminal ${this.terminal} not found. Claude may have exited.` };
    const path = JSON.parse(got.stdout).labels?.["claude.transcript"];
    if (!path) {
      return { error: "This Claude has no transcript label. The label is set on Claude sessions started after the hook was installed. Run /clear or start Claude in a new tab." };
    }
    const r = await exec("python3", [`${appHome()}/mods/${MOD}/extract.py`, path]);
    if (r.code === 3) {
      return { error: `Transcript not found: ${path}\nClaude has not replied yet, or it inherited CLAUDE_CODE_CHILD_SESSION and is not saving transcripts. Start Claude in a new tab.` };
    }
    if (r.code !== 0) return { error: r.stderr || "Could not read the transcript." };
    const items = JSON.parse(r.stdout).items ?? [];
    return items.some((x) => x.role === "assistant") ? { items, path } : { error: "No reply yet." };
  }

  // Takes a fresh conversation. Returns whether anything shown changed.
  apply({ items, path }) {
    const last = items[items.length - 1];
    const sign = `${path}|${items.length}|${last.id}|${last.text.length}`;
    if (sign === this.sign) return false;
    this.sign = sign;
    const rows = rowsOf(items);
    const latest = [...rows].reverse().find((x) => x.kind === "block")?.reply;
    const first = this.path !== path;
    const here = this.rows[this.cursor];
    const follow = first || (here?.reply === this.latest && !this.dirty());
    this.rows = rows;
    if (first) {
      this.path = null; // No persist() while the draft is being put back
      const draft = (shared(DRAFTS) ?? {})[path] ?? {};
      this.comments = new Map(draft.comments ?? []);
      this.overall.set_value(draft.overall ?? "");
      this.path = path;
      this.active = null;
    }
    if (follow || !here) {
      this.toLatest(latest);
    } else {
      // Stay on the same block: the rows above it may have grown
      const at = rows.findIndex((x) => x.key === here.key);
      if (at < 0) this.toLatest(latest);
      else this.cursor = at; // The scroll position is kept: rows are only added below
      if (latest !== this.latest) this.incoming = true;
    }
    this.latest = latest;
    return true;
  }

  toLatest(latest) {
    const at = this.rows.findIndex((x) => x.kind === "block" && x.reply === latest);
    this.cursor = Math.max(0, at);
    this.incoming = false;
    // Like a chat app: go to the end first, then bring the start of the latest reply into view.
    // A reply shorter than the window stays at the bottom; a longer one ends up with its start at the top.
    this.reveals = [this.rows.length - 1, this.rows.length - 1, this.cursor];
  }

  dirty() {
    return this.comments.size > 0 || this.active !== null || Boolean(this.overall.value().trim());
  }

  // Saves the unsent comments of this conversation, or forgets them when there are none. Keeps the newest DRAFTS_KEPT.
  persist() {
    if (!this.path) return;
    const all = { ...(shared(DRAFTS) ?? {}) };
    delete all[this.path];
    const overall = this.overall.value();
    if (this.comments.size || overall.trim()) all[this.path] = { comments: [...this.comments], overall };
    const ids = Object.keys(all);
    for (const old of ids.slice(0, Math.max(0, ids.length - DRAFTS_KEPT))) delete all[old];
    setShared(DRAFTS, all);
  }

  // ─── Keyboard movement ───
  // The selection moves inside the window and the list scrolls only when the selection would leave it
  // (the "nearest" behaviour of scrollIntoView, which is what scroll_to_item does). The selected block
  // is not pinned to the top: text that is already on screen stays where it is.
  // Every row is one direct child of the scroll area, so a row's index is its child index.

  // direction: which way the selection just moved (0: it did not). Like scrolloff in Vim, the row beyond
  // the selection is brought into view first, so there is always some context ahead of the cursor.
  reveal(direction = 0) {
    const ahead = Math.max(0, Math.min(this.rows.length - 1, this.cursor + direction));
    this.reveals = ahead === this.cursor ? [this.cursor] : [ahead, this.cursor];
  }

  // Moves the selection to the next block row in a direction (prompts are skipped).
  // count: how many blocks to move (Ctrl+D / Ctrl+U move several at once, like half a page in Vim).
  step(direction, count = 1) {
    for (let i = this.cursor + direction, left = count; i >= 0 && i < this.rows.length && left > 0; i += direction) {
      if (this.rows[i].kind === "block") { this.cursor = i; left--; }
    }
    this.reveal(direction);
  }

  // Jumps to the first block of the previous or next reply.
  reply(direction) {
    const now = this.rows[this.cursor]?.reply;
    for (let i = this.cursor + direction; i >= 0 && i < this.rows.length; i += direction) {
      const x = this.rows[i];
      if (x.kind !== "block" || x.reply === now) continue;
      let at = i;
      while (at > 0 && this.rows[at - 1].kind === "block" && this.rows[at - 1].reply === x.reply) at--;
      this.cursor = at;
      break;
    }
    this.reveal(direction);
  }

  edge(end) {
    const blocks = this.rows.map((x, i) => (x.kind === "block" ? i : -1)).filter((i) => i >= 0);
    if (blocks.length) this.cursor = end ? blocks[blocks.length - 1] : blocks[0];
    this.reveal();
  }

  // ─── Comments ───

  edit(i) {
    this.commit();
    this.cursor = i;
    this.active = this.rows[i].key;
    this.comment.set_value(this.comments.get(this.active) ?? "");
    this.comment.focus();
  }

  // Saves the open comment box. An empty box removes the existing comment.
  commit() {
    if (this.active === null) return;
    const text = this.comment.value().trim();
    if (text) this.comments.set(this.active, text);
    else this.comments.delete(this.active);
    this.active = null;
    this.persist();
  }

  save() {
    this.commit();
    this.handle.focus();
  }

  saveAndNext() {
    const from = this.rows.findIndex((x) => x.key === this.active);
    const next = this.rows.findIndex((x, i) => i > from && x.kind === "block");
    this.commit();
    this.handle.focus();
    if (from >= 0 && next >= 0) this.cursor = next;
    this.reveal();
  }

  cancel() {
    this.active = null;
    this.handle.focus();
  }

  remove(key) {
    this.comments.delete(key);
    if (this.active === key) this.active = null;
    this.persist();
    this.handle.focus();
  }

  // ─── Sending ───

  send(cx) {
    this.commit();
    const picked = this.rows.filter((x) => this.comments.has(x.key)).map((x) => ({ text: x.text, comment: this.comments.get(x.key) }));
    const text = compose(picked, this.overall.value().trim());
    if (!text || this.sending) return;
    this.sending = true;
    this.sendError = null;
    cx.spawn(async (cx) => {
      const r = await hc(["send", this.terminal, text]);
      this.sending = false;
      if (r.code === 0) {
        this.comments = new Map();
        this.overall.set_value("");
        this.persist(); // Sent: forget the draft
        this.leave();
      } else {
        this.sendError = r.code === 9
          ? "Claude is waiting on a permission prompt or a question. Answer it first, then send. Your comments are kept."
          : (r.stderr || "Send failed. Your comments are kept.");
      }
      cx.notify();
    });
  }

  // Unsent comments stay as a draft, so closing needs no confirmation.
  leave() {
    this.commit();
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
    if (this.terminal) run("pane.focus", { terminal: this.terminal });
  }

  key(e, cx) {
    const k = e.keystroke;
    if (k === "cmd-shift-enter" || k === "shift-cmd-enter") {
      if (this.commentFocused || this.overallFocused) return; // The input's submit handler sends
      this.send(cx);
      cx.stop_propagation();
      return;
    }
    if (this.active !== null || this.overallFocused) {
      if (k !== "escape") return; // Other keys are text for the input
      if (this.active !== null) this.cancel();
      else this.handle.focus();
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (!this.keyAction(k, cx)) return;
    cx.stop_propagation();
    cx.notify();
  }

  // Returns the key it acted on, or null when unbound (the key goes on to the app).
  keyAction(k, cx) {
    const has = this.rows.length > 0 && !this.error;
    switch (k) {
      case "j": case "down": if (has) this.step(1); return "j";
      case "k": case "up": if (has) this.step(-1); return "k";
      case "g": if (has) this.edge(false); return "g";
      case "shift-g": if (has) this.edge(true); return "G";
      case "[": if (has) this.reply(-1); return "[";
      case "]": if (has) this.reply(1); return "]";
      case "ctrl-d": if (has) this.step(1, JUMP); return "ctrl-d";
      case "ctrl-u": if (has) this.step(-1, JUMP); return "ctrl-u";
      case "enter": case "i": case "c":
        if (has) { this.edit(this.cursor); this.reveal(); }
        return "enter";
      case "d": case "x": if (has) this.remove(this.rows[this.cursor].key); return "d";
      case "a": this.overall.focus(); return "a";
      case "r": if (!this.loading) this.load(cx); return "r";
      case "n": if (has) this.toLatest(this.latest); return "n";
      case "q": case "escape": this.leave(); return "q";
      default: return null;
    }
  }

  // ─── Rendering ───

  button(t, id, text, primary, enabled, action) {
    return h_flex().id(id).flex_none().h(28).px(12).items_center().rounded(14)
      .border_1().border_color(primary ? t.accent : LINE).bg(primary ? t.accent : CARD)
      .text_color(primary ? INK : t.foreground).text_size(12).font_medium()
      .when(!enabled, (el) => el.opacity(0.45))
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action))
      .child(text);
  }

  textarea(t, state, focused) {
    return Textarea.new(state).w_full().px(12).py(8).rounded(14).border_1()
      .border_color(focused ? t.accent : LINE).bg("#00000033").text_size(14).text_color(t.foreground);
  }

  // One block of a reply, inside Claude's bubble.
  block(t, x, i) {
    const current = this.cursor === i, marked = this.comments.has(x.key) || this.active === x.key;
    return div().id(`redpen-block-${i}`).w_full().px(10).py(4).rounded(8).cursor_pointer()
      .border_l(2).border_color(current ? t.accent : marked ? t.accent + "80" : "#00000000")
      .when(current, (el) => el.bg(t.accent + "24"))
      .hover((s) => s.bg("#ffffff0f"))
      .on_click((_e, cx) => { this.edit(i); cx.notify(); })
      // Don't load remote images from a reply: just showing it must not reach the network.
      .child(TextView.markdown(`redpen-md-${x.key}`, x.text.replace(/!\[([^\]]*)\]\(\s*<?https?:[^)]*\)/gi, "[image: $1]")).selectable(false));
  }

  // Your side of the chat: a bubble on the right. sent: a prompt already in the conversation; otherwise a comment not sent yet.
  right(t, id, body, sent, action) {
    const bubble = v_flex().id(id).px(14).py(9).gap(2).rounded(16).border_1().text_color(t.foreground)
      .when(sent, (el) => el.bg(t.accent + "38").border_color(t.accent + "59"))
      .when(!sent, (el) => el.bg(t.accent + "1a").border_color(t.accent))
      .when(Boolean(action), (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action))
      .when(!sent, (el) => el.child(div().text_size(10.5).font_semibold().text_color(t.accent).child("not sent yet")))
      // A blank line is a small gap, not a full empty line
      .children(body.replace(/\n{3,}/g, "\n\n").split("\n").map((line) => (line.trim() ? div().w_full().child(line) : div().h(6))));
    // The spacer takes the room on the left; max_w makes long lines wrap instead of running off the left edge
    return h_flex().w_full().flex_none().items_start().child(div().flex_1().min_w(120)).child(bubble.flex_none().max_w(BUBBLE_W));
  }

  // Whether row i has something of yours under it (a comment, or the box to write one).
  noted(i) {
    const key = this.rows[i]?.key;
    return this.comments.has(key) || this.active === key;
  }

  // One row as one child of the scroll area (so scroll_to_item(i) reveals row i).
  // Consecutive blocks of a reply are drawn as one bubble: each block is a slice of it, with the
  // top rounded on the first slice and the bottom on the last. A comment ends the bubble; the next block starts a new one.
  row(t, x, i) {
    if (x.kind === "user") return v_flex().w_full().flex_none().pt(10).child(this.right(t, `redpen-prompt-${i}`, x.text, true, null));
    const before = this.rows[i - 1], after = this.rows[i + 1];
    const starts = !before || before.reply !== x.reply || this.noted(i - 1);
    const ends = !after || after.reply !== x.reply || this.noted(i);
    const slice = div().w_full().px(6).bg(CARD).border_color(LINE).border_l(1).border_r(1)
      .when(starts, (el) => el.rounded_t(16).border_t(1).pt(6))
      .when(ends, (el) => el.rounded_b(16).border_b(1).pb(6))
      .child(this.block(t, x, i));
    return v_flex().w_full().flex_none()
      .when(x.first, (el) => el.child(div().pl(6).pt(12).pb(4).text_size(10.5).line_height("14px").text_color(t.dim).child(`Claude · ${clock(x.timestamp)}`)))
      .when(starts && !x.first, (el) => el.pt(8))
      .child(h_flex().w_full().pr(72).child(v_flex().flex_1().min_w_0().child(slice)))
      .when(this.active === x.key, (el) => el.child(h_flex().w_full().pt(8).pl(120).child(v_flex().flex_1().min_w_0().gap(6)
        .child(this.textarea(t, this.comment, this.commentFocused))
        .child(h_flex().gap(6).justify_end().items_center()
          .child(div().flex_1().text_size(11).text_color(t.dim).child("⌘↵ save · ⇧⌘↵ send all · Esc cancel"))
          .when(this.comments.has(x.key), (el) => el.child(this.button(t, "redpen-remove", "Delete", false, true, (_e, cx) => { this.remove(x.key); cx.notify(); })))
          .child(this.button(t, "redpen-add", "Save", true, true, (_e, cx) => { this.save(); cx.notify(); }))))))
      .when(this.active !== x.key && this.comments.has(x.key), (el) => el.child(div().w_full().pt(8)
        .child(this.right(t, `redpen-comment-${i}`, this.comments.get(x.key) ?? "", false, (_e, cx) => { this.edit(i); cx.notify(); }))));
  }

  hint() {
    if (this.active !== null) return "⌘↵ save · ⇧⌘↵ send all · Esc cancel";
    if (this.overallFocused) return "⇧⌘↵ send · ⌘↵ or Esc back to the chat";
    return "j/k move · [ ] reply · g/G first/last · ^D/^U 5 blocks · Enter comment · d delete · a overall · n latest · ⇧⌘↵ send · q close (drafts are kept)";
  }

  render() {
    const t = theme();
    const state = terminals().find((x) => x.address === this.terminal)?.status;
    const title = panes().find((x) => x.terminal === this.terminal)?.title ?? this.terminal ?? "";
    const count = this.comments.size + (this.active !== null && !this.comments.has(this.active) ? 1 : 0);
    const canSend = !this.sending && !this.error && (count > 0 || Boolean(this.overall.value().trim()));
    const blocks = this.rows.filter((x) => x.kind === "block").length;
    const at = this.rows.slice(0, this.cursor + 1).filter((x) => x.kind === "block").length;
    return v_flex().id("redpen-root").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().min_h(0).bg("#1c1e24").text_color(t.foreground).font_family(PROSE).font_weight(400).text_size(14).line_height("23px")
      .child(h_flex().flex_none().h(44).px(16).gap(10).items_center().border_b(1).border_color(LINE)
        .child(div().size(10).flex_none().rounded(5).bg(state === "working" ? t.working : t.accent))
        .child(div().flex_none().font_semibold().text_size(14).child("Redpen"))
        .child(div().flex_1().truncate().text_size(12).text_color(t.dim).child(title))
        .child(this.button(t, "redpen-reload", "Reload", false, !this.loading, (_e, cx) => { this.load(cx); cx.notify(); })))
      .when(state === "working", (el) => el.child(div().flex_none().px(16).py(6).bg(CARD).text_size(12).text_color(t.working)
        .child("Claude is working. The last reply may be partial.")))
      .when(Boolean(this.incoming), (el) => el.child(h_flex().flex_none().px(16).py(6).gap(8).items_center().bg(CARD)
        .child(div().flex_1().text_size(12).text_color(t.muted).child("A new reply arrived. Press n to go to it; the comments here stay."))
        .child(this.button(t, "redpen-latest", "Latest", false, true, (_e, cx) => { this.toLatest(this.latest); cx.notify(); }))))
      .when(Boolean(this.error), (el) => el.child(v_flex().flex_1().min_h(0).p(16).gap(4).text_size(13).text_color(t.muted)
        .children(this.error.split("\n").map((line) => div().child(line)))))
      .when(!this.error, (el) => el.child(v_flex().id("redpen-list").flex_1().flex_shrink(1).min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).px(14).pb(12)
        .on_scroll_wheel(() => { this.reveals = []; })
        .children(this.rows.map((x, i) => this.row(t, x, i)))))
      .child(v_flex().flex_none().px(16).py(10).gap(8).border_t(1).border_color(LINE)
        .child(this.textarea(t, this.overall, this.overallFocused))
        .when(Boolean(this.sendError), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.sendError)))
        .child(div().text_size(11).text_color(t.dim).child(this.hint()))
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().text_size(12).text_color(t.dim).child(`${at} / ${blocks} · ${count} comment${count === 1 ? "" : "s"}`))
          .child(this.button(t, "redpen-send", this.sending ? "Sending…" : "Send to Claude ⇧⌘↵", true, canSend, (_e, cx) => { this.send(cx); cx.notify(); }))));
  }
}
