/** Overview の 1 行。Herdr（端末）とデスクトップのどちらのセッションも同じ形にする。 */
export type Row = {
  /** Claude Code のセッション ID */
  id: string
  /** デスクトップアプリが付ける ID（`local_…`）。端末のセッションには無い */
  localId?: string
  title: string
  folder: string
  isWorking: boolean
  /** 人が決めること・やること。あれば「あなたの番」 */
  next?: string
  /** どこまで進んだか */
  now?: string
  /** 最後に動いた時刻（ms） */
  at: number
}

export type Draft = { key: string; text: string }

declare module 'claude-code' {
  interface PluginState {
    'herdr-desk': {
      rows: Shaped<Row[]>
      comments: Shaped<Record<string, string>>
      draft: Shaped<Draft | null>
      selected: string | null
      depth: number
    }
  }
}
