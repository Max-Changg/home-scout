import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import {
  Heart,
  MapPinned,
  SlidersHorizontal,
  Undo2,
  Minimize2,
  ChevronRight,
  Plus,
  ArrowRight,
  ArrowLeft,
  Route,
  BedDouble,
  MapPin,
  Wallet,
  School,
  Bath,
  Ruler,
  History,
  Check,
  X,
} from 'lucide-react'
import type { Action, Criteria, Result } from '../contract'
import { coverageNote, outsideCoverage } from '../coverage'
import { BuyerProfile, labels } from './guided/BuyerProfile'
import { AreaOverview, Tradeoffs, flexibleChanges, MoreMatches } from './guided/Decisions'
import Guidance from './guided/Guidance'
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
type Field = keyof Criteria | 'all'
type Edit = (field: Field) => void
const slots = [
  ['cities', 'Location', MapPin],
  ['maxPrice', 'Budget', Wallet],
  ['minBeds', 'Bedrooms', BedDouble],
  ['minBaths', 'Bathrooms', Bath],
  ['minSqft', 'Floor area', Ruler],
  ['near', 'Nearby', School],
] as const

function Profile({ result, send, edit }: Pick<Props, 'result' | 'send'> & { edit: Edit }) {
  const { state, criteria } = result
  const values = labels(criteria)
  const previous = state.history?.[0]
  const displayFields = [
    ...slots,
    ...(criteria.near || criteria.anchor ? [['maxMiles', 'Distance', Route] as const] : []),
  ]
  const remaining = Object.entries(values).filter(
    ([key, value]) => value && !displayFields.some(([k]) => key === k) && key !== 'budget',
  )
  const preferences = Object.values(labels(state.preferences)).filter(Boolean)
  return (
    <div className="profile-layout">
      <section>
        <div className="between">
          <h2>Buyer profile</h2>
          <Button color="primary" variant="outline" onClick={() => edit('all')}>
            <SlidersHorizontal />
            Edit filters
          </Button>
        </div>
        <p className="subtle">
          {state.viewed.length} viewed · {state.saved.length} saved · {state.dismissed.length} hidden in this
          search
        </p>
        <div className="profile-fields">
          {displayFields.map(([key, title, Icon]) => {
            const field = key === 'maxPrice' && criteria.budget ? 'budget' : key
            const value = values[field]
            const changed =
              previous &&
              state.revision === previous.revision + 1 &&
              JSON.stringify(previous.base[field]) !== JSON.stringify(criteria[field])
            return (
              <button key={key} onClick={() => edit(field)} data-changed={!!changed}>
                <Icon size={17} />
                <span>{title}</span>
                <b>{value || 'Set ' + title.toLowerCase()}</b>
                {changed ? (
                  <Check size={17} aria-label="Updated" />
                ) : value ? (
                  <ChevronRight size={16} />
                ) : (
                  <Plus size={16} />
                )}
              </button>
            )
          })}
        </div>
        {remaining.length > 0 && (
          <div className="dash-chips">
            {remaining.map(([key, v]) => (
              <button
                key={key}
                onClick={() => edit(key as Field)}
                data-changed={
                  !!previous &&
                  state.revision === previous.revision + 1 &&
                  JSON.stringify(previous.base[key as keyof Criteria]) !==
                    JSON.stringify(criteria[key as keyof Criteria])
                }
              >
                {v}
              </button>
            ))}
          </div>
        )}
        {preferences.length > 0 && <p className="subtle">Preferences · {preferences.join(' · ')}</p>}
        {previous && (
          <button className="text-link" onClick={() => send({ type: 'back' })}>
            <Undo2 size={15} />
            Go back
          </button>
        )}
      </section>
      <section className="profile-next">
        <h3>Refine your search</h3>
        <button className="text-link" onClick={() => edit('all')}>
          <Plus size={16} />
          Add a filter
        </button>
        <h3>
          <History size={17} /> Search history
        </h3>
        {!previous && (
          <p className="subtle">Your previous filters will appear here when you change your search.</p>
        )}
        {state.history?.map((h) => (
          <button
            key={h.revision}
            className="restore"
            onClick={() => send({ type: 'recall', historyRevision: h.revision })}
          >
            <span>
              {[
                ...Object.values(labels(h.base)).filter(Boolean),
                ...Object.values(labels(h.preferences))
                  .filter(Boolean)
                  .map((v) => 'Prefer ' + v),
              ].join(' · ') || 'All South Bay sales'}
            </span>
            <b>Restore</b>
          </button>
        ))}
      </section>
    </div>
  )
}

function FilterDialog({
  result,
  send,
  field,
  close,
  openProfile,
  edit,
}: Pick<Props, 'result' | 'send'> & {
  field: Field
  close: () => void
  openProfile: () => void
  edit: Edit
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-label="Search filters"
      onClose={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div>
        <div className="between">
          <h2>Search filters</h2>
          <button className="text-link" onClick={openProfile}>
            Profile
          </button>
        </div>
        <Guidance
          key={field}
          initialField={field === 'all' ? undefined : field}
          edit
          result={result}
          send={send}
          close={close}
        />
        <BuyerProfile result={result} send={send} editing edit={(next) => (next ? edit(next) : close())} />
      </div>
    </dialog>
  )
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
  const [profile, setProfile] = useState(false)
  const [field, setField] = useState<Field>()
  // Chat can navigate away from Profile without a click in the dashboard.
  useEffect(() => {
    if (state.selected || state.mode !== 'results') setProfile(false)
  }, [state.selected, state.mode])
  const tab =
    profile && state.mode === 'results' && !state.temporary && !state.selected ? 'profile' : state.mode
  const savedMode = tab === 'saved'
  const count = result.confirmed ?? 0
  const changes = count < 5 && !state.temporary ? flexibleChanges(result) : []
  const unsupported = [...outsideCoverage(criteria), ...outsideCoverage(state.preferences)]
  const prev = state.history?.[0]
  const active = Object.entries(labels(criteria)).filter(
    ([k, v]) => v && k !== 'weights' && k !== 'cities' && v !== 'sold',
  )
  const canEdit = !state.temporary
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
  function navigate(key: 'profile' | 'results' | 'saved' | 'compare') {
    setProfile(key === 'profile')
    setField(undefined)
    const mode = key === 'profile' ? 'results' : key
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
          {canEdit && (
            <Button color="primary" variant="outline" size="md" onClick={() => setField('all')}>
              <SlidersHorizontal />
              Filters
            </Button>
          )}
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
      {tab === 'profile' ? (
        <Profile result={result} send={send} edit={setField} />
      ) : tab === 'compare' ? (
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
          {!savedMode && canEdit && (
            <div className="dash-chips active-filters" aria-label="Active filters">
              {active.map(([key, value]) => {
                const field = key as keyof Criteria
                return (
                  <div
                    className="dash-pill"
                    key={key}
                    data-changed={
                      !!prev &&
                      state.revision === prev.revision + 1 &&
                      JSON.stringify(prev.base[field]) !== JSON.stringify(criteria[field])
                    }
                  >
                    <button aria-label={'Edit ' + value} onClick={() => setField(field)}>
                      {value}
                    </button>
                    <button
                      aria-label={'Remove ' + value}
                      onClick={() =>
                        send({
                          type: 'refine',
                          remove: [field],
                          skip: field,
                          ...(field in state.preferences ? { preferences: state.preferences } : {}),
                        })
                      }
                    >
                      <X size={14} aria-hidden />
                    </button>
                  </div>
                )
              })}
              <button className="add-filter" onClick={() => setField('all')}>
                <Plus size={15} aria-hidden /> Add filter
              </button>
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
      {field && (
        <FilterDialog
          result={result}
          send={send}
          edit={setField}
          field={field}
          openProfile={() => navigate('profile')}
          close={() => setField(undefined)}
        />
      )}
    </main>
  )
}
