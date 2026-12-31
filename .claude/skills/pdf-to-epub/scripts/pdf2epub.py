"""ページ画像だけの PDF（Kindle の撮影など）を EPUB3 にする。

文字の本: YomiToku で OCR し、本文は文字、図表は切り抜き画像のリフロー EPUB（縦書きは縦書きのまま）。
漫画など文字の少ない本: ページ画像の固定レイアウト EPUB（右開き）。

usage:
  python pdf2epub.py <本のフォルダ or PDF> [--out X.epub] [--mode auto|text|image]
                     [--pages 1-40] [--image-page-marker 文字列 ...] [--image-page-exact 文字列 ...]
                     [--ltr] [--title 書名]
OCR の結果は ~/.cache/pdf-to-epub/<書名>/ に 1 ページずつ残すので、途中で止めても続きから再開できる。
"""
import argparse, datetime, glob, html, io, json, os, re, subprocess, sys, unicodedata, uuid, zipfile
from PIL import Image

END = tuple('。」』）)！？!?…')
HEAD_RE = re.compile(r'^(序章|終章|第[0-9０-９一二三四五六七八九十百]+[部章話])\s*(.*)$')
SYM_RE = re.compile(r'[▲■◆●◇□*＊※]+')

def log(*a): print(*a, file=sys.stderr, flush=True)
def esc(s): return html.escape(s, quote=True)

# ---------- 入力 ----------
def find_pdfs(src):
    if src.lower().endswith('.pdf'): return [src]
    name = os.path.basename(src.rstrip('/'))
    full = os.path.join(src, name + '.pdf')
    if os.path.exists(full): return [full]
    parts = glob.glob(os.path.join(src, '*_part*.pdf'))
    parts.sort(key=lambda p: int(re.search(r'_part(\d+)\.pdf$', p).group(1)))
    if parts: return parts
    pdfs = sorted(glob.glob(os.path.join(src, '*.pdf')))
    if not pdfs: sys.exit(f'PDF が見つからない: {src}')
    return pdfs

def page_list(pdfs):
    out = []
    for p in pdfs:
        info = subprocess.run(['pdfinfo', p], capture_output=True, text=True).stdout
        n = int(re.search(r'Pages:\s+(\d+)', info).group(1))
        out += [(p, k) for k in range(1, n + 1)]
    return out

def extract(pdf, first, last, work):
    """pdfimages で原寸の PNG を取り出す（同じ名前に上書きするので作業フォルダは増えない）"""
    os.makedirs(work, exist_ok=True)
    subprocess.run(['pdfimages', '-png', '-f', str(first), '-l', str(last), pdf, os.path.join(work, 'c')], check=True)
    return [os.path.join(work, f'c-{k:03d}.png') for k in range(last - first + 1)]

# ---------- ページ → ブロック ----------
def lines_of(par, words, vertical):
    used, out = set(), []
    for t in par['contents'].split('\n'):
        hit = next((k for k, w in enumerate(words) if k not in used and w['content'] == t), None)
        if hit is None: return None
        used.add(hit)
        xs = [p[0] for p in words[hit]['points']]; ys = [p[1] for p in words[hit]['points']]
        out.append((t, min(ys), max(ys), max(xs) - min(xs)) if vertical else (t, min(xs), max(xs), max(ys) - min(ys)))
    return out

def split_par(par, words, vertical):
    """字下げ（行頭が 1 字ぶん下がる）と、短く終わる行で段落を割る。ぶら下げ字下げは割らない"""
    ls = lines_of(par, words, vertical)
    if not ls or len(ls) < 2:
        return [par['contents'].replace('\n', '')], False
    th = sorted(l[3] for l in ls)[len(ls) // 2] or 1
    end = max(l[2] for l in ls); lo = min(l[1] for l in ls)
    starts = [round(l[1] / (th / 2)) for l in ls]
    m = max(set(starts), key=starts.count)
    base = lo if starts.count(m) < 2 else m * (th / 2)
    paras, cur = [], ''
    first_ind = ls[0][1] - base > 0.5 * th
    for t, s, e, _ in ls:
        if cur and s - base > 0.5 * th and s - lo > 0.5 * th:
            paras.append(cur); cur = ''
        cur += t
        if e < end - 1.2 * th and t.endswith(END):
            paras.append(cur); cur = ''
    if cur: paras.append(cur)
    return paras, first_ind

def norm_text(t, vertical_out):
    t = t.replace('·', '・').replace('･', '・')
    if vertical_out:
        t = t.translate(str.maketrans({'(': '（', ')': '）', '!': '！', '?': '？', '=': '＝', '~': '～', ',': '、'}))
    return t

def is_toc(j):
    body = [p for p in j['paragraphs'] if p.get('role') not in ('page_header', 'page_footer')]
    if not body: return False
    first = min(body, key=lambda p: p['order'])['contents'].replace('\n', '')
    nums = sum(1 for p in body if re.search(r'\d{2,3}$', p['contents'].replace('\n', '')))
    chars = sum(len(p['contents'].replace('\n', '')) for p in body)
    return (first.startswith('目') and len(first) <= 3) or nums >= 10 or (len(body) >= 8 and chars / len(body) < 22)

def page_blocks(im, j, opt, img_dir, key):
    """1 ページ分の段落・見出し・図を、EPUB に流す順のブロックにする"""
    W, H = im.size
    hdr = ''.join(p['contents'] for p in j['paragraphs'] if p.get('role') == 'page_header')
    allp = [p['contents'].replace('\n', '') for p in j['paragraphs']]
    if any(k in hdr for k in opt.image_page_marker) or any(t in allp for t in opt.image_page_exact):
        return [save_img(im, img_dir, f'{key}_page', page=True)]
    items = [(p['order'], 'p', p) for p in j['paragraphs']] + [(f['order'], 'f', f) for f in j['figures']] \
          + [(t.get('order', 10**6), 't', t) for t in j['tables']]
    items.sort(key=lambda x: x[0])
    vdir = sum(len(p['contents']) for p in j['paragraphs'] if p['direction'] == 'vertical')
    hdir = sum(len(p['contents']) for p in j['paragraphs'] if p['direction'] == 'horizontal')
    src_vertical = vdir > hdir
    out, prev, nfig = [], '', 0
    for _, kind, it in items:
        x0, y0, x1, y1 = it['box']
        if kind in 'ft':
            if (x1 - x0) * (y1 - y0) < 0.02 * W * H: continue  # ウィンドウの丸ボタンなど
            m = 8
            out.append(save_img(im.crop((max(0, x0 - m), max(0, y0 - m), min(W, x1 + m), min(H, y1 + m))), img_dir, f'{key}_{nfig}'))
            nfig += 1; continue
        if it.get('role') in ('page_header', 'page_footer'): continue
        flat = it['contents'].replace('\n', '')
        if re.fullmatch(r'[\s\-－‐0-9０-９⑤]*', flat): continue
        if not src_vertical and it['direction'] == 'vertical' and (x1 < 0.12 * W or x0 > 0.88 * W): continue  # 柱
        if flat and flat in prev: continue  # 段落末の行の二重出力
        prev = flat
        if SYM_RE.fullmatch(flat):
            out.append({'type': 'hr'}); continue
        if src_vertical and it['direction'] == 'horizontal' and out and out[-1]['type'] == 'img' and len(flat) < 40:
            out[-1]['caption'] = flat; continue
        if it.get('role') == 'section_headings':
            m2 = HEAD_RE.match(flat)
            level = 1 if (m2 and m2.group(1).endswith('部')) else 2
            if m2: flat = (m2.group(1) + '　' + m2.group(2)).strip('　')
            out.append({'type': 'h', 'level': level, 'text': flat}); continue
        paras, ind = split_par(it, j['words'], it['direction'] == 'vertical')
        for k, t in enumerate(paras):
            out.append({'type': 'p', 'text': t, 'cont_ok': k == 0 and not ind})
    return out

def save_img(im, img_dir, name, page=False):
    path = os.path.join(img_dir, name + '.jpg')
    im.convert('RGB').save(path, 'JPEG', quality=85)
    return {'type': 'img', 'file': path, 'page': page}

def body_chars(j):
    return sum(len(p['contents'].replace('\n', '')) for p in j['paragraphs'] if p.get('role') not in ('page_header', 'page_footer'))

# ---------- OCR ----------
class OCR:
    def __init__(self):
        import cv2  # noqa
        from yomitoku import DocumentAnalyzer
        import torch
        dev = 'mps' if torch.backends.mps.is_available() else 'cpu'
        log(f'YomiToku を読み込み中（{dev}）')
        # ignore_ruby: 振り仮名（本文の横の小さい文字）を本文に混ぜない
        self.a = DocumentAnalyzer(configs={}, device=dev, visualize=False, ignore_ruby=True)
    def __call__(self, png):
        import cv2
        r, _, _ = self.a(cv2.imread(png))
        return r.model_dump()

# ---------- EPUB ----------
def xhtml(title, body, head=''):
    return f'''<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ja" lang="ja">
<head><meta charset="UTF-8"/><title>{esc(title)}</title>{head}<link rel="stylesheet" href="style.css"/></head>
<body>
{body}
</body></html>'''

CSS_V = '''html{writing-mode:vertical-rl;-webkit-writing-mode:vertical-rl;-epub-writing-mode:vertical-rl;}
body{font-family:serif;line-height:1.8;}
p{text-indent:1em;margin:0;}
h1,h2{font-family:sans-serif;margin:0 0 0 2em;} h1{font-size:1.5em} h2{font-size:1.25em}
figure{margin:0 1em;text-align:center;page-break-before:always;page-break-after:always;break-before:page;break-after:page;}
figure img{width:auto;height:auto;max-width:95vw;max-height:85vh;}
figcaption{font-size:.85em;} hr{border:none;margin:0 1em;}
p.mh{font-family:sans-serif;font-weight:bold;text-indent:0;margin:0 0 0 1em;}
'''
CSS_H = '''body{font-family:sans-serif;line-height:1.7;}
p{text-indent:1em;margin:0 0 .4em 0;}
h1,h2{margin:1.2em 0 .6em 0;} h1{font-size:1.5em} h2{font-size:1.25em}
figure{margin:1em 0;text-align:center;} img{max-width:100%;}
figure.page{page-break-before:always;page-break-after:always;} figure.page img{max-height:95vh;}
figcaption{font-size:.85em;} hr{border:none;margin:1em 0;}
p.mh{font-weight:bold;text-indent:0;margin:1em 0 .4em 0;}
'''

def nav_tree(nav):
    """[(href, text, level)] を入れ子の <li><ol> にする（各 li の下の ol は 1 つだけ）"""
    out, stack = [], []
    for item in nav:
        h, t = item[0], item[1]; lv = item[2] if len(item) > 2 else 1
        while stack and stack[-1] > lv and not (len(stack) >= 2 and stack[-2] < lv):
            stack.pop(); out.append('</li>' + ('</ol>' if stack else ''))
        if stack and stack[-1] >= lv:
            out.append('</li>'); stack[-1] = lv
        elif stack:
            out.append('<ol>'); stack.append(lv)
        else:
            stack.append(lv)
        out.append(f'<li><a href="{h}">{esc(t)}</a>')
    while stack:
        stack.pop(); out.append('</li>' + ('</ol>' if stack else ''))
    return ''.join(out)

def write_epub(out, title, files, images, nav, vertical, fixed=False, rtl=False, size=None):
    uid = 'urn:uuid:' + str(uuid.uuid5(uuid.NAMESPACE_URL, title))
    now = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    man = ['<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
           '<item id="css" href="style.css" media-type="text/css"/>']
    spine = []
    for i, (name, _) in enumerate(files):
        man.append(f'<item id="x{i}" href="{name}" media-type="application/xhtml+xml"/>')
        props = ''
        if fixed:
            props = ' properties="rendition:page-spread-center"' if i == 0 else (
                ' properties="page-spread-right"' if (i % 2 == 1) == rtl else ' properties="page-spread-left"')
        spine.append(f'<itemref idref="x{i}"{props}/>')
    for i, (name, _) in enumerate(images):
        cover = ' properties="cover-image"' if (fixed and i == 0) else ''
        man.append(f'<item id="i{i}" href="{name}" media-type="image/jpeg"{cover}/>')
    meta = ''
    if fixed:
        meta = ('<meta property="rendition:layout">pre-paginated</meta><meta property="rendition:spread">landscape</meta>'
                '<meta name="cover" content="i0"/><meta name="book-type" content="comic"/>'
                + (f'<meta name="primary-writing-mode" content="horizontal-rl"/>' if rtl else '')
                + (f'<meta name="original-resolution" content="{size[0]}x{size[1]}"/>' if size else ''))
    ppd = ' page-progression-direction="rtl"' if (vertical or rtl) else ''
    opf = f'''<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="ja">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">{uid}</dc:identifier><dc:title>{esc(title)}</dc:title><dc:language>ja</dc:language>
<meta property="dcterms:modified">{now}</meta>{meta}
</metadata>
<manifest>{"".join(man)}</manifest>
<spine{ppd}>{"".join(spine)}</spine>
</package>'''
    lis = nav_tree(nav) or f'<li><a href="{files[0][0]}">本文</a></li>'
    css = 'html,body{margin:0;padding:0}img{display:block;width:100%;height:100%}' if fixed else (CSS_V if vertical else CSS_H)
    tmp = out + '.part'
    with zipfile.ZipFile(tmp, 'w') as z:
        z.writestr(zipfile.ZipInfo('mimetype'), 'application/epub+zip', compress_type=zipfile.ZIP_STORED)
        z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>', compress_type=zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/content.opf', opf, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/nav.xhtml', xhtml(title, f'<nav epub:type="toc" id="toc"><h1>目次</h1><ol>{lis}</ol></nav>'), compress_type=zipfile.ZIP_DEFLATED)
        z.writestr('OEBPS/style.css', css, compress_type=zipfile.ZIP_DEFLATED)
        for name, data in files: z.writestr('OEBPS/' + name, data, compress_type=zipfile.ZIP_DEFLATED)
        for name, path in images: z.write(path, 'OEBPS/' + name, compress_type=zipfile.ZIP_STORED)
    os.replace(tmp, out)

TOC_WORDS = ('目次', 'もくじ', 'CONTENTS', 'Contents')
CHAP_ONLY = re.compile(r'^(序章|終章|第[0-9０-９一二三四五六七八九十百]+[部章話])$')

def toc_like(bs):
    """キャッシュしたブロックだけで目次ページを見分ける（見出しばかりで本文がほとんど無いページ）"""
    hs = [b for b in bs if b['type'] == 'h']
    body = sum(len(b['text']) for b in bs if b['type'] == 'p')
    ps = [len(b['text']) for b in bs if b['type'] == 'p']
    avg = sum(ps) / max(1, len(ps))
    # 「目次」の見出しがあっても、本文の長い段落があるページ（エッセイごとの小さな目次欄など）は捨てない
    # 「目次」の見出しか、「〈書名〉目次」で終わる短い行があれば目次（本文の長い段落があるページは除く）
    marks = [b for b in bs if b['type'] in ('p', 'h') and len(b['text']) <= 40]
    if any(b['text'].replace(' ', '') in TOC_WORDS or b['text'].rstrip().endswith('目次') for b in marks) and avg < 40: return True
    return len(hs) >= 4 and body < 120

def nz(s):
    """目次と本文の見出しを突き合わせるための正規化（空白・中黒・括弧・記号を落とす）"""
    s = unicodedata.normalize('NFKC', s)
    s = re.sub(r'[\s・·･「」『』“”"\'()（）【】〈〉<>●○■□◆◇▲△★☆|｜:：!！?？、。,.…‥]', '', s)
    return re.sub(r'[ー−‐\-–—―─]+', 'ー', s)

def unspace_no(t):
    return re.sub(r'^((?:序章|終章|第[0-9０-９一二三四五六七八九十百]+[部章話]))　(の)', r'\1\2', t)

def heading_level(t, has_chapters):
    m2 = HEAD_RE.match(t)
    if m2 and not m2.group(2).startswith('の'): return 1 if m2.group(1).endswith('部') else 2
    return 3 if has_chapters else 2

def looks_like_fragment(t):
    """見出しにしてはいけないもの: 長い文・助詞で始まる本文のかけら・註・年や番号だけ・引用文献・URL"""
    s = t.strip()
    return (len(s) > 30 or bool(re.match(r'^[のをにがはへとでもやか」』）)、。]', s)) or '(註' in s or '（註' in s
            or s.endswith(('。', '、', '，')) or bool(re.search(r'Ibid|Quoted|https?://|www\.', s))
            or bool(re.fullmatch(r'[\s\[\]0-9０-９〇一二三四五六七八九十百千年月日~〜～\-－ー.,、()（）]+', s))
            or 'Kindle' in s)

class TocIndex:
    """本の目次ページの行を、正しい見出しの一覧として持つ"""
    def __init__(self, toc_blocks):
        self.entries = []
        for b in toc_blocks:
            if b['type'] not in ('p', 'h'): continue
            e = nz(re.sub(r'[\s.・…‥]*[0-9０-９]+$', '', b['text']))
            if len(e) >= 2 and e not in [nz(w) for w in TOC_WORDS]:
                self.entries.append(e)
        self.used = set()
    def __len__(self): return len(self.entries)
    def match(self, text):
        """本文のブロックが目次のどれかに当たれば、見出しにする文字（振り仮名のかけらを落とした形）を返す"""
        if len(text) > 45 or text.rstrip().endswith(('。', '、')): return None
        for k in range(0, min(14, len(text) // 2) + 1):
            if k and not re.match(r'^[ぁ-ゖ]+$', text[:k]): break  # 先頭の振り仮名のかけらだけを落として試す
            c = nz(text[k:])
            if len(c) < 2: break
            for i, e in enumerate(self.entries):
                if c == e or (len(c) >= 4 and e.startswith(c) and len(c) >= 0.5 * len(e)) \
                        or (len(c) >= 6 and c in e) or (len(e) >= 4 and c.startswith(e) and len(e) >= 0.6 * len(c)):
                    if c == e and i in self.used: continue
                    if c == e: self.used.add(i)
                    return text[k:]
        return None

def build_text(title, pages, out, force_ltr):
    """pages: [(blocks, meta)] を順に流し込む"""
    vcount = sum(m['v'] for _, m in pages); hcount = sum(m['h'] for _, m in pages)
    vertical = vcount > hcount and not force_ltr
    # 1 周目: 目次ページ・表紙を見分け、目次の行を集める
    kind, toc_blocks = [], []
    first_toc = next((i for i, (bs, m) in enumerate(pages) if m['toc'] or toc_like(bs)), None)
    in_toc = False
    for i, (bs, m) in enumerate(pages):
        ps = [len(b['text']) for b in bs if b['type'] == 'p']
        avg = sum(ps) / max(1, len(ps))
        nh = sum(1 for b in bs if b['type'] == 'h')
        if m['toc'] or toc_like(bs):
            in_toc = True; kind.append('toc'); toc_blocks += bs; continue
        # 目次の続きのページ（見出しと短い行ばかり）も目次。本文らしいページが来たら終わり
        if in_toc and avg < 35 and (nh >= 2 or len(ps) >= 8):
            kind.append('toc'); toc_blocks += bs; continue
        in_toc = False
        # 目次より前の、文字がほとんど無いページ（表紙・扉・奥付の案内）は捨てる
        if first_toc is not None and i < first_toc and sum(ps) < 120 and not any(b['type'] == 'img' for b in bs):
            kind.append('front'); continue
        kind.append('body')
    toc = TocIndex(toc_blocks)
    use_toc = len(toc) >= 8  # 目次の行が少なすぎる本は、YomiToku の見出し判定だけに頼る
    has_chapters = any(HEAD_RE.match(b['text']) for b in toc_blocks if b['type'] in ('p', 'h'))
    # 2 周目: 本文を流し込み、見出しを決める
    blocks = []
    for (bs, m), kd in zip(pages, kind):
        if kd != 'body': continue
        bs = [dict(b) for b in bs]
        out_bs, k = [], 0
        while k < len(bs):
            b = bs[k]
            if b['type'] in ('p', 'h'):
                t = unspace_no(b['text'])
                # 「第1章」だけのブロックと、次の題のブロックをつなぐ
                if CHAP_ONLY.match(nz(t)) and k + 1 < len(bs) and bs[k + 1]['type'] in ('p', 'h') and len(bs[k + 1]['text']) <= 40:
                    t = t + '　' + bs[k + 1]['text']; k += 1
                hit = toc.match(t) if use_toc else None
                if hit is not None:
                    m2 = HEAD_RE.match(hit)
                    if m2 and not m2.group(2).startswith('の'): hit = (m2.group(1) + '　' + m2.group(2)).strip('　')
                    out_bs.append({'type': 'h', 'text': hit, 'level': heading_level(hit, has_chapters)})
                elif b['type'] == 'h' and not looks_like_fragment(t):
                    # 目次に無い見出しも、OCR の見出し判定を信じて節として残す（目次の読み取りが不完全な本があるため）
                    out_bs.append({'type': 'h', 'text': t, 'level': heading_level(t, has_chapters or not use_toc)})
                else:
                    out_bs.append({'type': 'p', 'text': norm_text(t, vertical), 'cont_ok': b.get('cont_ok', False) and k == 0})
            else:
                out_bs.append(b)
            k += 1
        bs = out_bs
        if bs and blocks and bs[0]['type'] == 'p' and bs[0]['cont_ok'] and blocks[-1]['type'] == 'p' and not blocks[-1]['text'].endswith(END):
            blocks[-1]['text'] += bs[0]['text']; bs = bs[1:]
        blocks += bs
    chapters, cur = [], []
    for b in blocks:
        if b['type'] == 'h' and cur and any(x['type'] != 'h' for x in cur):
            chapters.append(cur); cur = []
        cur.append(b)
    if cur: chapters.append(cur)
    files, nav, images = [], [], []
    for ci, ch in enumerate(chapters):
        body = []
        for b in ch:
            if b['type'] == 'h':
                hid = f'h{len(nav)}'; nav.append((f'c{ci:04d}.xhtml#{hid}', b['text'], b['level']))
                body.append(f'<h{b["level"]} id="{hid}">{esc(b["text"])}</h{b["level"]}>')
            elif b['type'] == 'mh': body.append(f'<p class="mh">{esc(b["text"])}</p>')
            elif b['type'] == 'hr': body.append('<hr/>')
            elif b['type'] == 'p': body.append(f'<p>{esc(b["text"])}</p>')
            else:
                name = f'img/f{len(images):05d}.jpg'; images.append((name, b['file']))
                cap = f'<figcaption>{esc(b["caption"])}</figcaption>' if b.get('caption') else ''
                cls = ' class="page"' if b.get('page') else ''
                body.append(f'<figure{cls}><img src="{name}" alt="図"/>{cap}</figure>')
        files.append((f'c{ci:04d}.xhtml', xhtml(title, '\n'.join(body))))
    write_epub(out, title, files, images, nav, vertical)
    hn = [nz(n[1]) for n in nav]
    cov = sum(1 for e in toc.entries if any(e == h or (len(h) >= 4 and (h in e or e in h)) for h in hn))
    return {'mode': 'text', 'vertical': vertical, 'chapters': len(chapters), 'headings': len(nav),
            'toc_entries': len(toc), 'toc_coverage': round(cov / max(1, len(toc)), 2), 'toc_used': use_toc, 'images': len(images), 'skipped_pages': kind.count('toc') + kind.count('front')}

def title_bar(im):
    """Kindle のウィンドウのタイトルバー（上端の灰色の帯）の高さ。無ければ 0"""
    g = im.convert('L'); w = g.width
    row = lambda y: sum(g.getpixel((x, y)) for x in range(0, w, 9)) / len(range(0, w, 9))
    if not (60 < row(3) < 140): return 0
    for y in range(4, min(120, g.height)):
        if abs(row(y) - row(3)) > 40: return y
    return 0

def build_image(title, pngs_iter, out, rtl, img_dir):
    files, images, size = [], [], None
    for k, png in pngs_iter:
        im = Image.open(png)
        tb = title_bar(im)
        if tb: im = im.crop((0, tb, im.width, im.height))
        halves = [im]
        if im.width > im.height * 1.25:  # 見開き → 片ページに割る
            l, r = im.crop((0, 0, im.width // 2, im.height)), im.crop((im.width // 2, 0, im.width, im.height))
            halves = [r, l] if rtl else [l, r]
        for h in halves:
            i = len(files)
            path = save_img(h, img_dir, f'page{i:05d}')['file']
            size = size or h.size
            name = f'img/p{i:05d}.jpg'; images.append((name, path))
            files.append((f'p{i:05d}.xhtml', xhtml(title, f'<img src="{name}" alt=""/>', f'<meta name="viewport" content="width={h.width}, height={h.height}"/>')))
    write_epub(out, title, files, images, [], vertical=False, fixed=True, rtl=rtl, size=size)
    return {'mode': 'image', 'pages': len(files), 'size': size}

# ---------- main ----------
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src'); ap.add_argument('--out'); ap.add_argument('--title')
    ap.add_argument('--mode', default='auto', choices=['auto', 'text', 'image'])
    ap.add_argument('--pages', help='試しに変換する範囲（例 1-40）')
    ap.add_argument('--image-page-marker', action='append', default=[], help='ヘッダにこの文字があるページはページ画像で入れる')
    ap.add_argument('--image-page-exact', action='append', default=[], help='この文字だけの段落があるページはページ画像で入れる')
    ap.add_argument('--ltr', action='store_true', help='縦書きと判定されても横書きで出す／漫画を左開きにする')
    opt = ap.parse_args()
    src = os.path.abspath(opt.src)
    title = opt.title or os.path.splitext(os.path.basename(src.rstrip('/')))[0]
    out = opt.out or os.path.join(src if os.path.isdir(src) else os.path.dirname(src), title + '.epub')
    cache = os.path.expanduser(f'~/.cache/pdf-to-epub/{title}' + (f'__p{opt.pages}' if opt.pages else ''))
    for d in ('ocr', 'img', 'png'): os.makedirs(os.path.join(cache, d), exist_ok=True)
    pages = page_list(find_pdfs(src))
    if opt.pages:
        a, b = map(int, opt.pages.split('-')); pages = pages[a - 1:b]
    log(f'{title}: {len(pages)} ページ')
    ocr = None
    def run_ocr(idx_list):
        nonlocal ocr
        todo = [i for i in idx_list if not os.path.exists(os.path.join(cache, 'ocr', f'{i:05d}.json'))]
        # 同じ PDF の連続したページをまとめて取り出す
        k = 0
        while k < len(todo):
            pdf, first = pages[todo[k]]; run = [todo[k]]
            while k + len(run) < len(todo) and len(run) < 40 and todo[k + len(run)] == run[-1] + 1 and pages[todo[k + len(run)]][0] == pdf:
                run.append(todo[k + len(run)])
            pngs = extract(pdf, first, first + len(run) - 1, os.path.join(cache, 'png'))
            if ocr is None: ocr = OCR()
            for i, png in zip(run, pngs):
                j = ocr(png)
                im = Image.open(png)
                bs = page_blocks(im, j, opt, os.path.join(cache, 'img'), f'{i:05d}')
                meta = {'toc': is_toc(j), 'chars': body_chars(j),
                        'v': sum(len(p['contents']) for p in j['paragraphs'] if p['direction'] == 'vertical' and p.get('role') not in ('page_header', 'page_footer')),
                        'h': sum(len(p['contents']) for p in j['paragraphs'] if p['direction'] == 'horizontal' and p.get('role') not in ('page_header', 'page_footer'))}
                with open(os.path.join(cache, 'ocr', f'{i:05d}.json'), 'w') as f: json.dump({'blocks': bs, 'meta': meta}, f, ensure_ascii=False)
            k += len(run)
            log(f'  OCR {k}/{len(todo)}')
    mode = opt.mode
    if mode == 'auto':
        n = len(pages); sample = sorted({int(n * r) for r in (0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9)} - {n})
        run_ocr(sample)
        chars = sorted(json.load(open(os.path.join(cache, 'ocr', f'{i:05d}.json')))['meta']['chars'] for i in sample)
        mode = 'text' if chars[len(chars) // 2] >= 150 else 'image'
        log(f'  ページあたりの文字数（中央値）{chars[len(chars) // 2]} → {mode}')
    if mode == 'text':
        run_ocr(list(range(len(pages))))
        data = [json.load(open(os.path.join(cache, 'ocr', f'{i:05d}.json'))) for i in range(len(pages))]
        res = build_text(title, [(d['blocks'], d['meta']) for d in data], out, opt.ltr)
    else:
        def it():
            i = 0
            while i < len(pages):
                pdf, first = pages[i]; n = 1
                while i + n < len(pages) and n < 40 and pages[i + n][0] == pdf: n += 1
                for k, png in enumerate(extract(pdf, first, first + n - 1, os.path.join(cache, 'png'))): yield i + k, png
                i += n
        res = build_image(title, it(), out, rtl=not opt.ltr, img_dir=os.path.join(cache, 'img'))
    res['out'] = out; res['size_mb'] = round(os.path.getsize(out) / 1e6, 1)
    print(json.dumps(res, ensure_ascii=False))

if __name__ == '__main__':
    main()
