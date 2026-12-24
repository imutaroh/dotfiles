// サイドバーの枠。Claude の使用量を、5 時間の枠と週（7 日）の枠について出す:
// 使った割合の棒、リセットまでの残り時間、このペースで枠が持つかの見込み。
//
// 値は Claude Code が statusline に渡す rate_limits（アカウント全体の値）。
// .claude/statusline.sh が ~/.claude/state/usage.json に書き出したものを読む。statusline が動くたびに更新されるので、
// Claude Code を 1 つも動かしていない間は古いままになる（何分前の値かを右上に出す）。
//
// 見込みは「いまの割合 ÷ 枠の中で過ぎた時間の割合」。枠の始めは過ぎた時間が短くて大きく振れるので、
// 過ぎた時間に下限（週は 1 日、5 時間の枠は 30 分）を置く。

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, home, readTextFile, theme } from "herdr";

const POLL_MS = 20000;
const HOUR = 3600000;
const WINDOWS = [
  { key: "five_hour", label: "5h", ms: 5 * HOUR, floor: HOUR / 2 },
  { key: "seven_day", label: "7d", ms: 7 * 24 * HOUR, floor: 24 * HOUR },
];
// 見込みがこれ以上なら注意、100 以上なら警告
const TIGHT = 85;

export function remaining(ms) {
  if (ms <= 0) return "0m";
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h${mins % 60 ? ` ${mins % 60}m` : ""}`;
  return `${Math.floor(hours / 24)}d${hours % 24 ? ` ${hours % 24}h` : ""}`;
}

// 1 つの枠の読み。pct: 使った割合、resetsAt: リセットの時刻（ms）、w: WINDOWS の 1 つ。
// 返すのは { pct, left, projected, hitsIn }:
//   left      リセットまでの ms（リセットを過ぎていたら pct は 0 として扱う）
//   projected このペースのままリセットを迎えたときの割合
//   hitsIn    このペースで 100% に届くまでの ms（リセットより前に届くときだけ。届かなければ null）
export function reading(pct, resetsAt, w, now) {
  const left = resetsAt - now;
  if (!(left > 0)) return { pct: 0, left: 0, projected: 0, hitsIn: null };
  const elapsed = Math.max(w.floor, w.ms - left);
  const rate = pct / elapsed; // 1 ms あたりの割合
  const projected = Math.round(pct + rate * left);
  const hitsIn = rate > 0 && pct < 100 ? (100 - pct) / rate : null;
  return { pct: Math.round(pct), left, projected, hitsIn: hitsIn !== null && hitsIn < left ? hitsIn : null };
}

const SAMPLE = { five_hour: { used_percentage: 31, resets_at: Date.now() / 1000 + 2.2 * 3600, at: Date.now() / 1000 }, seven_day: { used_percentage: 44, resets_at: Date.now() / 1000 + 5 * 86400, at: Date.now() / 1000 } };

export default class UsagePanel extends View {
  init(_props, cx) {
    this.data = checking() ? SAMPLE : null;
    this.sign = "";
    if (checking()) return;
    cx.timer.every(POLL_MS, (cx) => this.load(cx));
    this.load(cx);
  }

  load(cx) {
    cx.spawn(async (cx) => {
      const text = await readTextFile(`${home()}/.claude/state/usage.json`).catch(() => null);
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch {}
      // 残り時間を進めるため、分が変わったときも描き直す
      const sign = JSON.stringify(data) + Math.floor(Date.now() / 60000);
      if (sign !== this.sign) { this.sign = sign; this.data = data; cx.notify(); }
    });
  }

  row(t, w, now) {
    const raw = this.data?.[w.key];
    if (!raw || raw.used_percentage == null) return null;
    const r = reading(Number(raw.used_percentage), Number(raw.resets_at) * 1000, w, now);
    const over = r.hitsIn !== null, tight = !over && r.projected >= TIGHT;
    const color = over ? t.blocked : tight ? t.working : t.accent;
    const note = r.left <= 0 ? "reset"
      : over ? `limit in ${remaining(r.hitsIn)}`
      : `on pace for ${r.projected}%`;
    return v_flex().w_full().gap(3)
      .child(h_flex().w_full().gap(8).items_center()
        .child(div().w(20).flex_none().text_size(11).text_color(t.dim).child(w.label))
        .child(h_flex().flex_1().h(5).rounded(3).overflow_hidden().bg(t.border)
          .child(div().h(5).flex_grow(Math.min(100, r.pct)).bg(color))
          .child(div().h(5).flex_grow(100 - Math.min(100, r.pct))))
        .child(div().w(34).flex_none().text_right().text_size(12).font_medium().text_color(over || tight ? color : t.foreground).child(`${r.pct}%`)))
      .child(h_flex().w_full().pl(28).justify_between().text_size(10.5)
        .child(div().text_color(over || tight ? color : t.dim).child(note))
        .when(r.left > 0, (el) => el.child(div().text_color(t.dim).child(`↻ ${remaining(r.left)}`))));
  }

  render() {
    const t = theme();
    const now = Date.now();
    const rows = WINDOWS.map((w) => this.row(t, w, now)).filter(Boolean);
    const at = Math.max(0, ...WINDOWS.map((w) => Number(this.data?.[w.key]?.at) || 0)) * 1000;
    const mins = at ? Math.floor((now - at) / 60000) : null;
    return v_flex().id("usage-panel").size_full().min_h(0).bg(t.chrome).px(16).pt(8).pb(8).gap(7)
      .child(h_flex().w_full().flex_none().justify_between().text_size(11.5).text_color(t.dim)
        .child("Claude usage")
        .when(mins !== null && mins >= 5, (el) => el.child(div().text_size(10.5).child(`${mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h`} ago`))))
      .children(rows)
      .when(!rows.length, (el) => el.child(div().text_size(11.5).text_color(t.dim).child("No data yet (shown after Claude Code replies once)")));
  }
}
