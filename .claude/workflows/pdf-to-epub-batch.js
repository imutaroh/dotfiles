export const meta = {
  name: 'pdf-to-epub-batch',
  description: 'ページ画像の PDF（kindlesnap の出力など）を EPUB にし、epubcheck と元のページとの見比べで仕上がりを確かめる',
  whenToUse: 'PDF の本を何冊かまとめて EPUB にしたいとき。引数は本のフォルダ（複数可）か、本のフォルダが並ぶ親フォルダ。1 冊だけなら /pdf-to-epub スキルでもよい',
  phases: [
    { title: 'Scan', detail: '変換する本のフォルダを決める' },
    { title: 'Convert', detail: '1 冊ずつ OCR して EPUB を作る（同時に 3 冊まで）' },
    { title: 'Check', detail: 'epubcheck・目次・元のページとの見比べ' },
  ],
}

// args の例:
//   "~/Documents/KindleBooks"                       … 親フォルダ。EPUB がまだ無い本をすべて
//   ["~/Documents/KindleBooks/<書名>"]   … 本のフォルダを直接
//   {paths: [...], pages: "1-40", force: false, lanes: 3, extra: {"書名": "--ltr"}}
const opt = typeof args === 'string' ? { paths: [args] }
  : Array.isArray(args) ? { paths: args }
  : (args || {})
if (!opt.paths || !opt.paths.length) throw new Error('本のフォルダか親フォルダのパスを渡す（例: /pdf-to-epub-batch "~/Documents/KindleBooks"）')
const LANES = opt.lanes || 3
const SKILL = '~/.claude/skills/pdf-to-epub'
const PY = '~/.local/share/pdf-to-epub/venv/bin/python'

const BOOKS = {
  type: 'object',
  properties: {
    books: { type: 'array', items: { type: 'object', properties: {
      dir: { type: 'string', description: '本のフォルダの絶対パス' },
      title: { type: 'string' },
      screens: { type: 'number', description: 'PDF の総ページ数（画面の枚数）' },
      width: { type: 'number', description: '1 枚の画像の幅 px' },
    }, required: ['dir', 'title'] } },
    skipped: { type: 'array', items: { type: 'string' }, description: '対象外にした本と理由' },
    setup: { type: 'string', description: '環境の準備の結果' },
  },
  required: ['books', 'skipped', 'setup'],
}
const RESULT = {
  type: 'object',
  properties: {
    title: { type: 'string' }, out: { type: 'string' },
    ok: { type: 'boolean' }, mode: { type: 'string' }, vertical: { type: 'boolean' },
    headings: { type: 'number' }, images: { type: 'number' }, size_mb: { type: 'number' },
    minutes: { type: 'number' }, epubcheck: { type: 'string', description: 'epubcheck の最後の 1 行' },
    error: { type: 'string' },
  },
  required: ['title', 'ok'],
}
const CHECK = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['ok', 'needs_fix'] },
    issues: { type: 'array', items: { type: 'string' }, description: '見つけた崩れ。どのページの何か、を具体的に' },
    rerun_flags: { type: 'string', description: '作り直すときに足すとよいオプション（--ltr、--image-page-marker など）。無ければ空' },
  },
  required: ['verdict', 'issues', 'rerun_flags'],
}

phase('Scan')
const scan = await agent(`ページ画像の PDF を EPUB にする前の下調べ。次のパスを見て、EPUB にする本のフォルダを決める: ${JSON.stringify(opt.paths)}

- パスが本のフォルダ（中に PDF がある）ならそれ 1 冊。PDF が無く、下に本のフォルダが並ぶ親フォルダなら、その下の各フォルダ
- ${opt.force ? 'すでに <書名>.epub がある本も対象にする' : 'フォルダに <書名>.epub がすでにある本は skipped に回す（理由: 作成済み）'}
- PDF の総ページ数と 1 枚目の画像の幅は pdfinfo と pdfimages -list で調べる
- 環境: ${PY} が無ければ bash ${SKILL}/scripts/setup.sh を実行する。epubcheck と pdfimages があるかも確かめる
- 元の PDF は読むだけで変更しない`, { schema: BOOKS, effort: 'low' })
if (!scan || !scan.books.length) { log('変換する本が無い'); return { converted: [], skipped: scan ? scan.skipped : [] } }
log(`${scan.books.length} 冊を変換する（同時に ${LANES} 冊まで）。対象外: ${scan.skipped.length} 冊`)

const convert = (b) => agent(`本を 1 冊 EPUB にする。コマンドは 1 つ:

${PY} ${SKILL}/scripts/pdf2epub.py "${b.dir}"${opt.pages ? ' --pages ' + opt.pages : ''} ${(opt.extra && opt.extra[b.title]) || ''}

- 1 ページ 3〜6 秒かかる（この本は ${b.screens || '不明な数の'} 画面）。10 分を超えるので、バックグラウンドで起動し、数分おきに出力を見て、最後の 1 行の JSON が出るまで待つ。同じコマンドを二重に起動しない（OCR は ~/.cache/pdf-to-epub/ に 1 ページずつ残るので、落ちたら同じコマンドで続きから再開できる）
- 終わったら epubcheck "<出力の .epub>" を実行し、最後の「メッセージ:」の行を epubcheck に入れる。エラーが 1 件以上なら ok=false
- JSON の mode・vertical・headings・images・size_mb・out を写す。かかった分数を minutes に入れる
- 失敗したら error に最後のエラー行を入れて ok=false。元の PDF は変更しない`, { label: 'convert: ' + b.title, phase: 'Convert', schema: RESULT, effort: 'low' })

const check = (b, r) => agent(`できた EPUB の仕上がりを確かめる。読むだけで、ファイルは作り直さない。

EPUB: ${r.out}
元の PDF のフォルダ: ${b.dir}（変換時の結果: mode=${r.mode}, 縦書き=${r.vertical}, 見出し ${r.headings} 個, 図 ${r.images} 個）

1. EPUB を .claude/tmp/check-<書名>/ に unzip し、OEBPS/nav.xhtml の目次を読む。本の目次ページ（元の PDF の最初のほう）と比べて、章の抜け・同じ章の重複・本文のかけらや図の題が見出しになっていないかを見る
2. 元の PDF の中ほどから 3 画面を pdfimages -png -f N -l N で取り出して画像を見て、EPUB の同じ箇所の本文（c*.xhtml）と見比べる。誤字の多さ・段落の切れ方・図が残っているか・縦書きの本が横書きになっていないか（逆も）を見る
3. mode=image（漫画など）のときは、最初と真ん中のページ画像が正しい順で、タイトルバーが落ちているかだけを見る

崩れがあれば issues に「どこの何が」を具体的に書き、作り直しで直るなら rerun_flags に pdf2epub.py のオプション（--ltr、--image-page-marker 文字列、--image-page-exact 文字列）を書く。本の本文は issues に長く写さない（1 か所 15 字まで）`, { label: 'check: ' + b.title, phase: 'Check', schema: CHECK, effort: 'medium' })

phase('Convert')
const lanes = Array.from({ length: Math.min(LANES, scan.books.length) }, (_, k) => scan.books.filter((_, i) => i % LANES === k))
const checks = []
const done = await parallel(lanes.map(lane => async () => {
  const out = []
  for (const b of lane) {
    const r = await convert(b)
    out.push({ b, r })
    // 確かめは GPU を使わないので、次の本の変換を待たせずに並べて走らせる
    if (r && r.ok && r.out) checks.push(check(b, r).then(c => ({ title: b.title, c })))
  }
  return out
}))
const results = done.filter(Boolean).flat()
phase('Check')
const checked = (await Promise.all(checks)).filter(x => x && x.c)
const byTitle = Object.fromEntries(checked.map(x => [x.title, x.c]))

return {
  converted: results.map(({ b, r }) => ({
    title: b.title,
    ok: !!(r && r.ok),
    out: r && r.out,
    mode: r && r.mode, vertical: r && r.vertical,
    headings: r && r.headings, images: r && r.images, size_mb: r && r.size_mb, minutes: r && r.minutes,
    epubcheck: r && r.epubcheck, error: r ? r.error : 'エージェントが結果を返さなかった',
    verdict: byTitle[b.title] ? byTitle[b.title].verdict : '未確認',
    issues: byTitle[b.title] ? byTitle[b.title].issues : [],
    rerun_flags: byTitle[b.title] ? byTitle[b.title].rerun_flags : '',
  })),
  skipped: scan.skipped,
}
