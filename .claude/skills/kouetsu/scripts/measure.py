#!/usr/bin/env python3
"""kouetsu: Markdown の原稿を数えて、校閲の根拠になる数字を行番号付きで出す。

使い方: python3 measure.py <原稿.md> [--para-chars 200] [--sent-chars 80]
"""
import re
import sys
from collections import Counter

FENCE = re.compile(r"^(```|~~~)\s*([\w+-]*)")
HEAD = re.compile(r"^(#{1,6})\s+(.*)")
CALLOUT = re.compile(r"^>\s*\[!(\w+)\]")
LIST = re.compile(r"^\s*([-*+]|\d+\.)\s+")
MATOME = re.compile(r"まとめ|おわりに|終わりに|結論|さいごに|最後に")
REF = re.compile(r"参考|関連|リンク|出典|References", re.I)


def ending(s):
    s = s.rstrip("。")
    for label, pat in [
        ("です・ます", r"(です|ます|でした|ました|ません)$"),
        ("〜だ", r"(だ|だった)$"),
        ("〜である", r"である$"),
        ("〜ない", r"ない$"),
        ("〜た", r"た$"),
        ("動詞の終止形", r"[うくすつぬふむゆるぐずづぶぷ]$"),
    ]:
        if re.search(pat, s):
            return label
    return "体言止め・その他"


def main():
    args = sys.argv[1:]
    if not args:
        print(__doc__)
        sys.exit(2)
    path = args[0]
    para_max = int(args[args.index("--para-chars") + 1]) if "--para-chars" in args else 200
    sent_max = int(args[args.index("--sent-chars") + 1]) if "--sent-chars" in args else 80
    lines = open(path, encoding="utf-8").read().split("\n")

    start = 0
    if lines and lines[0].strip() == "---":
        for i in range(1, len(lines)):
            if lines[i].strip() == "---":
                start = i + 1
                break

    heads, paras, codes, callouts = [], [], [], Counter()
    bold = 0
    bold_list = 0
    in_code, lang, code_start, fence = False, "", 0, ""
    in_comment = False
    in_zenn = 0
    buf, buf_line = [], 0
    last_block = None  # 直前のブロックの種類

    def flush():
        nonlocal buf
        if buf:
            paras.append((buf_line, "".join(s.strip() for s in buf), len(heads)))
            buf = []

    for n in range(start, len(lines)):
        ln = lines[n]
        no = n + 1
        m = FENCE.match(ln)
        if m and (not in_code or (m.group(1) == fence and not m.group(2))):
            if not in_code:
                flush()
                in_code, lang, code_start, fence = True, (m.group(2) or "plain"), no, m.group(1)
            else:
                in_code = False
                codes.append({"lang": lang, "start": code_start, "end": no, "after_prev": last_block})
                last_block = ("code", lang, no)
            continue
        if in_code:
            continue
        if in_comment or ln.lstrip().startswith("<!--"):
            flush()
            in_comment = "-->" not in ln.split("<!--", 1)[-1] if not in_comment else "-->" not in ln
            continue
        if ln.startswith(":::"):
            flush()
            kind = ln[3:].strip().split(" ")[0]
            if kind:
                callouts["zenn-" + kind] += 1
                in_zenn += 1
            else:
                in_zenn = max(0, in_zenn - 1)
            continue
        if in_zenn:
            continue
        nb = len(re.findall(r"\*\*[^*]+\*\*", ln))
        if LIST.match(ln):
            bold_list += nb
        else:
            bold += nb
        if ln.lstrip().startswith(("![", "<img")):
            flush()
            continue
        h = HEAD.match(ln)
        if h:
            flush()
            heads.append((no, len(h.group(1)), h.group(2).strip()))
            last_block = ("head", "", no)
            continue
        if ln.startswith(">"):
            flush()
            c = CALLOUT.match(ln)
            if c:
                callouts[c.group(1).lower()] += 1
            continue
        if ln.lstrip().startswith("|") or LIST.match(ln):
            flush()
            last_block = ("other", "", no)
            continue
        if not ln.strip():
            flush()
            continue
        if not buf:
            buf_line = no
            last_block = ("para", "", no)
        buf.append(re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", ln))
    flush()

    out = []
    p = out.append
    LIMIT = 10

    def listed(items):
        for s in items[:LIMIT]:
            p(s)
        if len(items) > LIMIT:
            p(f"  ほか {len(items) - LIMIT} 件")
    p(f"# {path}")
    p("")
    p("## 見出しの順")
    first_h2 = next((h for h in heads if h[1] == 2), None)
    for no, lv, t in heads:
        p(f"  L{no} {'#' * lv} {t}")
    intro = [x for x in paras if first_h2 is None or x[0] < first_h2[0]]
    lead_h2 = first_h2 is not None and re.search(r"結論|要点|TL;DR|まとめ", first_h2[2], re.I)
    note = "  ← 0 個（決まり B1）" if not intro and not lead_h2 else ("（最初の H2 が結論の節なので B1 を満たす）" if not intro else "")
    p(f"  最初の H2 より前の段落: {len(intro)} 個" + note)
    tail = [h for h in heads if h[1] == 2 and not REF.search(h[2])][-1:]
    for no, lv, t in tail:
        if MATOME.search(t):
            p(f"  L{no} 最後の H2「{t}」が締めの節（決まり D3）")

    p("")
    p(f"## 段落（地の文だけ。{para_max} 字超・3 文以上を挙げる）")
    sents_all = []
    lens = []
    hits = []
    for no, text, _ in paras:
        ss = [s for s in re.split(r"(?<=[。！？])", text) if len(s.strip()) > 1]
        lens.append(len(text))
        for s in ss:
            sents_all.append((no, s.strip()))
        if len(text) > para_max or len(ss) >= 3:
            hits.append(f"  L{no} {len(text)} 字・{len(ss)} 文: {text[:40]}…")
    listed(hits)
    if lens:
        p(f"  段落 {len(lens)} 個、平均 {sum(lens) // len(lens)} 字、最長 {max(lens)} 字")

    p("")
    p(f"## 文（{sent_max} 字超を挙げる）")
    slen = [len(s) for _, s in sents_all]
    listed([f"  L{no} {len(s)} 字: {s[:40]}…" for no, s in sents_all if len(s) > sent_max])
    if slen:
        p(f"  文 {len(slen)} 個、平均 {sum(slen) // len(slen)} 字、最長 {max(slen)} 字")

    p("")
    p("## 文末（地の文だけ）")
    ends = Counter(ending(s) for _, s in sents_all)
    p("  " + "、".join(f"{k} {v}" for k, v in ends.most_common()))
    keitai = ends["です・ます"] * 2 > len(sents_all)
    p(f"  文体: {'敬体（です・ます）' if keitai else '常体'}（過半の文で判定）")
    odd = []
    for no, s in sents_all:
        e = ending(s)
        if (keitai and e in ("〜だ", "〜である", "動詞の終止形", "〜ない", "〜た")) or (not keitai and e in ("〜だ", "です・ます")):
            odd.append(f"  L{no} {e}: …{s[-25:]}（決まり F1）")
    listed(odd)

    p("")
    p("## コードブロック")
    p("  " + ("、".join(f"{k} {v}" for k, v in Counter(c['lang'] for c in codes).items()) or "なし"))
    runnable = {"sql", "python", "py", "r", "sh", "bash", "zsh", "js", "javascript", "ts", "go", "lua", "rb", "ruby", "rust"}
    no_result = []
    for i, c in enumerate(codes):
        if c["lang"].lower() in runnable:
            nxt = codes[i + 1] if i + 1 < len(codes) else None
            near = lines[c["end"]:c["end"] + 4]
            shown = any(x.lstrip().startswith(("![", "<img")) for x in near)
            if not shown and (nxt is None or nxt["start"] - c["end"] > 4):
                no_result.append(f"  L{c['start']} {c['lang']} の直後に結果のブロックが無い（決まり E2。結果が要らないコードなら無視）")
    listed(no_result)

    p("")
    p("## そのほか")
    p(f"  太字: 地の文など {bold} か所、箇条書きの中 {bold_list} か所" + ("  ← 地の文に多い（決まり F5）" if bold > 4 else ""))
    p("  囲み: " + ("、".join(f"{k} {v}" for k, v in callouts.items()) or "なし"))
    print("\n".join(out))


if __name__ == "__main__":
    main()
