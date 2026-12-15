import { createRoot } from 'react-dom/client'
import { App as Bridge } from '@modelcontextprotocol/ext-apps'
import type { Action, Result } from '../contract'
import App from './App'
type Packet = { searchId: string; result: Result }
const root = createRoot(document.getElementById('root')!)
const bridge = window.parent === window ? undefined : new Bridge({ name: 'Home Scout', version: '1.0.0' }, {})
let packet: Packet | undefined
let expanded = false
let error = ''
const theme = matchMedia('(prefers-color-scheme: dark)')
function appearance() {
  const ctx = bridge?.getHostContext()
  const currentTheme = ctx?.theme ?? (theme.matches ? 'dark' : 'light')
  if (document.documentElement.dataset.theme !== currentTheme)
    document.documentElement.dataset.theme = currentTheme
  if (ctx?.displayMode) expanded = ctx.displayMode === 'fullscreen'
  render()
}
function render() {
  root.render(
    <>
      {error && (
        <div role="alert" style={{ padding: 12, font: '14px system-ui' }}>
          {error}{' '}
          <button
            onClick={() => {
              if (error.includes('expired')) {
                const previous = packet?.result.state
                packet = undefined
                send({
                  type: 'refine',
                  criteria: previous?.base,
                  preferences: previous?.preferences,
                  resumeSaved: previous?.saved,
                })
              } else send({ type: 'results' })
            }}
          >
            {error.includes('expired') ? 'Restart with filters and available saves' : 'Refresh'}
          </button>
        </div>
      )}
      {packet ? (
        <App result={packet.result} send={send} fullscreen={expanded} expand={expand} />
      ) : (
        !error && <p style={{ padding: 16, font: '15px system-ui' }}>Finding homes…</p>
      )}
    </>,
  )
}
async function expand() {
  try {
    expanded = bridge
      ? (await bridge.requestDisplayMode({ mode: expanded ? 'inline' : 'fullscreen' })).mode === 'fullscreen'
      : !expanded
    render()
  } catch {
    error = 'Expanded view is unavailable in this host.'
    render()
  }
}
function receive(data: unknown) {
  const next = data as Packet
  if (!next?.result?.state || !Array.isArray(next.result.matches)) throw Error('No search result received.')
  if (next.searchId === packet?.searchId && next.result.state.revision < packet.result.state.revision)
    return false
  packet = next
  error = ''
  render()
  return true
}
let queue = Promise.resolve()
function send(action: Action) {
  queue = queue
    .then(async () => {
      const args = {
        ...action,
        ...(packet ? { searchId: packet.searchId, revision: packet.result.state.revision } : {}),
      }
      if (bridge) {
        const response = await bridge.callServerTool({ name: 'home_search', arguments: args })
        if (response.isError)
          throw Error(
            response.content[0]?.type === 'text' ? response.content[0].text : 'Could not update search.',
          )
        if (!receive(response._meta?.packet)) return
        await bridge
          .updateModelContext({ structuredContent: response.structuredContent as Record<string, unknown> })
          .catch(() => {
            error = 'Chat context unavailable. Refer to the home by address.'
            render()
          })
      } else {
        const response = await fetch('/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(args),
        })
        const data = await response.json()
        if (!response.ok) throw Error(data.error)
        receive(data)
      }
    })
    .catch((err) => {
      error = err.message
      render()
    })
}
theme.addEventListener('change', appearance)
appearance()
if (bridge) {
  bridge.ontoolresult = (response) => {
    try {
      receive(response._meta?.packet)
    } catch {
      error = 'Unable to open results.'
      render()
    }
  }
  bridge.onhostcontextchanged = appearance
  bridge
    .connect()
    .then(appearance)
    .catch(() => {
      error = 'Unable to connect to ChatGPT.'
      render()
    })
} else send({ type: 'results' })
