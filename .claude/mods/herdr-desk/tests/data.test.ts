import { describe, expect, test, tier } from 'claude-code/testing'

import { compose, repliesOf, splitBlocks } from '../hooks/redpen'
import { ago, lineOf, paceOf, readDesktop, rowsOf } from '../hooks/sessions'
import type { Desktop } from '../hooks/sessions'

tier('user')

const NOW = Date.parse('2026-12-24T09:00:00Z')
const HOUR = 3600000

const app = (id: string, more: Partial<Desktop> = {}): Desktop => ({
  sessionId: `local_${id}`,
  cliSessionId: id,
  title: `app ${id}`,
  cwd: '/w/repo',
  isArchived: false,
  lastActivityAt: NOW - HOUR,
  ...more,
})

describe('rowsOf', () => {
  test('sorts your turn, then working, then the newest', () => {
    const rows = rowsOf(
      [
        { sessionId: 'idle', name: 'idle', status: 'idle', updatedAt: NOW },
        { sessionId: 'busy', name: 'busy', status: 'busy', updatedAt: NOW - HOUR },
        { sessionId: 'turn', name: 'turn', status: 'idle', updatedAt: NOW - 2 * HOUR },
      ],
      [],
      new Map([['turn', { lines: ['いま: 終わった', '次: 決める'] }], ['idle', { lines: ['次: なし'] }]]),
      NOW,
    )

    expect(rows.map(row => row.id)).toEqual(['turn', 'busy', 'idle'])
    expect(rows[0]?.next).toBe('決める')
    expect(rows[0]?.now).toBe('終わった')
    expect(rows[2]?.next).toBeUndefined()
  })

  test('a working session is not your turn, even with an old request on record', () => {
    const [row] = rowsOf([{ sessionId: 'a', status: 'busy' }], [app('a', { needs: 'check it' })], new Map(), NOW)

    expect(row?.isWorking).toBe(true)
    expect(row?.next).toBeUndefined()
  })

  test('keeps closed desktop sessions of the last day, and drops archived and old ones', () => {
    const rows = rowsOf(
      [{ sessionId: 'gone', status: 'idle' }],
      [app('a'), app('old', { lastActivityAt: NOW - 25 * HOUR }), app('gone', { isArchived: true })],
      new Map(),
      NOW,
    )

    expect(rows.map(row => row.id)).toEqual(['a'])
    expect(rows[0]?.localId).toBe('local_a')
  })

  test('a worktree shows its repository name', () => {
    const [row] = rowsOf([{ sessionId: 'a', cwd: '/w/dotfiles/.claude/worktrees/x' }], [], new Map(), NOW)

    expect(row?.folder).toBe('dotfiles')
  })
})

test('a desktop record gives what it asks of you, and a broken one gives nothing', () => {
  const text = JSON.stringify({
    sessionId: 'local_a',
    cliSessionId: 'a',
    title: 'T',
    postTurnSummary: { status_detail: 'done', needs_action: 'look' },
  })

  expect(readDesktop(text)?.needs).toBe('look')
  expect(readDesktop('{"sessionId":')).toBeNull()
  expect(readDesktop('{}')).toBeNull()
})

test('ago and lineOf', () => {
  expect([ago(NOW, NOW), ago(NOW - 5 * 60000, NOW), ago(NOW - 3 * HOUR, NOW), ago(NOW - 49 * HOUR, NOW)]).toEqual(['now', '5m', '3h', '2d'])
  expect(lineOf({ lines: ['次: なし。'] }, '次')).toBeUndefined()
})

test('the usage pace is the one usage-panel shows in Herdr', () => {
  const resetsAt = new Date(NOW + 84 * HOUR).toISOString()

  // 半分過ぎて 33% なら、このペースで 66%
  expect(paceOf({ kind: 'seven_day', percentUsed: 33, resetsAt }, NOW)).toEqual({ label: '7d', used: 33, projected: 66 })
  expect(paceOf({ kind: 'seven_day', percentUsed: 33 }, NOW)).toBeNull()
  expect(paceOf({ kind: 'spend_limit', percentUsed: 33, resetsAt }, NOW)).toBeNull()
})

describe('redpen', () => {
  test('splits at blank lines, headings and list items, and keeps code and tables whole', () => {
    expect(splitBlocks('# A\ntext\nmore\n\n- one\n- two\n```js\na\n\nb\n```\n| x |\n| - |\nend')).toEqual([
      '# A',
      'text\nmore',
      '- one',
      '- two',
      '```js\na\n\nb\n```',
      '| x |\n| - |',
      'end',
    ])
  })

  test('composes comments in the order of the conversation, each under its quote', () => {
    const replies = repliesOf([
      { role: 'assistant', text: 'first', uuid: 'a' },
      { role: 'user', text: 'hm', uuid: 'u' },
      { role: 'assistant', text: 'second', uuid: 'b' },
      { role: 'assistant', text: '', uuid: 'tool' },
    ])

    expect(replies.map(reply => reply.id)).toEqual(['b', 'a'])
    expect(compose(replies, { 'b:0': 'two ', 'a:0': 'one', 'gone:0': 'x' }).split('\n\n').slice(1)).toEqual(['> first\none', '> second\ntwo'])
    expect(compose(replies, { 'b:0': ' ' })).toBe('')
  })
})
