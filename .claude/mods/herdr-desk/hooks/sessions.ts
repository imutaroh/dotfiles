import type { Row } from '../types'

// 値の出どころ（どれも Claude の内部の形なので、更新で変わることがある。読めない項目は出さない）
//   live:    ~/.claude/sessions/<pid>.json          動いている全セッション（端末・デスクトップ）
//   desktop: ~/Library/Application Support/Claude/claude-code-sessions/**/local_*.json
//   summary: ~/.claude/state/session-summary/<ID>.json  端末用の Stop フックが作る 3 行の要約

export type Live = {
  sessionId?: string
  name?: string
  cwd?: string
  status?: string
  kind?: string
  updatedAt?: number
}

export type Desktop = {
  sessionId: string
  cliSessionId: string
  title: string
  cwd: string
  isArchived: boolean
  lastActivityAt: number
  detail?: string
  needs?: string
}

export type Summary = { title?: string; lines?: string[]; at?: string }

const DAY = 24 * 60 * 60 * 1000

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function parse<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

/** 100 KB ほどある記録から、使う項目だけを取り出す。 */
export function readDesktop(text: string): Desktop | null {
  const raw = parse<Record<string, unknown>>(text)
  const sessionId = asText(raw?.sessionId)
  const cliSessionId = asText(raw?.cliSessionId)

  if (!raw || !sessionId || !cliSessionId) {
    return null
  }

  const turn = (raw.postTurnSummary ?? {}) as Record<string, unknown>

  return {
    sessionId,
    cliSessionId,
    title: asText(raw.title),
    cwd: asText(raw.cwd),
    isArchived: raw.isArchived === true,
    lastActivityAt: Number(raw.lastActivityAt) || 0,
    detail: asText(turn.status_detail) || undefined,
    needs: asText(turn.needs_action) || undefined,
  }
}

/** 要約の「いま: …」「次: …」の行から中身を取り出す。「なし」は無いものとして扱う。 */
export function lineOf(summary: Summary | undefined, head: string): string | undefined {
  const line = summary?.lines?.find(one => one.startsWith(`${head}: `))
  const body = line?.slice(head.length + 2).trim()

  return body && !/^なし[。.]?$/.test(body) ? body : undefined
}

const folderOf = (cwd: string) => {
  const parts = cwd.split('/').filter(Boolean)
  const at = parts.lastIndexOf('worktrees')

  // <リポジトリ>/.claude/worktrees/<名前> はリポジトリの名前で出す
  return (at > 1 && parts[at - 1] === '.claude' ? parts[at - 2] : parts.at(-1)) ?? ''
}

/** 動いている全セッションと、1 日以内に動いたデスクトップのセッションを、あなたの番 → 作業中 → 新しい順に並べる。 */
export function rowsOf(live: Live[], desktop: Desktop[], summaries: Map<string, Summary>, now: number): Row[] {
  const byId = new Map<string, Desktop>()

  for (const one of desktop) {
    const known = byId.get(one.cliSessionId)

    if (!known || known.lastActivityAt < one.lastActivityAt) {
      byId.set(one.cliSessionId, one)
    }
  }

  const rows = new Map<string, Row>()

  for (const one of live) {
    const app = one.sessionId ? byId.get(one.sessionId) : undefined

    if (!one.sessionId || app?.isArchived || (one.kind && one.kind !== 'interactive')) {
      continue
    }

    const summary = summaries.get(one.sessionId)
    const isWorking = one.status === 'busy'

    rows.set(one.sessionId, {
      id: one.sessionId,
      localId: app?.sessionId,
      title: app?.title || summary?.title || one.name || 'Untitled',
      folder: folderOf(one.cwd ?? app?.cwd ?? ''),
      isWorking,
      next: isWorking ? undefined : app ? app.needs : lineOf(summary, '次'),
      now: app ? app.detail : lineOf(summary, 'いま'),
      at: Math.max(one.updatedAt ?? 0, app?.lastActivityAt ?? 0),
    })
  }

  for (const app of byId.values()) {
    if (rows.has(app.cliSessionId) || app.isArchived || now - app.lastActivityAt > DAY) {
      continue
    }

    rows.set(app.cliSessionId, {
      id: app.cliSessionId,
      localId: app.sessionId,
      title: app.title || 'Untitled',
      folder: folderOf(app.cwd),
      isWorking: false,
      next: app.needs,
      now: app.detail,
      at: app.lastActivityAt,
    })
  }

  const rank = (row: Row) => (row.next ? 0 : row.isWorking ? 1 : 2)

  return [...rows.values()].sort((a, b) => rank(a) - rank(b) || b.at - a.at)
}

export function ago(at: number, now: number): string {
  const mins = Math.max(0, Math.floor((now - at) / 60000))

  if (!at) {
    return ''
  }

  return mins < 1 ? 'now' : mins < 60 ? `${mins}m` : mins < 1440 ? `${Math.floor(mins / 60)}h` : `${Math.floor(mins / 1440)}d`
}

const HOUR = 60 * 60 * 1000
// Herdr の usage-panel と同じ計算。枠の始めは見込みが大きく振れるので、過ぎた時間に下限を置く
const WINDOWS: Record<string, { label: string; ms: number; floor: number }> = {
  five_hour: { label: '5h', ms: 5 * HOUR, floor: HOUR / 2 },
  seven_day: { label: '7d', ms: 168 * HOUR, floor: 24 * HOUR },
}

export type Pace = { label: string; used: number; projected: number }

export function paceOf(limit: { kind: string; percentUsed: number; resetsAt?: string }, now: number): Pace | null {
  const window = WINDOWS[limit.kind]
  const left = Date.parse(limit.resetsAt ?? '') - now

  if (!window || !(left > 0)) {
    return null
  }

  const elapsed = Math.max(window.floor, window.ms - left)

  return {
    label: window.label,
    used: Math.round(limit.percentUsed),
    projected: Math.round(limit.percentUsed + (limit.percentUsed / elapsed) * left),
  }
}
