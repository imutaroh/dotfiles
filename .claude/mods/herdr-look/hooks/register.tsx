import type { Register } from 'claude-code'

import { BACKDROP_SVG, BASE, LOOK, SCENE } from './look'

export const COMMAND_NAME = 'plain'

/**
 * Sets the Herdr look when a session starts and draws its gradient; `/plain`
 * goes back to the app's own look. The terminal draws none of it.
 *
 * @param on the engine's registrar
 */
export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    try {
      await $.theme.set(LOOK)
    } catch (error) {
      $.ui.log(`look not set, trying again without style: ${String(error)}`)

      try {
        await $.theme.set(BASE)
      } catch (baseError) {
        $.ui.log(`look not set: ${String(baseError)}`)
      }
    }

    try {
      await $.command.register({
        name: COMMAND_NAME,
        description: 'Put the app\'s own look back for this session (desktop app)',
      })
    } catch (error) {
      $.ui.log(`/${COMMAND_NAME} was not registered: ${String(error)}`)
    }

    return next(e)
  })

  on('command.run', { command: COMMAND_NAME }, async $ => {
    await $.theme.clear()

    return { text: '元の見た目に戻しました。新しいセッションではまた Herdr 風になります。' }
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    const isDrawable = e.surface === 'desktop' || e.surface === 'mobile'

    if (!isDrawable || e.props.plugin !== $.plugin.name || e.props.scene !== SCENE) {
      return next(e)
    }

    const { Svg } = $.ui.resolve(e)

    return <Svg source={BACKDROP_SVG} alt="Slate gradient" />
  })
}
