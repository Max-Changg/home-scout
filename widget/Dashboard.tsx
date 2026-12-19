import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { Heart, MapPinned, SlidersHorizontal, Minimize2, ArrowRight, ArrowLeft, X } from 'lucide-react'
import type { Action, Result } from '../contract'
import { coverageNote, outsideCoverage } from '../coverage'
import { AreaOverview, Tradeoffs, flexibleChanges, MoreMatches } from './guided/Decisions'
import { filterRows, removeFilter } from './filters'
import FilterDialog from './FilterDialog'
import './dashboard.css'

type Props = {
  searchId?: string
  result: Result
  send: (action: Action) => void
  exit?: () => void
  map: ReactNode
  details: ReactNode
  list: ReactNode
  comparison: ReactNode
  undoHide: ReactNode
  footer: ReactNode
}

function PropertyTabs({ result, send }: Pick<Props, 'result' | 'send'>) {
  const { activeTab } = result.state
  const row = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const active = row.current?.querySelector('[aria-selected=true]')
    const group = active?.closest('[role=presentation]') ?? active
    group?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeTab])
  return (
    <div ref={row} className="property-tabs" role="tablist" aria-label="Open properties">
      <button role="tab" aria-selected={!activeTab} onClick={() => send({ type: 'results' })}>
        <MapPinned size={15} /> Map &amp; list
      </button>
      {result.open.map(({ home }) => (
        <div key={home.id} role="presentation">
          <button
            role="tab"
            aria-selected={activeTab === home.id}
            onClick={() => send({ type: 'open', id: home.id })}
          >
            {home.address}
          </button>
          <button aria-label={'Close ' + home.address} onClick={() => send({ type: 'close', id: home.id })}>
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  )
}

export default function Dashboard({
  searchId,
  result,
  send,
  exit,
  map,
  details,
  list,
  comparison,
  undoHide,
  footer,
}: Props) {
  const { state, criteria, saved } = result
  const [editor, setEditor] = useState<{ id?: string; revision: number; searchId?: string }>()
  const tab = state.mode
  const savedMode = tab === 'saved'
  const count = result.confirmed ?? 0
  const changes = count < 5 && !state.temporary ? flexibleChanges(result) : []
  const unsupported = [...outsideCoverage(criteria), ...outsideCoverage(state.preferences)]
  const rows = state.temporary ? [] : filterRows(result)
  function edit(id?: string) {
    setEditor({ id, revision: state.revision, searchId })
  }
  const results = useRef<HTMLDivElement>(null)
  const position = useRef(0)
  const storageKey = 'scout-scroll-' + searchId + '-' + result.offset
  useLayoutEffect(() => {
    const pane = results.current
    if (pane && state.selected) {
      pane.scrollTop = 0
      if (matchMedia('(max-width: 799px)').matches) {
        const map = pane.parentElement?.querySelector('.map-shell')
        if (tab !== 'results' || !map) pane.scrollIntoView({ block: 'start' })
        else if (map.getBoundingClientRect().bottom < 0) map.scrollIntoView({ block: 'start' })
      }
      return
    }
    if (!pane || tab !== 'results') {
      window.scrollTo(0, 0)
      return
    }
    try {
      position.current = Number(sessionStorage.getItem(storageKey) || 0)
    } catch {
      /* Some hosts block session storage. */
    }
    const mobile = matchMedia('(max-width: 799px)').matches
    if (mobile) window.scrollTo(0, position.current)
    else pane.scrollTop = position.current
    const save = () => {
      position.current = mobile ? window.scrollY : pane.scrollTop
      try {
        sessionStorage.setItem(storageKey, String(position.current))
      } catch {
        /* Retain in memory. */
      }
    }
    const target = mobile ? window : pane
    target.addEventListener('scroll', save)
    return () => target.removeEventListener('scroll', save)
  }, [tab, storageKey, state.selected, state.activeTab])
  function navigate(mode: 'results' | 'saved' | 'compare') {
    setEditor(undefined)
    if (mode !== state.mode || state.selected) send({ type: mode })
  }
  return (
    <main className="scout dashboard">
      <header className="dash-top">
        {tab === 'results' ? (
          <h2>
            {criteria.cities?.join(', ') || 'South Bay'}
            <span>, CA</span>
          </h2>
        ) : (
          <Button color="primary" variant="ghost" onClick={() => navigate('results')}>
            <ArrowLeft /> Explore
          </Button>
        )}
        <div className="dash-tools">
          {!savedMode && (
            <Button color="primary" variant="outline" size="md" onClick={() => navigate('saved')}>
              <Heart /> Saved {saved.length}
            </Button>
          )}
          {savedMode && (
            <Button
              color="primary"
              variant="outline"
              size="md"
              onClick={() =>
                saved.length > 1 ? send({ type: 'compare', scope: 'saved' }) : navigate('compare')
              }
            >
              Compare
            </Button>
          )}
          {exit && (
            <Button color="primary" variant="ghost" uniform aria-label="Exit fullscreen" onClick={exit}>
              <Minimize2 />
            </Button>
          )}
        </div>
      </header>
      {state.temporary && (
        <div className="notice between">
          Previewing a change
          <Button color="primary" variant="ghost" onClick={() => send({ type: 'back' })}>
            <ArrowLeft />
            Go back
          </Button>
        </div>
      )}
      {unsupported.length > 0 && (
        <p role="status">
          Outside coverage · {unsupported.join(', ')}. {coverageNote}
        </p>
      )}
      {tab === 'results' && result.open.length > 0 && <PropertyTabs result={result} send={send} />}
      {tab === 'compare' ? (
        <section className="compare-page">
          <h2>Compare homes</h2>
          {comparison}
        </section>
      ) : savedMode && !saved.length && !details ? (
        <div className="dash-empty">
          <Heart size={28} />
          <h2>Start your shortlist</h2>
          <p>Tap the heart on a home to save it. Compare prices, space and distance once you have two.</p>
          <Button color="primary" onClick={() => navigate('results')}>
            Explore homes <ArrowRight />
          </Button>
        </div>
      ) : (
        <>
          {!savedMode && rows.length > 0 && (
            <div className="dash-chips active-filters" aria-label="Active filters">
              {rows.map((row) => (
                <div className="dash-pill" key={row.id} data-changed={row.changed}>
                  {row.editable ? (
                    <button aria-label={'Edit ' + row.value} onClick={() => edit(row.id)}>
                      {row.value}
                    </button>
                  ) : (
                    <span>{row.value}</span>
                  )}
                  <button aria-label={'Remove ' + row.value} onClick={() => send(removeFilter(result, row))}>
                    <X size={14} aria-hidden />
                  </button>
                </div>
              ))}
              {rows.some((row) => row.editable) && (
                <button className="edit-filters" onClick={() => edit()}>
                  <SlidersHorizontal size={15} aria-hidden /> Edit filters
                </button>
              )}
            </div>
          )}
          {state.activeTab ? (
            details
          ) : (
            <section className={'dash-content' + (!map ? ' no-map' : '')}>
              {map}
              <div
                ref={results}
                className="dash-results"
                key={tab + String(result.offset) + String(state.selected)}
              >
                {details || (
                  <>
                    <h3 aria-live="polite">
                      {savedMode
                        ? 'Saved homes · ' + saved.length
                        : !result.total
                          ? 'No matching sales'
                          : count.toLocaleString() + (count === 1 ? ' matching sale' : ' matching sales')}
                      {!savedMode &&
                        (result.total ?? 0) > count &&
                        ' · ' + ((result.total ?? 0) - count) + ' unverified'}
                    </h3>
                    {changes.length > 0 && !savedMode && <MoreMatches changes={changes} send={send} />}
                    {!result.total && !savedMode && (
                      <p className="subtle">Try another filter or widen the search area.</p>
                    )}
                    {list}
                    {!savedMode && !changes.length && <Tradeoffs result={result} send={send} />}
                    {!savedMode && <AreaOverview result={result} send={send} />}
                    {undoHide}
                  </>
                )}
              </div>
            </section>
          )}
        </>
      )}
      {footer}
      {editor && editor.revision === state.revision && editor.searchId === searchId && (
        <FilterDialog
          result={result}
          send={send}
          rows={rows}
          initialId={editor.id}
          close={() => setEditor(undefined)}
        />
      )}
    </main>
  )
}
