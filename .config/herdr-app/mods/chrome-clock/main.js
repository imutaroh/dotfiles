// サイドバーのいちばん上の行（ロゴ、名前、検索と畳むボタン）。名前の横に、いまの時刻を秒まで出す（24 時間表記。例 11:30:45）。
//
// Changed from the `workspace-chrome` mod shipped with Herdr (https://github.com/herdrdev/herdr-app, Apache-2.0):
// kept only the top row (the footer stays with the shipped mod) and added a clock beside the name.
// ロゴとボタンの絵は付属の mod のものをそのまま使う。
//
// 時刻は 1 秒ごとに描き直す。cx.timer.every は前の呼び出しの終わりから測るので、遅れが積もって秒が 1 つ飛ぶ。
// そこで cx.timer.after を、次の秒の境目に毎回掛け直す。
// 数字の幅で文字が左右に揺れないよう、時刻の書体は端末と同じ等幅のものにする。
// 幅が足りないとき（全画面でない窓は左に信号機ボタンの余白が入る）は、ボタンを押し出さずに時刻の右側が切れる。

import { View, div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, layout, run, setShared, settings, shared, theme, window } from "herdr";

const SLACK_MS = 10; // 境目より少しあとに起きる（手前で起きると、同じ秒をもう一度描く）

const pad = (n) => String(n).padStart(2, "0");

// 時刻の文字。[時:分, :秒]（秒だけ薄い色で出すので分けて返す）
export function clock(d) {
  return [`${pad(d.getHours())}:${pad(d.getMinutes())}`, `:${pad(d.getSeconds())}`];
}

// 次の秒の境目までの ms
export const untilNextSecond = (now) => 1000 - (now % 1000) + SLACK_MS;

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
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 216) : window()?.platform === "macos" ? 76 : 44 });
}

export default class ChromeClock extends View {
  init(_props, cx) {
    if (checking()) return;
    this.tick(cx);
  }

  tick(cx) {
    cx.timer.after(untilNextSecond(Date.now()), (cx) => {
      // 窓が見えていない間は描き直さない。タイマーは止めないので、見えるようになれば次の秒から出る
      if (window()?.visible !== false) cx.notify();
      this.tick(cx);
    });
  }

  button(id, label, action) {
    const t = theme();
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label);
  }

  // 時刻。押してもボタンにしない（この行は窓をつかんで動かす場所なので、押下を止めない）
  time(t) {
    const [minutes, seconds] = clock(new Date());
    return h_flex().flex_none().pl(2).font_family(settings().font_family ?? "JetBrains Mono").text_size(12.5).font_medium()
      .child(div().flex_none().text_color(t.muted).child(minutes))
      .child(div().flex_none().text_color(t.dim).child(seconds));
  }

  render() {
    const t = theme();
    const collapsed = narrow();
    return h_flex().size_full().bg(t.chrome).pl(collapsed ? 6 : 14).pr(10).gap(4).items_center().text_size(13.5)
      .when(window()?.platform === "macos" && !window()?.fullscreen && !collapsed, el => el.pl(76))
      .when(!collapsed, el => el.child(h_flex().flex_1().min_w_0().overflow_hidden().gap(8).items_center()
        .child(image("frame/welcome/herdr.png").size(20).rounded(5))
        .child(div().flex_none().font_semibold().text_color(t.foreground).child("Herdr"))
        .child(this.time(t))))
      .when(!collapsed, el => el.child(this.button("search", svg("mods/workspace-chrome/search.svg").size(15), () => run("mod.open", { name: "picker-groups" }))))
      // On the macOS rail the traffic lights fill the row; the agents list's » unfolds it.
      .when(!(collapsed && window()?.platform === "macos"), el => el.child(this.button("sidebar-toggle", svg("mods/workspace-chrome/sidebar.svg").size(15), toggleSidebar)));
  }
}
