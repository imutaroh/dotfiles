// サイドバーの枠。いまの時刻を秒まで出す（24 時間表記。例 11:30:45）。
//
// 1 秒ごとに描き直す。cx.timer.every は前の呼び出しの終わりから測るので、遅れが積もって秒が 1 つ飛ぶ。
// そこで cx.timer.after を、次の秒の境目に毎回掛け直す。
// 数字の幅で文字が左右に揺れないよう、書体は端末と同じ等幅のものにする。

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, settings, theme, window } from "herdr";

const SLACK_MS = 10; // 境目より少しあとに起きる（手前で起きると、同じ秒をもう一度描く）

const pad = (n) => String(n).padStart(2, "0");

// 時刻の文字。[時:分, :秒]（秒だけ薄い色で出すので分けて返す）
export function clock(d) {
  return [`${pad(d.getHours())}:${pad(d.getMinutes())}`, `:${pad(d.getSeconds())}`];
}

// 次の秒の境目までの ms
export const untilNextSecond = (now) => 1000 - (now % 1000) + SLACK_MS;

export default class Clock extends View {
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

  render() {
    const t = theme();
    const [minutes, seconds] = clock(new Date());
    return h_flex().id("clock").size_full().bg(t.chrome).px(16).items_center()
      .font_family(settings().font_family ?? "JetBrains Mono").text_size(20).font_medium()
      .child(div().flex_none().text_color(t.foreground).child(minutes))
      .child(div().flex_none().text_color(t.dim).child(seconds));
  }
}
