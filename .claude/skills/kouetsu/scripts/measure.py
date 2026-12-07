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
    in_code, lang, code_start = False, "", 0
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
        if m:
            if not in_code:
                flush()
                in_code, lang, code_start = True, (m.group(2) or "plain"), no
            else:
                in_code = False
                codes.append({"lang": lang, "start": code_start, "end": no, "after_prev": last_block})
                last_block = ("code", lang, no)
            continue
        if in_code:
            continue
        bold += len(re.findall(r"\*\*[^*]+\*\*", ln))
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
        buf.append(ln)
    flush()

    out = []
    p = out.append
    p(f"# {path}")
    p("")
    p("## 見出しの順")
    first_h2 = next((h for h in heads if h[1] == 2), None)
    for no, lv, t in heads:
        p(f"  L{no} {'#' * lv} {t}")
    intro = [x for x in paras if first_h2 is None or x[0] < first_h2[0]]
    p(f"  最初の H2 より前の段落: {len(intro)} 個" + ("  ← 0 個（決まり B1）" if not intro else ""))
    last_h2 = [h for h in heads if h[1] == 2][-1:] if heads else []
    for no, lv, t in heads:
        if lv <= 2 and MATOME.search(t):
            p(f"  L{no} 「{t}」は締めの節（決まり D3）")

    p("")
    p(f"## 段落（地の文だけ。{para_max} 字超・3 文以上を挙げる）")
    sents_all = []
    lens = []
    for no, text, _ in paras:
        ss = [s for s in re.split(r"(?<=[。！？])", text) if len(s.strip()) > 1]
        lens.append(len(text))
        for s in ss:
            sents_all.append((no, s.strip()))
        if len(text) > para_max or len(ss) >= 3:
            p(f"  L{no} {len(text)} 字・{len(ss)} 文: {text[:40]}…")
    if lens:
        p(f"  段落 {len(lens)} 個、平均 {sum(lens) // len(lens)} 字、最長 {max(lens)} 字")

    p("")
    p(f"## 文（{sent_max} 字超を挙げる）")
    slen = [len(s) for _, s in sents_all]
    for no, s in sents_all:
        if len(s) > sent_max:
            p(f"  L{no} {len(s)} 字: {s[:40]}…")
    if slen:
        p(f"  文 {len(slen)} 個、平均 {sum(slen) // len(slen)} 字、最長 {max(slen)} 字")

    p("")
    p("## 文末（地の文だけ）")
    ends = Counter(ending(s) for _, s in sents_all)
    p("  " + "、".join(f"{k} {v}" for k, v in ends.most_common()))
    for no, s in sents_all:
        e = ending(s)
        if e in ("〜だ", "です・ます"):
            p(f"  L{no} {e}: …{s[-25:]}（決まり F1）")

    p("")
    p("## コードブロック")
    p("  " + ("、".join(f"{k} {v}" for k, v in Counter(c['lang'] for c in codes).items()) or "なし"))
    runnable = {"sql", "python", "py", "r", "sh", "bash", "zsh", "js", "javascript", "ts", "go"}
    for i, c in enumerate(codes):
        if c["lang"].lower() in runnable:
            nxt = codes[i + 1] if i + 1 < len(codes) else None
            has_result = nxt is not None and nxt["start"] - c["end"] <= 4
            if not has_result:
                p(f"  L{c['start']} {c['lang']} の直後に結果のブロックが無い（決まり E2。結果が要らないコードなら無視）")

    p("")
    p("## そのほか")
    p(f"  太字: {bold} か所" + ("  ← 多い（決まり F5）" if bold > 4 else ""))
    p("  囲み: " + ("、".join(f"{k} {v}" for k, v in callouts.items()) or "なし"))
    print("\n".join(out))


if __name__ == "__main__":
    main()
