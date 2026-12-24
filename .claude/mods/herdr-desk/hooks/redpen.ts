// 返答を段落に分けて、コメントを 1 通にまとめる。Herdr の mod redpen（.config/herdr-app/mods/redpen/main.js）と同じ決まり。

export type Block = { key: string; text: string }
export type Reply = { id: string; blocks: Block[] }

const QUOTE_LINES = 5
const QUOTE_LINE_CHARS = 200

/** 空行・見出し・一覧の項目で区切る。コードと表は分けない。 */
export function splitBlocks(markdown: string): string[] {
  const out: string[] = []
  let current: string[] = []
  let fence: string | null = null
  let isTable = false

  const flush = () => {
    if (current.length > 0) {
      out.push(current.join('\n'))
    }

    current = []
    isTable = false
  }

  for (const line of markdown.replace(/\r\n/g, '\n').split('\n')) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/)?.[1]

    if (fence) {
      current.push(line)

      if (marker && marker[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) {
        fence = null
        flush()
      }
    } else if (marker) {
      flush()
      fence = marker
      current.push(line)
    } else if (!line.trim()) {
      flush()
    } else if (/^#{1,6}\s/.test(line)) {
      flush()
      out.push(line)
    } else if (/^([-*+]|\d+[.)])\s+/.test(line)) {
      flush()
      current.push(line)
    } else {
      const isRow = /^\s*\|/.test(line)

      if (isRow !== isTable && current.length > 0) {
        flush()
      }

      isTable = isRow
      current.push(line)
    }
  }

  flush()

  return out
}

function quote(block: string): string {
  const lines = block.split('\n').filter(line => !/^\s*(`{3,}|~{3,})/.test(line))
  const shown = lines
    .slice(0, QUOTE_LINES)
    .map(line => (line.length > QUOTE_LINE_CHARS ? `${line.slice(0, QUOTE_LINE_CHARS)}…` : line))

  if (lines.length > QUOTE_LINES) {
    shown.push('…')
  }

  return shown.map(line => `> ${line}`).join('\n')
}

/** 新しい返答が先頭。 */
export function repliesOf(messages: readonly { role: string; text: string; uuid?: string }[]): Reply[] {
  return messages
    .filter(one => one.role === 'assistant' && one.uuid && one.text.trim())
    .map(one => ({
      id: String(one.uuid),
      blocks: splitBlocks(one.text).map((text, i) => ({ key: `${one.uuid}:${i}`, text })),
    }))
    .reverse()
}

/** 会話の順に、引用の下へコメントを付けて並べる。コメントが無ければ空。 */
export function compose(replies: readonly Reply[], comments: Record<string, string>): string {
  const items = [...replies]
    .reverse()
    .flatMap(reply => reply.blocks)
    .filter(block => comments[block.key]?.trim())
    .map(block => `${quote(block.text)}\n${comments[block.key]?.trim()}`)

  return items.length === 0
    ? ''
    : ['Comments on your replies. Each one follows a quote of the part it is about. Please address them all.', ...items].join('\n\n')
}
