import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Row } from '../types'
import { compose, repliesOf } from './redpen'
import type { Reply } from './redpen'
import { ago, paceOf, parse, readDesktop, rowsOf } from './sessions'
import type { Desktop, Live, Summary } from './sessions'

export const OVERVIEW = 'overview'
export const REDPEN = 'redpen'

const POLL_MS = 10_000
const MESSAGES = 200

const rows = atom({ plugin: 'herdr-desk', key: 'rows' } as const, [], { shape: 'rows-1' })
const comments = atom({ plugin: 'herdr-desk', key: 'comments' } as const, {}, { shape: 'comments-1' })
// 打っている途中の文。描画では読まない（読むと 1 文字ごとに描き直し、日本語の変換が切れる）
const draft = atom({ plugin: 'herdr-desk', key: 'draft' } as const, null, { shape: 'draft-1' })
const selected = atom({ plugin: 'herdr-desk', key: 'selected' } as const, null)
const depth = atom({ plugin: 'herdr-desk', key: 'depth' } as const, 1)

// デスクトップの記録は 1 本 100 KB ほどあるので、変わったものだけ読み直す
const records = new Map<string, { mtimeMs: number; record: Desktop | null }>()

async function list($: EngineInterface, folder: string) {
  try {
    return await $.fs.list(folder)
  } catch {
    return []
  }
}

async function readJson<T>($: EngineInterface, path: string): Promise<T | null> {
  try {
    return parse<T>(await $.fs.read(path))
  } catch {
    return null
  }
}

async function readRecords($: EngineInterface, home: string): Promise<Desktop[]> {
  const root = `${home}/Library/Application Support/Claude/claude-code-sessions`
  const found: Desktop[] = []

  for (const account of await list($, root)) {
    for (const org of await list($, `${root}/${account.name}`)) {
      const folder = `${root}/${account.name}/${org.name}`

      for (const file of await list($, folder)) {
        if (file.kind !== 'file' || !/^local_.*\.json$/.test(file.name)) {
          continue
        }

        const path = `${folder}/${file.name}`
        let known = records.get(path)

        if (known?.mtimeMs !== file.mtimeMs) {
          try {
            known = { mtimeMs: file.mtimeMs, record: readDesktop(await $.fs.read(path)) }
            records.set(path, known)
          } catch {
            // 書き換え中や、読む前に消えたファイル。前に読んだ分があればそれを使う
          }
        }

        if (known?.record) {
          found.push(known.record)
        }
      }
    }
  }

  return found
}

export async function refresh($: EngineInterface): Promise<void> {
  const home = await $.env.get('HOME')

  if (!home) {
    return
  }

  const live: Live[] = []
  const summaries = new Map<string, Summary>()
  // デスクトップのセッションには要約のファイルが無い。無いものを読みに行かない
  const folder = `${home}/.claude/state/session-summary`
  const made = new Set((await list($, folder)).map(file => file.name))

  for (const file of await list($, `${home}/.claude/sessions`)) {
    const one = file.name.endsWith('.json') ? await readJson<Live>($, `${home}/.claude/sessions/${file.name}`) : null

    if (one?.sessionId) {
      live.push(one)
      const name = `${one.sessionId}.json`
      const summary = made.has(name) ? await readJson<Summary>($, `${folder}/${name}`) : null

      if (summary) {
        summaries.set(one.sessionId, summary)
      }
    }
  }

  const next = rowsOf(live, await readRecords($, home), summaries, await $.clock.now())

  if (JSON.stringify(next) !== JSON.stringify(await read($, rows))) {
    await update($, rows, () => next)
  }
}

/** 打っている途中の文を、コメントとして確定する。 */
async function commit($: EngineInterface): Promise<Record<string, string>> {
  const typed = await read($, draft)

  if (typed) {
    await update($, comments, all => {
      const { [typed.key]: _, ...rest } = all

      return typed.text.trim() ? { ...rest, [typed.key]: typed.text.trim() } : rest
    })
    await update($, draft, () => null)
  }

  return read($, comments)
}

async function select($: EngineInterface, key: string | null): Promise<void> {
  await commit($)
  await update($, selected, () => key)

  if (key) {
    // 入力欄へ移れない画面では、クリックで入ってもらう
    await $.ui.focus({ requestId: REDPEN, key: `input:${key}` }).catch(() => undefined)
  }
}

async function readReplies($: EngineInterface): Promise<Reply[]> {
  const messages = await $.session.messages({ last: MESSAGES })

  return 'deny' in messages ? [] : repliesOf(messages)
}

async function send($: EngineInterface): Promise<void> {
  const all = await commit($)
  const text = compose(await readReplies($), all)

  if (!text) {
    $.ui.toast('No comments to send yet')

    return
  }

  // 応答中に送ると順番待ちになり、この呼び出しは終わるまで返らない。先に画面を閉じ、送れなかったときだけコメントを戻す
  await update($, comments, () => ({}))
  await update($, selected, () => null)
  await $.ui.close({ id: REDPEN })

  const giveBack = async (reason: string) => {
    await update($, comments, now => ({ ...all, ...now }))
    $.ui.toast(`Redpen did not send: ${reason}. Your comments are kept.`)
  }

  void $.prompt.submit({ text, asUser: true, consent: 'Pressed Send in Redpen' }).then(
    sent => (sent.drop === undefined ? undefined : giveBack(sent.drop)),
    error => giveBack(String(error)),
  )
}

async function open($: EngineInterface, row: Row): Promise<void> {
  const argv = row.localId ? ['/usr/bin/open', `claude://claude.ai/epitaxy/${row.localId}`] : ['/usr/bin/open', '-a', 'Herdr']
  const ran = await $.process.run(argv)

  if (ran.exitCode !== 0) {
    $.ui.toast(`Could not open it: ${ran.stderr.trim()}`)
  }
}

async function show($: EngineInterface, id: typeof OVERVIEW | typeof REDPEN): Promise<void> {
  if (id === REDPEN) {
    // 打ちかけのまま閉じた文も、開き直したときに出す
    await commit($)
  }

  const opened = await $.ui.open({ id, title: id === OVERVIEW ? 'Overview' : 'Redpen' })

  if (!opened.isPlaced) {
    $.ui.log(`${id} was not shown: ${opened.reason}`)
  }
}

/**
 * Overview and Redpen from my Herdr setup, for sessions the desktop app runs.
 * A terminal session registers nothing: Herdr has its own two there.
 *
 * @param on the engine's registrar
 */
export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    if ((await $.env.get('CLAUDE_CODE_ENTRYPOINT')) !== 'claude-desktop') {
      return next(e)
    }

    await $.command.register({ name: OVERVIEW, description: 'Every Claude session on this Mac, and whose turn it is' })
    await $.command.register({ name: REDPEN, description: "Comment on parts of Claude's replies and send them together" })

    const tick = () => refresh($).catch(error => $.ui.log(`overview: ${String(error)}`, { to: 'debug' }))
    void tick()
    $.clock.every(POLL_MS, () => void tick())

    return next(e)
  })

  on('command.run', { command: OVERVIEW }, async $ => {
    await show($, OVERVIEW)

    return { text: 'Overview opened.' }
  })

  on('command.run', { command: REDPEN }, async $ => {
    await show($, REDPEN)

    return { text: 'Redpen opened.' }
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    $.ui.invalidate('ui.render')

    return done
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface !== 'desktop') {
      return next(e)
    }

    const { Box, Button, Text } = $.ui.resolve(e)
    const all = await read($, rows)
    const turns = all.filter(row => row.next).length
    const working = all.filter(row => row.isWorking).length

    return (
      <Box justifyContent="space-between" alignItems="center" gap="md">
        <Box gap="md">
          <Text size="footnote" color={turns > 0 ? 'suggestion' : 'inactive'}>
            {turns} your turn
          </Text>
          <Text size="footnote" color={working > 0 ? 'warning' : 'inactive'}>
            {working} working
          </Text>
        </Box>
        <Box gap="sm">
          <Button key={OVERVIEW} label="Overview" onPress={() => show($, OVERVIEW)} />
          <Button key={REDPEN} label="Redpen" onPress={() => show($, REDPEN)} />
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: OVERVIEW }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const all = await read($, rows)
    const now = await $.clock.now()
    const paces = (await $.session.usage()).rateLimits.flatMap(limit => paceOf(limit, now) ?? [])
    const sections = [
      { title: 'Your turn', color: 'suggestion', items: all.filter(row => row.next) },
      { title: 'Working', color: 'warning', items: all.filter(row => !row.next && row.isWorking) },
      { title: 'Idle', color: 'inactive', items: all.filter(row => !row.next && !row.isWorking) },
    ].filter(section => section.items.length > 0)

    return (
      <Box flexDirection="column" gap="lg">
        {paces.map(pace => (
          <Box alignItems="center" gap="sm">
            <Text dimColor size="footnote">{pace.label}</Text>
            <Box flexGrow={1} height={0.3} backgroundColor="promptBorder">
              <Box
                width={`${Math.min(100, pace.used)}%`}
                height={0.3}
                backgroundColor={pace.projected >= 100 ? 'error' : pace.projected >= 85 ? 'warning' : 'suggestion'}
              />
            </Box>
            <Text size="footnote" tabular>{pace.used}%</Text>
            <Text dimColor size="footnote" tabular>on pace for {pace.projected}%</Text>
          </Box>
        ))}
        {all.length === 0 && <Text dimColor>No Claude sessions found.</Text>}
        {sections.map(section => (
          <Box flexDirection="column" gap="sm">
            <Text color={section.color} weight="semibold" size="footnote">
              {section.title} {section.items.length}
            </Text>
            {section.items.map(row => (
              <Box flexDirection="column" gap="xs" paddingY="xs">
                <Box justifyContent="space-between" alignItems="center" gap="sm">
                  <Box flexDirection="column" flexShrink={1}>
                    <Text weight="semibold" wrap="truncate-end">{row.title}</Text>
                    <Text dimColor size="footnote" wrap="truncate-end">
                      {[row.localId ? 'Desktop' : 'Herdr', row.folder, ago(row.at, now)].filter(Boolean).join(' · ')}
                    </Text>
                  </Box>
                  <Button key={`open:${row.id}`} label={row.localId ? 'Open' : 'Herdr'} onPress={() => open($, row)} />
                </Box>
                {row.next && <Text>Next: {row.next}</Text>}
                {row.now && <Text dimColor>Now: {row.now}</Text>}
              </Box>
            ))}
          </Box>
        ))}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: REDPEN }, async ($, e, next) => {
    if (e.surface !== 'desktop') {
      return next(e)
    }

    const { Box, Button, Input, Markdown, Text } = $.ui.resolve(e)
    const replies = await readReplies($)
    const all = await read($, comments)
    const at = await read($, selected)
    const shown = replies.slice(0, await read($, depth))
    const count = Object.keys(all).length

    return (
      <Box flexDirection="column" gap="md">
        <Box justifyContent="space-between" alignItems="center" gap="sm">
          <Text dimColor size="footnote">Enter keeps a comment. Send puts them all in one message.</Text>
          <Button key="send" variant="primary" label={count > 0 ? `Send ${count}` : 'Send'} onPress={() => send($)} />
        </Box>
        {replies.length === 0 && <Text dimColor>No reply yet.</Text>}
        {shown.map((reply, i) => (
          <Box flexDirection="column" gap="sm">
            <Text dimColor size="footnote">{i === 0 ? 'Latest reply' : `${i} before`}</Text>
            {reply.blocks.map(block => (
              <Box flexDirection="column" gap="xs">
                <Box justifyContent="space-between" alignItems="flex-start" gap="sm">
                  <Box flexShrink={1} flexGrow={1}>
                    <Markdown text={block.text} />
                  </Box>
                  <Button
                    key={`pick:${block.key}`}
                    label={at === block.key ? 'Done' : all[block.key] ? 'Edit' : 'Comment'}
                    onPress={() => select($, at === block.key ? null : block.key)}
                  />
                </Box>
                {at === block.key ? (
                  <Input
                    key={`input:${block.key}`}
                    rows={2}
                    autoFocus
                    placeholder="Comment on this part"
                    submitLabel="keep"
                    value={all[block.key] ?? ''}
                    onInput={text => void update($, draft, () => ({ key: block.key, text }))}
                    onSubmit={async text => {
                      await update($, draft, () => ({ key: block.key, text }))
                      await select($, null)
                    }}
                  />
                ) : (
                  all[block.key] && <Text color="suggestion">{all[block.key]}</Text>
                )}
              </Box>
            ))}
          </Box>
        ))}
        {replies.length > shown.length && (
          <Button key="older" label="Show an older reply" onPress={() => update($, depth, n => n + 1)} />
        )}
      </Box>
    )
  })
}
