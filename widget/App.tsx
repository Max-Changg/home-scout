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
import { MapPin, Minimize2, X } from 'lucide-react'
import { placesFor } from './places'
import type { Action, Criteria, Home, Match, Result } from '../contract'
import HomeMap from './HomeMap'

type Props = { result: Result; send: (action: Action) => void; fullscreen: boolean; expand: () => void }
type Send = Props['send']

function money(n: number) {
  return '$' + n.toLocaleString('en-US')
}

function labels(c: Criteria) {
  return {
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
            <span className="sale-type">{priceType}</span>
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

function Details({ match, saved, send, near }: { match: Match; saved: boolean; send: Send; near?: string }) {
  const { home, reasons, unknown, conflicts } = match
  const places = placesFor(home, near)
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
      {reasons.length > 0 && (
        <>
          <h3>Why it fits</h3>
          {reasons.map((reason) => (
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
        <a href={home.source} target="_blank" rel="noreferrer">
          Property source <ExternalLink />
        </a>
        <Button
          size="lg"
          color="primary"
          variant="outline"
          onClick={() => send({ type: 'dismiss', id: home.id })}
        >
          <EyeOff />
          Hide home
        </Button>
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
  const { state, criteria, saved, matches, alternatives } = result
  const [limit, setLimit] = useState(3)
  const isSaved = state.mode === 'saved'
  const compare = state.mode === 'compare'
  const rows = isSaved ? saved : matches
  const selected = rows.find((row) => row.home.id === state.selected)
  const verified = rows.filter((m) => !m.unknown.length).length
  const heading = compare
    ? 'Compare homes'
    : isSaved
      ? 'Saved homes'
      : verified < rows.length
        ? verified + ' verified · ' + (rows.length - verified) + ' uncertain'
        : rows.length + (rows.length === 1 ? ' home' : ' homes')
  const select = (id: string) => send({ type: 'select', id })
  const filters = Object.entries(
    labels(state.temporary ? criteria : { ...state.preferences, ...criteria }),
  ).filter(([, label]) => label)
  const visible = fullscreen ? rows : rows.slice(0, limit)
  return (
    <main className={'scout' + (fullscreen ? ' fullscreen' : '')}>
      <header className="between">
        <h2>{heading}</h2>
        <div className="toolbar">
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
          {filters.map(([key, label]) => (
            <Button
              color="primary"
              variant="soft"
              size="sm"
              key={key}
              aria-label={'Remove ' + label}
              onClick={() =>
                send({ type: state.temporary ? 'explore' : 'refine', remove: [key as keyof Criteria] })
              }
            >
              <span className="chip-label">
                {!(key in criteria) && 'Prefer · '}
                {label}
              </span>
              <X />
            </Button>
          ))}
        </div>
      )}
      {compare ? (
        <Comparison result={result} />
      ) : (
        <div className={'content' + (!rows.length ? ' empty' : '')}>
          {rows.length > 0 && <HomeMap rows={rows} state={state} criteria={criteria} select={select} />}
          <section className="homes">
            {selected ? (
              <Details
                near={criteria.near ?? state.preferences.near}
                match={selected}
                saved={state.saved.includes(selected.home.id)}
                send={send}
              />
            ) : (
              <>
                {!rows.length && (
                  <div className="placeholder">
                    {isSaved
                      ? 'Use the heart on a home to save it here.'
                      : 'No homes match all of your requirements.'}
                  </div>
                )}
                {!isSaved && !verified && alternatives.length > 0 && (
                  <div className="alternatives">
                    <h3>Try a change</h3>
                    {alternatives.map(({ action, count, label }) => (
                      <button key={label} className="between" onClick={() => send(action)}>
                        {label}
                        <b>{count} homes</b>
                      </button>
                    ))}
                  </div>
                )}
                {visible.map(({ home, reasons, unknown, conflicts }, i) => (
                  <div key={home.id}>
                    {!isSaved && i === verified && <h3>Needs verification</h3>}
                    <article className="row">
                      <button className="summary" onClick={() => select(home.id)}>
                        {home.image && <img src={home.image} alt="" />}
                        <div>
                          <Facts home={home} />
                          <div className="hint">
                            {conflicts[0] ||
                              (unknown[0] && 'Unconfirmed · ' + unknown[0]) ||
                              reasons.find((reason) => reason.includes('mi ')) ||
                              nearby(home)}
                            {state.viewed.includes(home.id) && <span>Viewed</span>}
                          </div>
                        </div>
                      </button>
                      <Save home={home} saved={state.saved.includes(home.id)} send={send} />
                    </article>
                  </div>
                ))}
                {visible.length < rows.length && (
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
        Historical sales · Data ©{' '}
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
