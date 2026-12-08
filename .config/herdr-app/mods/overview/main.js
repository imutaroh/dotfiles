// 全タブの Claude Code セッションの要約を、タブグループ別に一覧で出すポップアップ（keys.json: "cmd-shift-o": "mod.open:overview"）。
//
// 1 セッションが 1 枚のカード。上から、タイトル、いま（何をしているか）、次（あなたの番かどうか）、依頼。
// 「次」が「なし」でないカードは、あなたの番として色を付け、見出しに件数を出す。
// j / k（↓ / ↑）でカードを移り、Enter でそのタブへ行く。q か Esc で閉じる。
//
// 要約は Stop フック（.claude/hooks/session-summary.sh）が ~/.claude/state/session-summary/<セッション ID>.json に置いたもの。
// 経路は progress-panel と同じ: 端末の foreground.pid → ~/.claude/sessions/<pid>.json → 要約。
// グループと色は tab-groups が shared("tab-groups") に置いたもの（色の 6 色は tab-groups・agents-groups と同じ値にする）。

import { View, div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { agents, checking, closeOverlay, home, props, readTextFile, run, shared, spaces, terminals, theme } from "herdr";

const POLL_MS = 3000;
const GROUPS_KEY = "tab-groups";
const COLORS = { ansi2: "#9fc08f", ansi4: "#81a2be", ansi3: "#d9a679", ansi5: "#b294bb", ansi6: "#8abeb7", ansi1: "#cf8fa3" };
// 見た目はすりガラス風のレイアウトと redpen に合わせる
const CARD = "#ffffff0d";
const LINE = "#ffffff1f";
const PROSE = "Hiragino Sans"; // 画面用の書体は日本語を太い字で代用するので、読みやすい書体を指定する
const COLUMNS = 2;

// 先頭のスピナー記号などを落とす（付属 agents mod と同じ整形）
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

// 要約の 3 行（「依頼: …」「いま: …」「次: …」）を { 依頼, いま, 次 } にする
export function parts(lines) {
  const out = {};
  for (const line of lines ?? []) {
    const at = line.indexOf(": ");
    if (at > 0) out[line.slice(0, at)] = line.slice(at + 2).trim();
  }
  return out;
}

// 「次」が人の番を指しているか（「なし」は番ではない）
export const yours = (next) => Boolean(next) && !/^なし[。.]?$/.test(next);

export function ago(at, now) {
  if (!at) return "";
  const mins = Math.max(0, Math.floor((now - Date.parse(at)) / 60000));
  if (Number.isNaN(mins)) return "";
  if (mins < 1) return "いま";
  if (mins < 60) return `${mins} 分前`;
  const hours = Math.floor(mins / 60);
  return hours < 24 ? `${hours} 時間前` : `${Math.floor(hours / 24)} 日前`;
}

async function summaryOf(address) {
  const pid = terminals().find((x) => x.address === address)?.foreground?.pid;
  const session = pid ? await readTextFile(`${home()}/.claude/sessions/${pid}.json`).catch(() => null) : null;
  let id = null;
  try { id = session ? JSON.parse(session).sessionId : null; } catch {}
  if (!id) return null;
  const text = await readTextFile(`${home()}/.claude/state/session-summary/${id}.json`).catch(() => null);
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}

const SAMPLE = [
  { address: "t1", pane: "p1", tab: "a", status: "done", title: "要約の一覧を作る", summary: { title: "要約の一覧を作る", at: new Date().toISOString(), lines: ["依頼: 全タブの要約を一覧で見たい", "いま: 一覧の画面を作り終えた", "次: 画面を開いて見た目を確かめる"] } },
  { address: "t2", pane: "p2", tab: "b", status: "working", title: "調査", summary: { title: "調査", at: new Date().toISOString(), lines: ["依頼: 記事を調べる", "いま: 記事を読んでいる", "次: なし"] } },
];

export default class Overview extends View {
  init(_props, cx) {
    this.items = [];   // 画面に出すセッション（グループの順）
    this.groups = [];  // [{ id, name, color, members: [items の番号] }]
    this.cursor = 0;
    this.sign = "";
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    if (checking()) { this.take(SAMPLE.map((a) => ({ ...a })), { groups: [], tabs: {} }, []); return; }
    this.load(cx);
    cx.timer.every(POLL_MS, (cx) => this.load(cx));
    // 開いた直後はアプリがキーボードを取り返すので、少しあとにもう一度取る
    this.handle.focus();
    cx.timer.after(150, () => this.handle.focus());
    cx.timer.after(600, () => this.handle.focus());
  }

  load(cx) {
    if (this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const list = agents().filter((a) => a.program?.key === "claude" || a.app === "claude-code");
        const items = [];
        for (const a of list) {
          items.push({ address: a.address, pane: a.pane, tab: a.tab, status: a.status, title: a.title, summary: await summaryOf(a.address) });
        }
        const tg = shared(GROUPS_KEY) ?? { groups: [], tabs: {} };
        const tabs = spaces().flatMap((s) => s.tabs);
        const sign = JSON.stringify([items, tg.groups, tg.tabs, tabs.map((t) => [t.id, t.name])]) + Math.floor(Date.now() / 60000);
        if (sign !== this.sign) {
          this.sign = sign;
          this.take(items, tg, tabs);
          cx.notify();
        }
      } catch (e) {
        console.log("overview:", String(e));
      }
      this.busy = false;
    });
  }

  // セッションをタブバーの順（グループは最初のタブの位置、グループ無しは最後）に並べて、グループに分ける
  take(items, tg, tabs) {
    const at = this.items[this.cursor]?.address;
    const groupOf = (tabId) => tg.groups.find((g) => g.id === tg.tabs[tabId]) ?? null;
    const position = (x) => {
      const g = groupOf(x.tab);
      return g ? tabs.findIndex((t) => tg.tabs[t.id] === g.id) : tabs.length;
    };
    const tabAt = (x) => tabs.findIndex((t) => t.id === x.tab);
    const sorted = [...items].sort((x, y) => position(x) - position(y) || tabAt(x) - tabAt(y));
    const groups = [];
    sorted.forEach((x, i) => {
      const g = groupOf(x.tab);
      const id = g?.id ?? "none";
      const tab = tabs.find((t) => t.id === x.tab);
      x.tabName = tab && !/^tb\d+$/.test(tab.name ?? "") ? tab.name : "";
      if (groups.at(-1)?.id !== id) groups.push({ id, name: g?.name ?? "グループなし", color: g ? COLORS[g.color] : null, members: [] });
      groups.at(-1).members.push(i);
    });
    this.items = sorted;
    this.groups = groups;
    const kept = sorted.findIndex((x) => x.address === at);
    this.cursor = kept >= 0 ? kept : Math.min(this.cursor, Math.max(0, sorted.length - 1));
  }

  move(by) {
    if (!this.items.length) return;
    this.cursor = Math.max(0, Math.min(this.items.length - 1, this.cursor + by));
    // スクロールできるのはグループ単位（スクロール領域の直接の子がグループなので）
    const g = this.groups.findIndex((x) => x.members.includes(this.cursor));
    if (g >= 0) this.scroll.scroll_to_item(g);
  }

  close() {
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
  }

  go(i) {
    const x = this.items[i];
    this.close();
    if (x?.pane) run("pane.focus", { pane: x.pane });
  }

  key(e, cx) {
    switch (e.keystroke) {
      case "j": case "down": this.move(1); break;
      case "k": case "up": this.move(-1); break;
      case "l": case "right": this.move(1); break;
      case "h": case "left": this.move(-1); break;
      case "ctrl-d": this.move(COLUMNS * 2); break;
      case "ctrl-u": this.move(-COLUMNS * 2); break;
      case "g": this.cursor = 0; this.move(0); break;
      case "shift-g": this.cursor = this.items.length - 1; this.move(0); break;
      case "enter": case "o": this.go(this.cursor); break;
      case "q": case "escape": this.close(); break;
      default: return;
    }
    cx.stop_propagation();
    cx.notify();
  }

  // 状態の色の点（作業中・確認待ち・終わった・止まっている）
  dot(t, status) {
    const color = status === "working" ? t.working : status === "blocked" ? t.blocked : status === "done" ? (t.done ?? t.accent) : t.border;
    return div().size(8).flex_none().rounded(4).bg(color);
  }

  line(t, label, body, strong) {
    return h_flex().w_full().gap(8).items_start()
      .child(div().w(30).flex_none().text_size(10.5).line_height("20px").text_color(strong ? t.accent : t.dim).child(label))
      .child(div().flex_1().min_w_0().text_size(strong ? 13 : 12.5).line_height("20px").text_color(strong ? t.foreground : t.muted).child(body));
  }

  card(t, x, i, now) {
    const p = parts(x.summary?.lines);
    const turn = yours(p["次"]);
    const current = this.cursor === i;
    const title = x.summary?.title || clean(x.title) || x.tabName || x.address;
    return v_flex().id(`overview-card-${x.address}`).flex_1().min_w(360).flex_basis(420).px(14).py(12).gap(6).rounded(14).cursor_pointer()
      .bg(current ? t.accent + "1f" : CARD).border_1().border_color(current ? t.accent : LINE)
      .hover((s) => s.bg("#ffffff14"))
      .on_click(() => this.go(i))
      .child(h_flex().w_full().gap(8).items_center()
        .child(this.dot(t, x.status))
        .child(div().flex_1().min_w_0().truncate().text_size(14).font_weight(600).text_color(t.foreground).child(title))
        .when(turn, (el) => el.child(div().flex_none().px(8).h(20).flex().items_center().rounded(10).bg(t.accent).text_color("#15171d").text_size(10.5).font_weight(600).child("あなたの番")))
        .child(div().flex_none().text_size(10.5).text_color(t.dim).child(ago(x.summary?.at, now))))
      .when(Boolean(x.tabName) && x.tabName !== title, (el) => el.child(div().w_full().truncate().text_size(11).line_height("15px").text_color(t.dim).child(`タブ: ${x.tabName}`)))
      .when(Boolean(p["いま"]), (el) => el.child(this.line(t, "いま", p["いま"], !turn)))
      .when(turn, (el) => el.child(v_flex().w_full().px(10).py(7).rounded(8).bg(t.accent + "24").border_1().border_color(t.accent + "66")
        .child(this.line(t, "次", p["次"], true))))
      .when(Boolean(p["依頼"]), (el) => el.child(this.line(t, "依頼", p["依頼"], false)))
      .when(!x.summary, (el) => el.child(div().text_size(12).text_color(t.dim).child("要約はまだありません（返答が 1 回終わると出ます）")));
  }

  group(t, g, now) {
    const waiting = g.members.filter((i) => yours(parts(this.items[i].summary?.lines)["次"])).length;
    return v_flex().w_full().flex_none().pt(14).gap(8)
      .child(h_flex().w_full().gap(8).items_center()
        .child(div().px(9).h(22).flex().flex_none().items_center().rounded(6).text_size(11.5).font_weight(600)
          .bg(g.color ?? CARD).text_color(g.color ? "#15171d" : t.muted).child(g.name))
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${g.members.length} 件`))
        .when(waiting > 0, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.accent).child(`あなたの番 ${waiting} 件`)))
        .child(div().flex_1().h(1).bg(LINE)))
      .child(h_flex().w_full().flex_wrap().gap(10).items_start().children(g.members.map((i) => this.card(t, this.items[i], i, now))));
  }

  render() {
    const t = theme();
    const now = Date.now();
    const waiting = this.items.filter((x) => yours(parts(x.summary?.lines)["次"])).length;
    const working = this.items.filter((x) => x.status === "working").length;
    return v_flex().id("overview-root").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .size_full().min_h(0).bg("#1c1e24").text_color(t.foreground).font_family(PROSE).font_weight(400).text_size(13)
      .child(h_flex().flex_none().h(46).px(18).gap(12).items_center().border_b(1).border_color(LINE)
        .child(div().flex_none().text_size(15).font_weight(600).child("Overview"))
        .child(div().flex_none().text_size(12).text_color(t.dim).child(`セッション ${this.items.length} 件`))
        .child(div().flex_none().text_size(12).text_color(working ? t.working : t.dim).child(`作業中 ${working} 件`))
        .child(div().flex_none().text_size(12).font_weight(600).text_color(waiting ? t.accent : t.dim).child(`あなたの番 ${waiting} 件`))
        .child(div().flex_1())
        .child(div().flex_none().text_size(11).text_color(t.dim).child("j / k 移動 · Enter そのタブへ · q 閉じる")))
      .when(!this.items.length, (el) => el.child(div().p(18).text_size(13).text_color(t.muted).child("Claude Code のセッションがありません")))
      .child(v_flex().id("overview-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).px(18).pb(18)
        .children(this.groups.map((g) => this.group(t, g, now))));
  }
}
