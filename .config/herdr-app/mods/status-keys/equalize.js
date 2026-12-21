// ペインの等分（keys.json の "status-keys.equalize"）の計算。Herdr には触らず、数だけを扱う。
// Herdr は「どのペインがどの分割に入っているか」を mod に見せないので、各ペインの大きさ（桁と行）と並び順から分割の形を読み取る。
// 読み取った形の上で、同じ分割に並ぶペイン（と、ペインのかたまり）を同じ大きさにそろえる境界の動かし方を返す。

// 隣り合うペインのあいだに挟まる枠・見出し・すき間の大きさの見積もり（横は桁、縦は行）。
// layouts/mine.json で測ると横も縦も 5 前後、付属の main では 2〜4。文字の大きさでも変わるので、1 か所につき ±GAP_SLACK の幅を見る
export const GAP = { w: 4, h: 4 };
const GAP_SLACK = 2;
// 同じ分割に並ぶもの同士の、分割と直交する向きの大きさのずれをここまで許す（桁・行の丸めの分）。すき間を含むかたまりには、その分の幅を足す
const TOLERANCE = 2;

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const shape = (node) => (node.kids ? node.dir + "(" + node.kids.map(shape).join(",") + ")" : node.pane);

// a と b を dir（"row": 横並び、"col": 縦並び）の 1 つの分割としてつなぐ。直交する向きの大きさが合わなければ null。
// Herdr は同じ向きの分割を入れ子にしない（横に 3 枚なら 3 枚で 1 つの分割）ので、同じ向きの子はほどいて並べる
function join(dir, a, b, gap) {
  const along = dir === "row" ? "w" : "h", across = dir === "row" ? "h" : "w";
  const kids = [a, b].flatMap((n) => (n.dir === dir ? n.kids : [n]));
  const sizes = kids.map((k) => k[across]);
  const miss = Math.max(...sizes) - Math.min(...sizes);
  if (miss > TOLERANCE + Math.max(...kids.map((k) => k.slack?.[across] ?? 0))) return null;
  return {
    dir, kids,
    [along]: sum(kids.map((k) => k[along])) + (kids.length - 1) * gap[along],
    [across]: sum(sizes) / sizes.length,
    // すき間の見積もりの誤差で、この大きさがどこまでずれうるか
    slack: {
      [along]: sum(kids.map((k) => k.slack?.[along] ?? 0)) + (kids.length - 1) * GAP_SLACK,
      [across]: Math.max(...kids.map((k) => k.slack?.[across] ?? 0)),
    },
    miss: miss + sum(kids.map((k) => k.miss ?? 0)),
  };
}

// leaves: [{ pane, w, h }]。panes() の順（分割の木をたどった順。左から右、上から下）に並んだ 1 つのタブのペイン。
// 大きさが合う分割の木（{ dir, kids, w, h, slack, miss } とペインそのもの）を、ずれの小さい順に全部返す。
// 同じ大きさのペインが並ぶと、横並びとも縦並びとも読めて 1 つに決まらない。そのときは pick で表示域の大きさと照らして選ぶ
export function parse(leaves, gap = GAP) {
  const memo = new Map();
  const read = (from, to) => {
    if (to - from === 1) return [leaves[from]];
    const key = from + ":" + to;
    if (memo.has(key)) return memo.get(key);
    const found = new Map();
    for (let cut = from + 1; cut < to; cut++) {
      for (const a of read(from, cut)) for (const b of read(cut, to)) for (const dir of ["row", "col"]) {
        const node = join(dir, a, b, gap);
        if (node && !found.has(shape(node))) found.set(shape(node), node);
      }
    }
    const list = [...found.values()].sort((a, b) => a.miss - b.miss);
    memo.set(key, list);
    return list;
  };
  return leaves.length > 1 ? read(0, leaves.length) : [];
}

// 読み方の候補から、全体の大きさがタブの表示域 area（{ w, h }。ペイン 1 枚をズームしたときの桁と行）にいちばん近いものを選ぶ
export function pick(trees, area) {
  const off = (t) => Math.abs(t.w - area.w) / area.w + Math.abs(t.h - area.h) / area.h;
  return trees.reduce((best, t) => (off(t) < off(best) ? t : best));
}

// node の右端（dir が "row"）か下端（"col"）に接しているペインを 1 つ返す。pane.resize はペインを指して境界を動かすので、その指す先
const edge = (node, dir) => (node.kids ? edge(node.dir === dir ? node.kids[node.kids.length - 1] : node.kids[0], dir) : node);

// 分割ごとに、子を同じ大きさにする境界の動かし方（pane.resize の引数）を返す。cell は 1 桁・1 行のピクセル数の見積もり。
// 1 桁・1 行に満たないずれは動かさない（端数は割り切れないので、追い続けると行ったり来たりする）
export function plan(node, cell) {
  if (!node?.kids) return [];
  const along = node.dir === "row" ? "w" : "h";
  const sizes = node.kids.map((k) => k[along]), each = sum(sizes) / sizes.length;
  const moves = [];
  let before = 0;
  node.kids.slice(0, -1).forEach((kid, i) => {
    before += sizes[i];
    const cells = (i + 1) * each - before;
    if (Math.abs(cells) >= 1) moves.push({ pane: edge(kid, node.dir).pane, direction: node.dir === "row" ? "right" : "down", px: Math.round(cells * cell[along]) });
  });
  return moves.concat(node.kids.flatMap((kid) => plan(kid, cell)));
}
