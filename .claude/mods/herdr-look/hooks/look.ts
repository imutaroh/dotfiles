import type { ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'

// 色の元は .config/herdr-app/layouts/mine.json（背景・面・枠線）と .config/ghostty/config（文字色）
export const SCENE = 'herdr-slate'
export const GRADIENT = { top: '#6f7689', bottom: '#1c1e24' } as const

export const TEXT = '#c9d1d9'
export const TOOL_TEXT = '#b7bec8'
export const USER_CARD = '#2c313a'
export const ASSISTANT_CARD = '#1b1e24'
export const TOOL_CARD = '#15171d'
export const PANEL = { tint: '#15171d', opacity: 0.75, blur: 16 } as const

export const ANCHORS = {
  'surface-0': '#15171d',
  'surface-1': '#1b1e24',
  'surface-2': '#21252b',
  'surface-3': '#24272e',
  // カードの文字より少し明るい。TEXT のままだと、アプリの境界線やスイッチの明暗差が 29 か所で基準に届かない
  'text-primary': '#e6edf3',
  'text-secondary': '#b7bec8',
  'text-muted': '#a3abb6',
} as const

export const { theme, problems } = makeColors({
  label: 'Herdr look',
  only: 'dark',
  // GitHub Dark（Ghostty のテーマ）の色
  roles: { accent: '#58a6ff', danger: '#f85149', success: '#3fb950', warning: '#d29922', pro: '#bc8cff' },
  dark: { gray: { anchors: ANCHORS } },
})

// どの画面の大きさでも上端と下端の色が切れないよう、縦横比を保たずに引き伸ばす
export const BACKDROP_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><defs><linearGradient id="slate" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${GRADIENT.top}"/><stop offset="1" stop-color="${GRADIENT.bottom}"/></linearGradient></defs><rect width="100" height="100" fill="url(#slate)"/></svg>`

/** 背景と配色だけ。`style` を受け取らない v2.1.329 より前の版でも通る。 */
export const BASE: ThemeSetArgs = {
  backdrop: { scene: SCENE, glass: PANEL },
  overrideColorScheme: 'dark',
  colors: theme,
}

// 背景の上では、不透明な面が下に無い文字色は無視される。色は必ず backgroundColor と組で書く
export const LOOK: ThemeSetArgs = {
  ...BASE,
  style: {
    Text: { fontFamily: ['code'], fontSize: 14, lineHeight: 23 },
    UserMessage: {
      color: TEXT,
      backgroundColor: USER_CARD,
      borderColor: '#ffffff26',
      borderWidth: 1,
      radius: 16,
      paddingX: 16,
      paddingY: 12,
    },
    AssistantMessage: {
      color: TEXT,
      backgroundColor: ASSISTANT_CARD,
      borderColor: '#ffffff1f',
      borderWidth: 1,
      radius: 16,
      paddingX: 16,
      paddingY: 12,
    },
    ToolUse: {
      color: TOOL_TEXT,
      backgroundColor: TOOL_CARD,
      borderColor: '#ffffff14',
      borderWidth: 1,
      radius: 12,
      paddingX: 12,
      paddingY: 4,
    },
  },
}
