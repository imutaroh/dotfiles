import type { On, ThemeSetArgs } from 'claude-code'
import { describe, expect, test, tier } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import {
  ANCHORS,
  ASSISTANT_CARD,
  BACKDROP_SVG,
  BASE,
  GRADIENT,
  LOOK,
  PANEL,
  problems,
  SCENE,
  TEXT,
  TOOL_CARD,
  TOOL_TEXT,
  USER_CARD,
} from '../hooks/look'

tier('user')

function channels(hex: string): number[] {
  return [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16))
}

function luminance(rgb: number[]): number {
  const [r = 0, g = 0, b = 0] = rgb.map(value => {
    const c = value / 255

    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })

  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: number[], b: number[]): number {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y)

  return (high + 0.05) / (low + 0.05)
}

/** The engine beneath the mod; `refuses` throws on the sets it names. */
function world(on: On, refuses: (args: ThemeSetArgs) => boolean = () => false) {
  const sets: ThemeSetArgs[] = []
  const logs: string[] = []
  const calls = { clear: 0 }

  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('command.register', ($, e) => ({ value: { command: e.name } }))

  on('theme.set', ($, e) => {
    sets.push(e)

    if (refuses(e)) {
      throw new Error('refused')
    }

    return { value: { isDrawn: true as const, requestId: 'backdrop' } }
  })

  on('theme.clear', () => {
    calls.clear += 1

    return { value: { isDrawn: false as const, reason: 'cleared' } }
  })

  on('ui.log', ($, e) => {
    logs.push(e.text)

    return { value: undefined }
  })

  return { sets, logs, calls }
}

function start($: Engine, surface: 'terminal' | 'desktop' = 'desktop') {
  return $.session.start({ surface, isInteractive: true, cwd: '/work' })
}

function backdrop(plugin: string) {
  return {
    plugin: 'herdr-look',
    component: 'Backdrop',
    requestId: 'backdrop',
    props: { scene: SCENE, plugin, glass: PANEL, overrideColorScheme: 'dark' },
  } as const
}

describe('look', () => {
  // The other lines are under the design system's own bar and still paint.
  test('Desktop paints the colors', () => {
    expect(problems.filter(line => line.startsWith("Desktop won't paint"))).toEqual([])
    expect(problems.length).toBeLessThan(7)
  })

  test('words are 4.5:1 or better on their cards and panels', () => {
    const top = channels(GRADIENT.top)
    // The lightest a frosted panel gets: over the top of the gradient.
    const panel = channels(PANEL.tint).map((c, i) => c * PANEL.opacity + (top[i] ?? 0) * (1 - PANEL.opacity))
    const pairs: [string, number[]][] = [
      [TEXT, channels(USER_CARD)],
      [TEXT, channels(ASSISTANT_CARD)],
      [TOOL_TEXT, channels(TOOL_CARD)],
      [ANCHORS['text-muted'], channels(ANCHORS['surface-3'])],
      [ANCHORS['text-muted'], panel],
    ]

    for (const [text, ground] of pairs) {
      expect(contrast(channels(text), ground)).toBeGreaterThan(4.5)
    }
  })
})

describe('register', () => {
  test('a session starts with the whole look in one set', async ($, on) => {
    const { sets, logs } = world(on)

    expect(await start($)).toEqual({ cwd: '/work' })
    expect(sets).toEqual([LOOK])
    expect(logs).toEqual([])
  })

  test('a build without style gets the look without it', async ($, on) => {
    const { sets, logs } = world(on, args => args.style !== undefined)

    await start($)

    expect(sets).toEqual([LOOK, BASE])
    expect(logs.length).toBe(1)
  })

  test('a terminal session starts even when every set is refused', async ($, on) => {
    const { logs } = world(on, () => true)

    expect(await start($, 'terminal')).toEqual({ cwd: '/work' })
    expect(logs.length).toBe(2)
  })

  test('/plain clears the theme', async ($, on) => {
    const { calls } = world(on)

    await start($)
    expect(calls.clear).toBe(0)

    await $.command.run({
      command: 'plain',
      args: '',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 100 },
    })
    expect(calls.clear).toBe(1)
  })

  test('desktop and mobile draw the gradient', async $ => {
    for (const surface of ['desktop', 'mobile'] as const) {
      const ui = await $.ui.mount({ ...backdrop('herdr-look'), surface })

      expect((await ui.find({ type: 'Svg' }))?.props.source).toBe(BACKDROP_SVG)
      await ui.unmount()
    }
  })

  test("another mod's scene is left alone", async $ => {
    const ui = await $.ui.mount({ ...backdrop('another-mod'), surface: 'desktop' })

    expect(await ui.find({ type: 'Svg' })).toBeUndefined()
    await ui.unmount()
  })
})
