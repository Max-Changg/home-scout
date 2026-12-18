import { coverageNote, outsideCoverage } from '../coverage'
import './styles.css'
import { useState } from 'react'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import {
  ArrowLeft,
  ArrowRotateCcw,
  Compare,
  ExternalLink,
  EyeOff,
  Heart,
  HeartFilled,
  Expand,
} from '@openai/apps-sdk-ui/components/Icon'
import { MapPin, Minimize2, SlidersHorizontal, X } from 'lucide-react'
import { destinationsFor, matchingPlaces, placesFor } from './places'
import type { Action, Criteria, Home, Match, Result } from '../contract'
import HomeMap from './HomeMap'
import { conditionLabels } from './guided/Conditions'
import Guidance from './guided/Guidance'
import { Research } from './guided/Research'
import { AreaOverview, Tradeoffs } from './guided/Decisions'

type Props = { result: Result; send: (action: Action) => void; fullscreen: boolean; expand: () => void }
type Send = Props['send']

function money(n: number) {
  return '$' + n.toLocaleString('en-US')
}

function labels(c: Criteria) {
  return {
    ...conditionLabels(c),
    bounds: c.bounds && 'Map area',
    similarTo: c.similarTo && 'Similar homes',
    proximity: c.proximity
      ?.map((p) => p.near + (p.maxMiles != null ? ' within ' + p.maxMiles + ' mi' : ''))
      .join(' · '),
    cities: c.cities?.join(', '),
    states: c.states?.join(', '),
    priceType: c.priceType,
    maxPrice: c.maxPrice && 'Up to ' + money(c.maxPrice),
    minBeds: c.minBeds && c.minBeds + '+ beds',
    minBaths: c.minBaths && c.minBaths + '+ baths',
    minYear: c.minYear && 'Built from ' + c.minYear,
    maxYear: c.maxYear && 'Built through ' + c.maxYear,
    minSqft: c.minSqft && c.minSqft.toLocaleString('en-US') + '+ ft²',
    near: c.near && 'Near ' + c.near,
    anchor: c.anchor?.name,
    maxMiles: c.maxMiles && 'Within ' + c.maxMiles + ' mi',
    minFreewayMiles: c.minFreewayMiles && c.minFreewayMiles + '+ mi from freeway',
    downstairs:
      c.downstairs === undefined ? undefined : c.downstairs ? 'Downstairs bedroom' : 'No downstairs bedroom',
    keywords: c.keywords?.join(', '),
  }
}

function nearby(home: Home) {
  const nearest = placesFor(home)[0]
  if (nearest)
    return (
      <>
        <MapPin aria-hidden size={14} />
        {nearest.miles.toFixed(1)} mi to {nearest.name} · direct
      </>
    )
  if (home.freewayMiles != null)
    return (
      <>
        <MapPin aria-hidden size={14} />
        {home.freewayMiles.toFixed(1)} mi from freeway
      </>
    )
  return home.type || home.date
}

function recommendationHint(result: Result, match: Match) {
  const { home, conflicts, unknown, reasons } = match
  if (conflicts.length) return 'Outside criteria · ' + conflicts[0]
  if (unknown.length) return 'Unconfirmed · ' + unknown[0]
  const pick = result.recommendations?.find((item) => item.id === home.id)
  const distance = reasons.find((reason) => reason.includes('mi '))
  if (!pick) return distance || nearby(home)
  if (pick.id !== result.recommendations?.[0].id) return pick.reason
  const budget = result.criteria.maxPrice ?? result.state.preferences.maxPrice
  const savings = budget && home.price && home.price < budget && money(budget - home.price) + ' below budget'
  return (
    <>
      <strong>{pick.label}</strong> · {distance || savings || nearby(home)}
    </>
  )
}

const saleMonth = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
function Facts({ home }: { home: Home }) {
  const { price, priceType, beds, baths, sqft } = home
  const facts = [
    beds != null && beds + ' bd',
    baths != null && baths + ' ba',
    sqft && sqft.toLocaleString('en-US') + ' ft²',
  ].filter(Boolean)
  return (
    <>
      <div className="price">
        {price !== null ? (
          <>
            <strong>{money(price)}</strong>
            <span className="sale-type">
              {priceType}
              {priceType === 'sold' && Number.isFinite(Date.parse(home.date)) && (
                <>
                  {' '}
                  <time dateTime={home.date}>{saleMonth.format(new Date(home.date))}</time>
                </>
              )}
            </span>
          </>
        ) : (
          <strong>{home.address}</strong>
        )}
        {facts.length > 0 && <span>{facts.join(' · ')}</span>}
      </div>
      <div className="address">
        {price !== null && home.address + ', '}
        {home.city}, {home.state}
      </div>
    </>
  )
}

function Save({ home, saved, send }: { home: Home; saved: boolean; send: Send }) {
  return (
    <Button
      color="primary"
      variant="ghost"
      size="xl"
      uniform
      aria-label={(saved ? 'Unsave ' : 'Save ') + home.address}
      aria-pressed={saved}
      onClick={() => send({ type: saved ? 'unsave' : 'save', id: home.id })}
    >
      {saved ? <HeartFilled /> : <Heart />}
    </Button>
  )
}

function Details({
  result,
  match,
  saved,
  send,
}: {
  result: Result
  match: Match
  saved: boolean
  send: Send
}) {
  const { home, reasons, unknown, conflicts } = match
  const places = matchingPlaces(home, destinationsFor(result.criteria, result.state.preferences))
  const recommendation = result.recommendations?.find((item) => item.id === home.id)
  const otherReasons = reasons.filter((line) => !recommendation?.reason.includes(line))
  const [reason, setReason] = useState('')
  return (
    <article className="detail">
      <div className="between">
        <Button
          color="primary"
          variant="ghost"
          opticallyAlign="start"
          onClick={() => send({ type: 'select' })}
        >
          <ArrowLeft />
          Back to homes
        </Button>
        <Save home={home} saved={saved} send={send} />
      </div>
      {home.image && <img src={home.image} alt={home.address} />}
      <Facts home={home} />
      <div className="muted">
        {[home.type, home.year && 'Built in ' + home.year, home.date].filter(Boolean).join(' · ')}
      </div>
      {home.freewayMiles != null && (
        <p className="muted">{home.freewayMiles.toFixed(2)} mi from the freeway · straight line</p>
      )}
      <Research result={result} home={home} send={send} />
      {recommendation && (
        <p className="why">
          <strong>{recommendation.label}</strong> {recommendation.reason}
        </p>
      )}
      {otherReasons.length > 0 && (
        <>
          <h3>Why it fits</h3>
          {otherReasons.map((reason) => (
            <p key={reason}>{reason}</p>
          ))}
        </>
      )}
      {conflicts.length > 0 && (
        <>
          <h3>Outside your criteria</h3>
          {conflicts.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </>
      )}
      {unknown.length > 0 && (
        <>
          <h3>Needs verification</h3>
          {unknown.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </>
      )}
      {places.length > 0 && (
        <>
          <h3>Places · straight-line distance</h3>
          {places.map((p, i) => (
            <a key={p.source} href={p.source} target="_blank" rel="noreferrer">
              <span className="place-index">{i + 1}</span>
              {p.name} · {p.miles.toFixed(2)} mi <ExternalLink />
            </a>
          ))}
        </>
      )}
      <div className="between actions">
        <div className="choices">
          <a href={home.source} target="_blank" rel="noreferrer">
            Property source <ExternalLink />
          </a>
          <a
            href={
              'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=' + home.lat + ',' + home.lng
            }
            target="_blank"
            rel="noreferrer"
          >
            Street View nearby <ExternalLink />
          </a>
        </div>
        <div className="choices">
          <input
            className="hide-reason"
            value={reason}
            maxLength={150}
            placeholder="Why hide? (optional)"
            aria-label="Reason for hiding"
            onChange={(e) => setReason(e.target.value)}
          />
          <Button
            size="lg"
            color="primary"
            variant="outline"
            onClick={() => send({ type: 'dismiss', id: home.id, reason: reason.trim() || undefined })}
          >
            <EyeOff />
            Hide home
          </Button>
        </div>
      </div>
    </article>
  )
}

function Comparison({ result }: { result: Result }) {
  if (result.saved.length < 2) return <p className="placeholder">Save at least two homes to compare them.</p>
  return (
    <div className="comparison" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th>Saved homes</th>
            {result.saved.map(({ home }) => (
              <th key={home.id}>{home.address}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {result.comparison.map(({ label, values }) => (
            <tr key={label}>
              <th>{label}</th>
              {values.map((value, i) => (
                <td key={result.saved[i].home.id}>{value}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function App({ result, send, fullscreen, expand }: Props) {
  const { state, criteria, saved, matches } = result
  const [limit, setLimit] = useState(3)
  const [editing, setEditing] = useState(false)
  const isSaved = state.mode === 'saved'
  const compare = state.mode === 'compare'
  const rows = isSaved ? saved : matches
  const selected = rows.find((row) => row.home.id === state.selected)
  const offset = isSaved ? 0 : (result.offset ?? 0)
  const total = isSaved ? saved.length : (result.total ?? matches.length)
  const verified = result.confirmed ?? rows.filter((m) => !m.unknown.length).length
  const heading = compare
    ? 'Compare homes'
    : isSaved
      ? 'Saved homes'
      : verified < total
        ? verified.toLocaleString() + ' verified · ' + (total - verified).toLocaleString() + ' uncertain'
        : total.toLocaleString() + (total === 1 ? ' home sale' : ' home sales')
  const select = (id: string) => send({ type: 'select', id })
  const chips = (values: Criteria, preferred: boolean) =>
    Object.entries(labels(values)).flatMap(([key, label]) =>
      label ? [{ key: key as keyof Criteria, label, preferred }] : [],
    )
  const filters = [...chips(criteria, false), ...(state.temporary ? [] : chips(state.preferences, true))]
  const page = isSaved ? saved : rows.slice(0, 12)
  const visible = fullscreen ? page : page.slice(0, limit)
  const unsupported = [...new Set([...outsideCoverage(criteria), ...outsideCoverage(state.preferences)])]
  const canGuide = !isSaved && !compare && !selected && !state.temporary
  return (
    <main className={'scout' + (fullscreen ? ' fullscreen' : '')}>
      <header className="between">
        <h2>{heading}</h2>
        <div className="toolbar">
          {canGuide && (
            <Button
              color="primary"
              uniform
              variant={editing ? 'soft' : 'ghost'}
              aria-label="Edit filters"
              aria-pressed={editing}
              onClick={() => setEditing(!editing)}
            >
              <SlidersHorizontal />
            </Button>
          )}
          {saved.length > 1 && !compare && (
            <Button color="primary" variant="soft" onClick={() => send({ type: 'compare' })}>
              <Compare />
              Compare
            </Button>
          )}
          <Button
            color="primary"
            variant="outline"
            onClick={() => send({ type: isSaved || compare ? 'results' : 'saved' })}
          >
            {isSaved || compare ? (
              <>
                <ArrowLeft />
                Results
              </>
            ) : (
              <>
                <Heart />
                Saved{saved.length ? ' ' + saved.length : ''}
              </>
            )}
          </Button>
          <Button
            color="primary"
            variant="ghost"
            uniform
            aria-label={fullscreen ? 'Exit fullscreen' : 'Expand map'}
            onClick={expand}
          >
            {fullscreen ? <Minimize2 /> : <Expand />}
          </Button>
        </div>
      </header>
      {!isSaved &&
        !compare &&
        !selected &&
        (unsupported.length ? (
          <p role="status" className="coverage">
            Outside coverage · {unsupported.join(', ')}. {coverageNote}
          </p>
        ) : (
          <details className="coverage">
            <summary>South Bay, CA · Recorded sales only</summary>
            {coverageNote} Current availability is unknown. Distances are straight-line estimates. Verify
            access to amenities.
          </details>
        ))}
      {state.temporary && (
        <div className="between notice">
          Exploring changes
          <Button color="primary" variant="ghost" onClick={() => send({ type: 'back' })}>
            <ArrowRotateCcw />
            Go back
          </Button>
        </div>
      )}
      {!compare && filters.length > 0 && (
        <div className="filters">
          {filters.map(({ key, label, preferred }) => (
            <Button
              color="primary"
              variant="soft"
              size="sm"
              key={(preferred ? 'preferred-' : 'required-') + key}
              aria-label={'Remove ' + (preferred && key in criteria ? 'preference ' : '') + label}
              onClick={() =>
                send({
                  type: state.temporary ? 'explore' : 'refine',
                  skip: state.temporary ? undefined : key,
                  remove: [key],
                  ...(preferred && key in criteria ? { criteria: state.base } : {}),
                  ...(!preferred && !state.temporary && key in state.preferences
                    ? { preferences: state.preferences }
                    : {}),
                })
              }
            >
              <span className="chip-label">
                {preferred && 'Prefer · '}
                {label}
              </span>
              <X />
            </Button>
          ))}
        </div>
      )}
      {canGuide && editing && (
        <details className="memory">
          <summary>Search memory</summary>
          <p className="muted">
            This search only · {state.viewed.length} viewed · {state.dismissed.length} hidden ·{' '}
            {state.saved.length} saved
          </p>
          <h3>Preferences</h3>
          {Object.entries(labels(state.preferences))
            .filter(([, v]) => v)
            .map(([key, label]) => (
              <div key={key} className="between">
                <span>{label}</span>
                <Button
                  color="primary"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    send({ type: 'refine', remove: [key as keyof Criteria], criteria: state.base })
                  }
                >
                  Forget
                </Button>
              </div>
            ))}
          {!Object.keys(state.preferences).length && (
            <p className="muted">No preferences yet. Choose a filter below to add one.</p>
          )}
          {!!state.inferred.length && (
            <div className="between">
              <span>Unconfirmed · {state.inferred.join(' · ')}</span>
              <Button
                color="primary"
                variant="ghost"
                size="sm"
                onClick={() => send({ type: 'refine', inferred: [] })}
              >
                Clear
              </Button>
            </div>
          )}
          {!!state.history?.length && <h3>Previous searches</h3>}
          {state.history?.map((h) => {
            const title = [
              ...Object.values(labels(h.base)).filter(Boolean),
              ...Object.values(labels(h.preferences))
                .filter(Boolean)
                .map((v) => 'Prefer ' + v),
            ].join(' · ')
            return (
              <div className="between" key={h.revision}>
                <span>{title || 'All sales'}</span>
                <Button
                  color="primary"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEditing(false)
                    send({ type: 'recall', historyRevision: h.revision })
                  }}
                >
                  Restore
                </Button>
              </div>
            )
          })}
        </details>
      )}
      {canGuide && editing && <Guidance edit result={result} send={send} close={() => setEditing(false)} />}
      {compare ? (
        <Comparison result={result} />
      ) : (
        <div className={'content' + (!rows.length ? ' empty' : '')}>
          {rows.length > 0 && (
            <HomeMap
              result={result}
              send={send}
              rows={rows}
              state={state}
              criteria={criteria}
              select={select}
            />
          )}
          <section className="homes">
            {selected ? (
              <Details
                result={result}
                key={selected.home.id}
                match={selected}
                saved={state.saved.includes(selected.home.id)}
                send={send}
              />
            ) : (
              <>
                {!isSaved && !editing && offset === 0 && <AreaOverview result={result} send={send} />}
                {canGuide && !editing && verified > 0 && offset === 0 && (
                  <Guidance edit={false} result={result} send={send} close={() => setEditing(false)} />
                )}
                {!rows.length && (
                  <div className="placeholder">
                    {isSaved
                      ? 'Use the heart on a home to save it here.'
                      : 'No homes match all of your requirements.'}
                  </div>
                )}
                {!isSaved && !editing && offset === 0 && <Tradeoffs result={result} send={send} />}
                {visible.map((match, i) => {
                  const { home } = match
                  return (
                    <div key={home.id}>
                      {!isSaved && offset + i === verified && <h3>Needs verification</h3>}
                      <article className="row">
                        <button className="summary" onClick={() => select(home.id)}>
                          {home.image && <img src={home.image} alt="" />}
                          <div>
                            <Facts home={home} />
                            <div className="hint">
                              {recommendationHint(result, match)}
                              {state.viewed.includes(home.id) && <span>Viewed</span>}
                            </div>
                          </div>
                        </button>
                        <Save home={home} saved={state.saved.includes(home.id)} send={send} />
                      </article>
                    </div>
                  )
                })}
                {visible.length < page.length && (
                  <Button
                    color="primary"
                    variant="outline"
                    size="lg"
                    block
                    onClick={() => setLimit(limit + 6)}
                  >
                    Show more homes
                  </Button>
                )}
                {!isSaved &&
                  (offset > 0 || offset + page.length < total) &&
                  visible.length === page.length && (
                    <div className="between pagination">
                      <Button
                        color="primary"
                        variant="outline"
                        disabled={!offset}
                        onClick={() => {
                          setLimit(3)
                          send({ type: 'results', offset: Math.max(0, offset - 12) })
                        }}
                      >
                        Previous
                      </Button>
                      <span>
                        {(offset + 1).toLocaleString()}–{(offset + page.length).toLocaleString()} of{' '}
                        {total.toLocaleString()}
                      </span>
                      <Button
                        color="primary"
                        variant="outline"
                        disabled={offset + page.length >= total}
                        onClick={() => {
                          setLimit(3)
                          send({ type: 'results', offset: offset + 12 })
                        }}
                      >
                        Next
                      </Button>
                    </div>
                  )}
              </>
            )}
            {state.dismissed.length > 0 && (
              <Button
                color="primary"
                variant="ghost"
                onClick={() => send({ type: 'restore', id: state.dismissed.at(-1) })}
              >
                <ArrowRotateCcw />
                Undo hide
              </Button>
            )}
          </section>
        </div>
      )}
      <footer>
        Sales ©{' '}
        <a href="https://realestatedataset.com" target="_blank" rel="noreferrer">
          RealEstateDataset.com
        </a>{' '}
        ·{' '}
        <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noreferrer">
          CC BY-NC 4.0
        </a>{' '}
        (filtered) ·{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          © OpenStreetMap contributors
        </a>
      </footer>
    </main>
  )
}
