// Comment on many parts of Claude Code's replies at once, and send the comments back together.
//
// Opens as a dialog over the window (keys.json: "cmd-u": "mod.open:redpen"), drawn like a chat app:
// Claude's replies are bubbles on the left, your prompts are bubbles on the right.
// One input at the bottom always writes to the selected block (its first line is shown above the input,
// like replying to a message in a chat app). Select another block and the input writes to that one;
// what you typed stays under its block as a "not sent yet" bubble. So the normal use is: move, type, move, type, send.
// The message sent to Claude quotes each block above its comment. Everything works from the keyboard.
//
// Target: the focused Claude > the Claude last chosen in this tab > the first Claude in the tab.
// A SessionStart hook stores the transcript path in the terminal label claude.transcript.
// There is deliberately no fallback to "the newest transcript" when the label is missing:
// that would silently open a different conversation.
//
// Comments are saved as they are typed, as a draft per conversation (in shared state), so closing the dialog,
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

// The message sent to Claude. picked is [{ text, comment }] in conversation order: each comment goes
// under a quote of the block it answers, so Claude can tell which part each one is about.
export function compose(picked, overall) {
  const items = picked.map((x) => `${quote(x.text)}\n${x.comment}`);
  if (!items.length) return overall ? `Overall comment on your replies:\n${overall}` : "";
  const parts = ["Comments on your replies. Each one follows a quote of the part it is about. Please address them all.", ...items];
  if (overall) parts.push(`Overall comment:\n${overall}`);
  return parts.join("\n\n");
}

// One line of a block, for showing which block the input is writing to.
export function excerpt(text, max = 90) {
  const line = text.replace(/`{3,}[^\n]*/g, " ").replace(/[#*`>|_]/g, "").replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max)}…` : line;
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
    this.comments = new Map(); // row key -> comment (as typed)
    this.overallText = "";
    this.overall = false;      // The input writes the overall comment instead of the selected block's
    this.cursor = 0;           // index into rows (always a block row once loaded)
    this.scroll = ScrollHandle.new();
    this.reveals = [];         // Rows still to be scrolled into view, one per frame (see reveal)
    this.handle = cx.focus_handle();
    this.input = TextareaState.new({ placeholder: "Comment on the selected part", rows: 2 });
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    // Whatever is typed is the comment of the selected block, saved at once
    this.input.on("change", (_e, cx) => { this.keep(); cx.notify(); });
    // ⌘↵: this comment is done, go on to the next block (the input keeps the keyboard). Shift+⌘↵: send everything.
    // Plain Enter is a line break.
    this.input.on("submit", (e, cx) => {
      if (!e.secondary) return;
      this.keep(true);
      if (e.shift) this.send(cx);
      else if (this.overall) { this.overall = false; this.sync(); this.handle.focus(); }
      else this.step(1);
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
    cx.timer.after(150, () => { if (!this.typing) this.handle.focus(); });
    cx.timer.after(600, () => { if (!this.typing) this.handle.focus(); });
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
      const draft = (shared(DRAFTS) ?? {})[path] ?? {};
      this.comments = new Map(draft.comments ?? []);
      this.overallText = draft.overall ?? "";
      this.overall = false;
      this.path = path;
    }
    if (follow || !here) {
      this.toLatest(latest);
    } else {
      // Stay on the same block: the scroll position is kept, rows are only added below
      const at = rows.findIndex((x) => x.key === here.key);
      if (at < 0) this.toLatest(latest);
      else this.cursor = at;
      if (latest !== this.latest) this.incoming = true;
    }
    this.latest = latest;
    return true;
  }

  toLatest(latest) {
    const at = this.rows.findIndex((x) => x.kind === "block" && x.reply === latest);
    this.cursor = Math.max(0, at);
    this.overall = false;
    this.incoming = false;
    this.sync();
    // Like a chat app: go to the end first, then bring the start of the latest reply into view.
    // A reply shorter than the window stays at the bottom; a longer one ends up with its start at the top.
    this.reveals = [this.rows.length, this.rows.length, this.cursor];
  }

  count() {
    return [...this.comments.values()].filter((text) => text.trim()).length;
  }

  dirty() {
    return this.count() > 0 || Boolean(this.overallText.trim());
  }

  // ─── The input and the comments ───

  // The key of the block the input writes to.
  key() {
    return this.rows[this.cursor]?.key;
  }

  // Puts what the input holds where it belongs: the selected block's comment, or the overall comment.
  // tidy: also trim it (when the comment is finished, not on every keystroke).
  keep(tidy) {
    if (this.syncing || !this.path) return;
    const typed = this.input.value();
    const text = tidy ? typed.trim() : typed;
    if (this.overall) this.overallText = text;
    else if (!this.key()) return;
    else if (text.trim()) this.comments.set(this.key(), text);
    else this.comments.delete(this.key());
    this.persist();
  }

  // Shows in the input the comment of the block now selected (or the overall comment).
  sync() {
    this.syncing = true; // set_value must not be taken as typing
    this.input.set_value(this.overall ? this.overallText : this.comments.get(this.key()) ?? "");
    this.syncing = false;
  }

  // Saves the unsent comments of this conversation, or forgets them when there are none. Keeps the newest DRAFTS_KEPT.
  persist() {
    if (!this.path) return;
    const all = { ...(shared(DRAFTS) ?? {}) };
    delete all[this.path];
    const comments = [...this.comments].filter(([, text]) => text.trim());
    if (comments.length || this.overallText.trim()) all[this.path] = { comments, overall: this.overallText };
    const ids = Object.keys(all);
    for (const old of ids.slice(0, Math.max(0, ids.length - DRAFTS_KEPT))) delete all[old];
    setShared(DRAFTS, all);
  }

  // Selects row i (a block) and points the input at it.
  select(i) {
    this.keep(true);
    this.cursor = i;
    this.overall = false;
    this.sync();
  }

  write(i) {
    this.select(i);
    this.input.focus();
  }

  writeOverall() {
    this.keep(true);
    this.overall = true;
    this.sync();
    this.input.focus();
    this.reveals = [this.rows.length];
  }

  remove() {
    this.comments.delete(this.key());
    this.persist();
    this.sync();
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
    let to = this.cursor;
    for (let i = this.cursor + direction, left = count; i >= 0 && i < this.rows.length && left > 0; i += direction) {
      if (this.rows[i].kind === "block") { to = i; left--; }
    }
    this.select(to);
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
      this.select(at);
      break;
    }
    this.reveal(direction);
  }

  edge(end) {
    const blocks = this.rows.map((x, i) => (x.kind === "block" ? i : -1)).filter((i) => i >= 0);
    if (blocks.length) this.select(end ? blocks[blocks.length - 1] : blocks[0]);
    this.reveal();
  }

  // ─── Sending ───

  send(cx) {
    this.keep(true);
    const picked = this.rows.filter((x) => this.comments.get(x.key)?.trim()).map((x) => ({ text: x.text, comment: this.comments.get(x.key).trim() }));
    const text = compose(picked, this.overallText.trim());
    if (!text || this.sending) return;
    this.sending = true;
    this.sendError = null;
    cx.spawn(async (cx) => {
      const r = await hc(["send", this.terminal, text]);
      this.sending = false;
      if (r.code === 0) {
        this.comments = new Map();
        this.overallText = "";
        this.persist(); // Sent: forget the draft
        this.path = null; // Nothing typed after this is kept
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
    this.keep(true);
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
    if (this.terminal) run("pane.focus", { terminal: this.terminal });
  }

  onKey(e, cx) {
    const k = e.keystroke;
    if (this.typing) {
      // Other keys are text for the input (⌘↵ and Shift+⌘↵ arrive as its submit)
      if (k === "escape") { this.keep(true); this.overall = false; this.sync(); this.handle.focus(); }
      else if (k === "tab") this.step(1);
      else if (k === "shift-tab") this.step(-1);
      else return;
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
      case "enter": case "i": case "c": case "tab":
        if (has) { this.write(this.cursor); this.reveal(); }
        return "enter";
      case "d": case "x": if (has) this.remove(); return "d";
      case "a": if (has) this.writeOverall(); return "a";
      case "r": if (!this.loading) this.load(cx); return "r";
      case "n": if (has) this.toLatest(this.latest); return "n";
      case "shift-s": case "cmd-shift-enter": case "shift-cmd-enter": this.send(cx); return "S";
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

  // One block of a reply, inside Claude's bubble.
  block(t, x, i) {
    const current = this.cursor === i && !this.overall, marked = Boolean(this.comments.get(x.key)?.trim());
    return div().id(`redpen-block-${i}`).w_full().px(10).py(4).rounded(8).cursor_pointer()
      .border_l(2).border_color(current ? t.accent : marked ? t.accent + "80" : "#00000000")
      .when(current, (el) => el.bg(t.accent + "24"))
      .hover((s) => s.bg("#ffffff0f"))
      .on_click((_e, cx) => { this.write(i); cx.notify(); })
      // Don't load remote images from a reply: just showing it must not reach the network.
      .child(TextView.markdown(`redpen-md-${x.key}`, x.text.replace(/!\[([^\]]*)\]\(\s*<?https?:[^)]*\)/gi, "[image: $1]")).selectable(false));
  }

  // Your side of the chat: a bubble on the right. label: shown above a comment not sent yet; without it the bubble is a prompt already sent.
  right(t, id, body, label, action) {
    const sent = !label;
    const bubble = v_flex().id(id).px(14).py(9).gap(2).rounded(16).border_1().text_color(t.foreground)
      .when(sent, (el) => el.bg(t.accent + "38").border_color(t.accent + "59"))
      .when(!sent, (el) => el.bg(t.accent + "1a").border_color(t.accent))
      .when(Boolean(action), (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action))
      .when(!sent, (el) => el.child(div().text_size(10.5).line_height("14px").font_semibold().text_color(t.accent).child(label)))
      // A blank line is a small gap, not a full empty line
      .children(body.trim().replace(/\n{3,}/g, "\n\n").split("\n").map((line) => (line.trim() ? div().w_full().child(line) : div().h(6))));
    // The spacer takes the room on the left; max_w makes long lines wrap instead of running off the left edge
    return h_flex().w_full().flex_none().items_start().child(div().flex_1().min_w(120)).child(bubble.flex_none().max_w(BUBBLE_W));
  }

  // Whether row i has a comment under it.
  noted(i) {
    return Boolean(this.comments.get(this.rows[i]?.key)?.trim());
  }

  // One row as one child of the scroll area (so scroll_to_item(i) reveals row i).
  // Consecutive blocks of a reply are drawn as one bubble: each block is a slice of it, with the
  // top rounded on the first slice and the bottom on the last. A comment ends the bubble; the next block starts a new one.
  row(t, x, i) {
    if (x.kind === "user") return v_flex().w_full().flex_none().pt(10).child(this.right(t, `redpen-prompt-${i}`, x.text, null, null));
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
      .when(this.noted(i), (el) => el.child(div().w_full().pt(8)
        .child(this.right(t, `redpen-comment-${i}`, this.comments.get(x.key) ?? "", "not sent yet", (_e, cx) => { this.write(i); cx.notify(); }))));
  }

  hint() {
    if (this.typing) return "⌘↵ next part · Tab / Shift+Tab next / previous part · Shift+⌘↵ send all · Esc back to the list";
    return "j/k move · [ ] reply · ^D/^U 5 parts · g/G first/last · Enter or i write · d delete · a overall · n latest · S or Shift+⌘↵ send all · q close (comments are kept)";
  }

  render() {
    const t = theme();
    const state = terminals().find((x) => x.address === this.terminal)?.status;
    const title = panes().find((x) => x.terminal === this.terminal)?.title ?? this.terminal ?? "";
    const count = this.count();
    const canSend = !this.sending && !this.error && this.dirty();
    const blocks = this.rows.filter((x) => x.kind === "block").length;
    const at = this.rows.slice(0, this.cursor + 1).filter((x) => x.kind === "block").length;
    const here = this.rows[this.cursor];
    return v_flex().id("redpen-root").track_focus(this.handle).on_key_down((e, cx) => this.onKey(e, cx))
      .size_full().min_h(0).bg("#1c1e24").text_color(t.foreground).font_family(PROSE).font_weight(400).text_size(14).line_height("23px")
      .child(h_flex().flex_none().h(44).px(16).gap(10).items_center().border_b(1).border_color(LINE)
        .child(div().size(10).flex_none().rounded(5).bg(state === "working" ? t.working : t.accent))
        .child(div().flex_none().font_semibold().text_size(14).child("Redpen"))
        .child(div().flex_1().truncate().text_size(12).text_color(t.dim).child(title))
        .child(div().flex_none().px(10).h(24).flex().items_center().rounded(12).text_size(12)
          .bg(count ? t.accent + "24" : CARD).text_color(count ? t.accent : t.dim)
          .child(`${count} comment${count === 1 ? "" : "s"}${this.overallText.trim() ? " + overall" : ""}`))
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
        .children(this.rows.map((x, i) => this.row(t, x, i)))
        // The overall comment is the last message of the chat (child number rows.length)
        .child(v_flex().w_full().flex_none().pt(10).when(Boolean(this.overallText.trim()), (el) => el
          .child(this.right(t, "redpen-overall", this.overallText, "overall · not sent yet", (_e, cx) => { this.writeOverall(); cx.notify(); }))))))
      // The input bar: which part it writes to, then the input
      .child(v_flex().flex_none().px(16).pt(10).pb(10).gap(6).border_t(1).border_color(LINE)
        .child(h_flex().w_full().gap(8).items_center()
          .child(div().w(3).h(18).flex_none().rounded(2).bg(t.accent))
          .child(div().flex_none().text_size(11.5).font_semibold().text_color(t.accent).child(this.overall ? "Overall comment" : "Comment on"))
          .when(!this.overall, (el) => el.child(div().flex_1().min_w_0().truncate().text_size(12).text_color(t.muted).child(here ? excerpt(here.text) : "")))
          .when(this.overall, (el) => el.child(div().flex_1().min_w_0().truncate().text_size(12).text_color(t.muted).child("not about one part; goes at the end of the message"))))
        .child(Textarea.new(this.input).w_full().px(12).py(8).rounded(14).border_1()
          .border_color(this.typing ? t.accent : LINE).bg("#00000033").text_size(14).text_color(t.foreground))
        .when(Boolean(this.sendError), (el) => el.child(div().text_size(12).text_color(t.blocked).child(this.sendError)))
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w_0().text_size(11).line_height("15px").text_color(t.dim).child(`${at} / ${blocks} · ${this.hint()}`))
          .child(this.button(t, "redpen-send", this.sending ? "Sending…" : `Send ${count + (this.overallText.trim() ? 1 : 0)} Shift+⌘↵`, true, canSend, (_e, cx) => { this.send(cx); cx.notify(); }))));
  }
}
