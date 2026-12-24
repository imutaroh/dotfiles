import type { On } from 'claude-code'
import { describe, expect, mock, test, tier } from 'claude-code/testing'

tier('user')

const NOW = Date.parse('2026-12-24T09:00:00Z')
const APP = '/h/Library/Application Support/Claude/claude-code-sessions'

const FILES: Record<string, string> = {
  '/h/.claude/sessions/1.json': JSON.stringify({ sessionId: 'cli', name: 'Terminal work', cwd: '/w/pomo', status: 'busy', updatedAt: NOW }),
  '/h/.claude/sessions/2.json': JSON.stringify({ sessionId: 'desk', name: 'x', cwd: '/w/dotfiles', status: 'idle', updatedAt: NOW }),
  [`${APP}/acc/org/local_1.json`]: JSON.stringify({
    sessionId: 'local_1',
    cliSessionId: 'desk',
    title: 'Desktop work',
    cwd: '/w/dotfiles',
    lastActivityAt: NOW,
    postTurnSummary: { status_detail: 'It is built', needs_action: 'Look at it' },
  }),
}

function world(on: On, entrypoint = 'claude-desktop') {
  const seen = { commands: [] as string[], opened: [] as string[], ran: [] as (readonly string[])[], sent: [] as string[], closed: [] as string[] }

  mock.clock(on, { now: NOW })
  mock.env(on, { HOME: '/h', CLAUDE_CODE_ENTRYPOINT: entrypoint })
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('command.register', ($, e) => {
    seen.commands.push(e.name)

    return { value: { command: e.name } }
  })
  on('fs.list', ($, e) => {
    const folder = `${e.path}/`
    const names = new Set(Object.keys(FILES).filter(path => path.startsWith(folder)).map(path => path.slice(folder.length).split('/')[0] ?? ''))

    return {
      value: [...names].map(name => ({ name, kind: name.endsWith('.json') ? ('file' as const) : ('dir' as const), size: 1, mtimeMs: 1, isLink: false })),
    }
  })
  on('fs.read', ($, e) => {
    const text = FILES[e.path]

    if (text === undefined) {
      throw new Error('ENOENT')
    }

    return { value: text }
  })
  on('session.usage', () => ({
    value: { startedAt: 0, context: {} as never, rateLimits: [{ kind: 'seven_day', percentUsed: 33, resetsAt: new Date(NOW + 84 * 3600000).toISOString() }] },
  }))
  on('session.messages', () => ({ value: [{ role: 'assistant' as const, text: 'one\n\ntwo', toolUses: [], uuid: 'm' }] }))
  on('ui.open', ($, e) => {
    seen.opened.push(e.id)

    return { value: { isPlaced: true as const } }
  })
  on('ui.close', ($, e) => {
    seen.closed.push(e.id)

    return { value: undefined }
  })
  on('ui.focus', () => ({}))
  on('process.run', ($, e) => {
    seen.ran.push(e.argv)

    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('prompt.submit', ($, e) => {
    seen.sent.push(e.text)

    return { text: e.text }
  })

  return seen
}

const start = { surface: 'desktop', isInteractive: true, cwd: '/work' } as const
const pane = (id: string) =>
  ({
    plugin: 'herdr-desk',
    component: 'Pane',
    requestId: id,
    surface: 'desktop',
    props: { title: id, isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  }) as const

describe('register', () => {
  test('a terminal session gets nothing', async ($, on) => {
    const seen = world(on, 'cli')

    await $.session.start({ ...start, surface: 'terminal' })
    expect(seen.commands).toEqual([])
  })

  test('Overview lists both kinds of session and opens the one pressed', async ($, on) => {
    const seen = world(on)

    await $.session.start(start)
    expect(seen.commands).toEqual(['overview', 'redpen'])

    const ui = await $.ui.mount(pane('overview'))

    await ui.find({ type: 'Text', text: /Next: Look at it/ })
    expect(await ui.find({ type: 'Text', text: /Terminal work/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /on pace for 66%/ })).toBeDefined()
    await ui.press({ key: 'open:desk' })
    await ui.press({ key: 'open:cli' })
    expect(seen.ran).toEqual([
      ['/usr/bin/open', 'claude://claude.ai/epitaxy/local_1'],
      ['/usr/bin/open', '-a', 'Herdr'],
    ])
    await ui.unmount()
  })

  test('the row above the prompt counts and opens both panes, on the desktop only', async ($, on) => {
    const seen = world(on)
    const band = {
      plugin: 'herdr-desk',
      component: 'AbovePrompt',
      requestId: 'above-prompt',
      props: { bodyColumns: 100, hasSurvey: false, isCollapsed: false, isFocused: false, isWorking: false, scroll: { offset: 0, bodyRows: 4 }, view: {} },
    } as const

    await $.session.start(start)
    const ui = await $.ui.mount({ ...band, surface: 'desktop' } as never)

    expect(await ui.find({ type: 'Text', text: /1 your turn/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /1 working/ })).toBeDefined()
    await ui.press({ key: 'overview' })
    await ui.press({ key: 'redpen' })
    expect(seen.opened).toEqual(['overview', 'redpen'])
    await ui.unmount()

    const terminal = await $.ui.mount({ ...band, surface: 'terminal' } as never)
    expect(await terminal.find({ key: 'overview' })).toBeUndefined()
    await terminal.unmount()
  })

  test('Redpen sends what was kept and what is still being typed, then forgets it', async ($, on) => {
    const seen = world(on)

    await $.session.start(start)
    const ui = await $.ui.mount(pane('redpen'))

    await ui.press({ key: 'pick:m:0' })
    await ui.input({ key: 'input:m:0', text: 'first' })
    await ui.press({ key: 'pick:m:1' })
    await ui.input({ key: 'input:m:1', text: 'second' })
    await ui.press({ key: 'send' })

    expect(seen.sent.length).toBe(1)
    expect(seen.sent[0]).toContain('> one\nfirst\n\n> two\nsecond')
    expect(seen.closed).toEqual(['redpen'])

    await ui.press({ key: 'send' }).catch(() => undefined)
    expect(seen.sent.length).toBe(1)
    await ui.unmount()
  })
})
