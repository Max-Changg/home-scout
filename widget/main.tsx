import { coveragePrefix, normalizeProximity } from '../search/destinations'
import { createRoot } from 'react-dom/client'
import { App as Bridge } from '@modelcontextprotocol/ext-apps'
import type { Action, Gallery, Result } from '../contract'
import App, { ListingPhotos } from './App'
import { update } from '../search/index'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { QuestionCard } from './guided/QuestionCard'
type Packet = {
  searchId: string
  result: Result
  resynced?: boolean
  offerLink?: boolean
  openDashboard?: boolean
}
const root = createRoot(document.getElementById('root')!)
const bridge = window.parent === window ? undefined : new Bridge({ name: 'Home Scout', version: '1.0.0' }, {})
let packet: Packet | undefined
// Keep list pages local. The map and ChatGPT context still use the server's current window.
let loaded: Result['matches'] = []
let listKey = ''
let photoCard: { address: string; gallery: Gallery } | undefined
let expanded = !bridge && new URLSearchParams(location.search).has('dashboard')
let panel = false
let card = false
let inlineDashboard = false
let error = ''
let notice = ''
const pending: Action[] = []
let sendingPrompt = false
const theme = matchMedia('(prefers-color-scheme: dark)')
async function loadView(id: string) {
  if (!bridge) {
    const response = await fetch('/street-view?id=' + encodeURIComponent(id), { method: 'POST' })
    return response.json()
  }
  const response = await bridge.callServerTool({ name: 'home_street_view', arguments: { id } })
  return response._meta?.view
}

function appearance() {
  const ctx = bridge?.getHostContext()
  const currentTheme = ctx?.theme ?? (theme.matches ? 'dark' : 'light')
  if (document.documentElement.dataset.theme !== currentTheme)
    document.documentElement.dataset.theme = currentTheme
  if (ctx?.displayMode) expanded = ctx.displayMode === 'fullscreen'
  if (expanded) inlineDashboard = false
  render()
}
// Suggested prompts are only sent after a click. Refresh this card’s context
// first, since the dashboard may have moved on to another home or revision.
async function sendPrompt(text: string, synced = false, ids?: string[]) {
  if (!bridge || !packet || sendingPrompt || pending.length) return false
  sendingPrompt = true
  notice = ''
  render()
  try {
    if (!synced) {
      const response = await bridge.callServerTool({
        name: 'home_search',
        arguments: ids
          ? {
              type: 'compare',
              searchId: packet.searchId,
              revision: packet.result.state.revision,
              scope: 'choose',
              ids,
            }
          : { type: 'sync', searchId: packet.searchId },
      })
      if (response.isError) throw Error('Search unavailable')
      await bridge.updateModelContext({
        structuredContent: response.structuredContent as Record<string, unknown>,
        ...(ids && { content: response.content.filter((item) => item.type === 'text') }),
      })
    }
    const result = await bridge.sendMessage({ role: 'user', content: [{ type: 'text', text }] })
    if (ids && !result.isError) notice = 'Comparison sent to chat.'
    return !result.isError
  } catch {
    // Some hosts decline follow-up messages from an app.
    return false
  } finally {
    sendingPrompt = false
    render()
  }
}

async function promptChat(text: string, synced = false, ids?: string[]) {
  if (await sendPrompt(text, synced, ids)) return true
  notice = 'Ask in chat instead — “' + text + '”'
  render()
  return false
}

function ChatCard({ result }: { result: Result }) {
  const starting = result.question?.key.startsWith('intro:')
  const ready = packet?.openDashboard
  const prompts = [
    ['Open dashboard', 'Open the Home Scout dashboard for this search.'],
    result.selected
      ? ['Compare sales', 'Show comparable sales for the active home.']
      : result.confirmed
        ? ['Price range', 'What is the typical price range for these matches?']
        : ['Find more matches', 'Which single change would add the most verified matches?'],
  ]
  if (result.open.length > 1) prompts.push(['Compare open homes', 'Compare my open homes.'])
  else if (result.saved.length > 1) prompts.push(['Compare saved homes', 'Compare my saved homes.'])
  return (
    <div className="scout chat-card">
      {pending.length || sendingPrompt ? (
        <div role="status" className="quick-progress">
          {sendingPrompt
            ? 'Sending to chat…'
            : pending[0].skip && !pending[0].criteria
              ? 'Updating your answers…'
              : pending[0].criteria?.excludeTypes?.includes('Condo')
                ? 'Excluding condos…'
                : 'Updating matches…'}
        </div>
      ) : null}
      <div hidden={!!pending.length || sendingPrompt}>
        <QuestionCard
          result={result}
          question={ready ? undefined : result.question}
          send={send}
          promptChat={promptChat}
        />
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        {starting && packet?.offerLink && (
          <Button
            size="md"
            color="primary"
            variant="outline"
            disabled={!!pending.length || sendingPrompt}
            onClick={() =>
              void promptChat(
                'Connect Home Scout to check for saved filters for this search. Ask before applying any.',
              )
            }
          >
            Connect to check saved filters
          </Button>
        )}
        {starting ? (
          <Button
            size="md"
            color="primary"
            variant="ghost"
            disabled={!!pending.length || sendingPrompt}
            onClick={() => send({ type: 'refine', skip: 'intro:show' })}
          >
            Show homes now
          </Button>
        ) : (
          (ready ? prompts.slice(0, 1) : prompts).map(([label, text]) => (
            <Button
              key={label}
              disabled={!!pending.length || sendingPrompt}
              color="secondary"
              variant="outline"
              size="sm"
              onClick={() => void promptChat(text)}
            >
              {label}
            </Button>
          ))
        )}
      </div>
    </div>
  )
}
// Use the same transitions as the server for facts already in this page.
function preview(current: Result, action: Action): Result {
  if (action.type === 'refine' && action.remove?.length) {
    const state = update(current.state, action)
    return { ...current, state, criteria: state.base }
  }
  if (!['saved', 'results', 'select', 'open', 'close', 'save', 'unsave'].includes(action.type))
    return current
  const byId = new Map(
    [
      ...(current.mapExtras ?? []),
      ...current.matches,
      ...current.saved,
      ...current.open,
    ].map((m) => [m.home.id, m]),
  )
  if (current.selected) byId.set(current.selected.home.id, current.selected)
  if (action.id && !byId.has(action.id)) return current
  if (action.type === 'close' && !current.state.open.includes(action.id!)) return current
  const state = update(current.state, action)
  const resolve = (ids: string[]) => ids.flatMap((id) => byId.get(id) ?? [])
  const open = resolve(state.open)
  const saved = resolve(state.saved)
  const selected = state.selected ? byId.get(state.selected) : undefined
  return {
    ...current,
    state,
    open,
    saved,
    selected,
    ...(state.selected !== current.state.selected ? { comps: undefined, checklist: undefined } : {}),
  }
}

function render() {
  if (photoCard) {
    root.render(
      <section className="scout photo-card" aria-label="Listing photos">
        <h2>{photoCard.address}</h2>
        <ListingPhotos gallery={photoCard.gallery} />
      </section>,
    )
    return
  }
  const visible = packet && !card ? pending.reduce(preview, packet.result) : packet?.result
  root.render(
    <>
      {!!pending.length && !card && (
        <div role="status" className="scout-progress">
          {pending.at(-1)?.type === 'refine' ? 'Updating matches…' : 'Syncing…'}
        </div>
      )}
      {notice && (
        <div role="status" style={{ padding: 10, font: '14px system-ui' }}>
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" style={{ padding: 12, font: '14px system-ui' }}>
          {error}{' '}
          <button
            onClick={() => {
              if (error.includes('expired')) {
                const previous = packet?.result.state
                send({
                  type: 'refine',
                  criteria: previous?.base,
                  preferences: previous?.preferences,
                  resumeSaved: previous?.saved,
                })
              } else send({ type: 'sync' })
            }}
          >
            {error.includes('expired') ? 'Restart with filters and available saves' : 'Refresh'}
          </button>
        </div>
      )}
      {packet && card ? (
        <ChatCard key={packet.searchId} result={packet.result} />
      ) : packet ? (
        <App
          key={packet.searchId}
          searchId={packet.searchId}
          result={visible!}
          loaded={loaded}
          busy={!!pending.length}
          autoLoad={!error && !notice}
          send={send}
          panel={panel}
          fullscreen={panel || expanded || inlineDashboard}
          loadView={loadView}
          compareInChat={sendingPrompt || pending.length ? undefined : (text, ids) => promptChat(text, false, ids)}
          promptChat={sendingPrompt || pending.length ? undefined : sendPrompt}
          expand={expand}
        />
      ) : (
        !error && !notice && <p style={{ padding: 16, font: '15px system-ui' }}>Finding homes…</p>
      )}
    </>,
  )
}
async function expand() {
  // Some hosts decline fullscreen. Keep the same dashboard accessible inside the card.
  if (inlineDashboard) inlineDashboard = false
  else if (!bridge) expanded = !expanded
  else {
    const opening = !expanded
    try {
      expanded =
        (await bridge.requestDisplayMode({ mode: opening ? 'fullscreen' : 'inline' })).mode === 'fullscreen'
      inlineDashboard = opening && !expanded
    } catch {
      inlineDashboard = opening
      if (!opening) expanded = false
    }
  }
  render()
}
function receive(data: unknown) {
  const next = data as Packet
  if (!next?.result?.state || !Array.isArray(next.result.matches)) throw Error('No search result received.')
  if (next.searchId === packet?.searchId && next.result.state.revision < packet.result.state.revision)
    return false
  // ChatGPT can replay a packet created before nearby filters were deduplicated.
  next.result.criteria = normalizeProximity(next.result.criteria)
  next.result.state.preferences = normalizeProximity(next.result.state.preferences)
  const memory = next.result.question?.memory
  if (memory) memory.filters = normalizeProximity(memory.filters)
  const { criteria, state, matches, offset = 0, total } = next.result
  const key = JSON.stringify([next.searchId, criteria, state.preferences, total])
  const start = (loaded[0]?.number ?? 1) - 1
  const page = matches.slice(0, Math.min(12, (total ?? matches.length + offset) - offset))
  if (key !== listKey || offset > start + loaded.length || offset + page.length < start) {
    loaded = page
  } else {
    const index = offset - start
    loaded = [...loaded.slice(0, Math.max(0, index)), ...page, ...loaded.slice(index + page.length)]
  }
  listKey = key
  packet = next
  if (notice.startsWith(coveragePrefix)) notice = ''
  error = ''
  render()
  return true
}
function feedback(action: Action) {
  if (action.resumeSaved) {
    const missing = action.resumeSaved.filter((id) => !packet?.result.state.saved.includes(id)).length
    notice = missing
      ? 'Search restarted. ' + missing + ' saved sales are no longer available.'
      : 'Filters and saves restored. Past views have expired.'
  }
  if (notice) render()
}
let queue = Promise.resolve()
async function request(action: Action, current?: Packet, revision = current?.result.state.revision) {
  const args = {
    ...action,
    ...(current && !action.resumeSaved ? { searchId: current.searchId, revision } : {}),
  }
  if (bridge) {
    const response = await bridge.callServerTool({ name: 'home_search', arguments: args })
    if (response.isError)
      throw Error(
        response.content[0]?.type === 'text' ? response.content[0].text : 'Could not update search.',
      )
    return { data: response._meta?.packet as Packet, context: response.structuredContent }
  }
  const response = await fetch('/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  })
  const data = await response.json()
  if (!response.ok) throw Error(data.error)
  return { data: data as Packet, context: undefined }
}
function send(action: Action, automatic = false) {
  if (action.type === 'refine' && (action.criteria || action.remove || action.preferences))
    action = { ...action, offset: 0 }
  const source = packet
  const edit = !!source && action.type !== 'sync'
  // Reserve revisions only for local edits. A concurrent external change must
  // never silently replace the filters the buyer actually saw.
  const revision = source && source.result.state.revision + pending.length
  if (edit) {
    pending.push(action)
    notice = ''
    render()
  }
  function finish() {
    const index = pending.indexOf(action)
    if (index >= 0) pending.splice(index, 1)
  }
  queue = queue
    .then(async () => {
      if (source && source.searchId !== packet?.searchId) {
        finish()
        return render()
      }
      if (edit && !pending.includes(action)) return
      let reply
      try {
        reply = await request(action, source, revision)
      } catch (err) {
        if (!(err instanceof Error && err.message.includes('Search changed') && source && edit)) throw err
        const latest = await request({ type: 'sync' }, source)
        const before = source.result
        const now = latest.data.result
        // A tab switch or save doesn't invalidate an answer. Never replay it over
        // an edited filter or a question about a different property.
        if (
          card &&
          action.type === 'refine' &&
          before.question &&
          before.question.key === now.question?.key &&
          before.question.detail === now.question.detail &&
          JSON.stringify(before.criteria) === JSON.stringify(now.criteria) &&
          JSON.stringify(before.state.preferences) === JSON.stringify(now.state.preferences)
        ) {
          reply = await request(action, latest.data)
        } else {
          pending.length = 0
          reply = latest
          notice = card
            ? 'This question no longer applies. Your filters are unchanged.'
            : 'That edit wasn’t applied. Your current filters are shown.'
        }
      }
      finish()
      if (source && source.searchId !== packet?.searchId) return render()
      // A refreshed result may have the revision we predicted without applying
      // the navigation. Later queued actions then refer to unseen filters.
      if (
        edit &&
        pending.length &&
        (reply.data.resynced || reply.data.result.state.revision !== revision! + 1)
      ) {
        pending.length = 0
        notice = 'Kept your latest filters. Pending changes were not applied.'
      }
      if (!receive(reply.data)) return render()
      if (!automatic) feedback(action)
      if (bridge && reply.context)
        await bridge
          .updateModelContext({ structuredContent: reply.context as Record<string, unknown> })
          .catch(() => {
            error = 'Chat context unavailable. Refer to the home by address.'
            render()
          })
      if (card && reply.data.openDashboard && !automatic && !error)
        await promptChat('Open the Home Scout dashboard for this search.', true)
    })
    .catch((err) => {
      pending.length = 0
      if (err.message?.startsWith(coveragePrefix)) {
        notice = err.message
        return render()
      }
      error = err.message?.includes('expired')
        ? 'This search expired.'
        : 'Couldn’t update your search. Check the connection and try again.'
      render()
    })
}
theme.addEventListener('change', appearance)
appearance()
if (bridge) {
  bridge.ontoolresult = (response) => {
    try {
      photoCard = response._meta?.photoCard as typeof photoCard
      if (photoCard) return render()
      const first = response.content?.[0]
      if (response.isError && first?.type === 'text' && first.text.startsWith(coveragePrefix)) {
        notice = first.text
        return render()
      }
      const next = response._meta?.packet as Packet | undefined
      if (packet && next && packet.searchId !== next.searchId) pending.length = 0
      if (response._meta?.dashboard) panel = true
      if (response._meta?.question) card = true
      if (receive(response._meta?.packet) && panel && response.structuredContent) {
        void bridge
          .updateModelContext({ structuredContent: response.structuredContent as Record<string, unknown> })
          .catch(() => {
            error = 'Chat context unavailable. Use the dashboard controls.'
            render()
          })
      }
    } catch {
      error = 'Unable to open results.'
      render()
    }
  }
  // Only an open dashboard follows changes from other tool calls. A revision check
  // never renews an idle search and avoids a full inventory scan when nothing changed.
  let checking = false
  async function followSearch() {
    const current = packet
    if (
      !bridge ||
      card ||
      (!panel && !expanded && !inlineDashboard) ||
      document.hidden ||
      pending.length > 0 ||
      checking ||
      error ||
      !current
    )
      return
    checking = true
    try {
      const status = await bridge.callServerTool({
        name: 'dashboard_status',
        arguments: { searchId: current.searchId },
      })
      if (packet !== current) return
      const revision = (status.structuredContent as Record<string, unknown> | undefined)?.revision
      if (revision === null) {
        error = 'This search expired.'
        render()
      } else if (typeof revision === 'number' && revision > current.result.state.revision)
        send({ type: 'sync' }, true)
    } catch {
      // Keep the last result visible during a transient disconnect.
    } finally {
      checking = false
    }
  }
  setInterval(followSearch, 2500)
  document.addEventListener('visibilitychange', followSearch)
  bridge.onhostcontextchanged = appearance
  bridge
    .connect()
    .then(appearance)
    .catch(() => {
      error = 'Unable to connect to ChatGPT.'
      render()
    })
} else send({ type: 'results' })
