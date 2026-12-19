import { hoaLabel } from '../search/hoa'
import { PropertyDetails } from './PropertyDetails'
import { coverageNote, outsideCoverage } from '../coverage'
import './styles.css'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { StreetView, type LoadView } from './StreetView'
import {
  ArrowLeft,
  ArrowRotateCcw,
  Compare,
  ExternalLink,
  Heart,
  HeartFilled,
  Expand,
} from '@openai/apps-sdk-ui/components/Icon'
import { Images, MessageCircle, MapPin, SlidersHorizontal } from 'lucide-react'
import { destinationsFor, matchingPlaces, placesFor } from './places'
import { galleriesFor, listingPhoto, photoReplyGuidance, type Gallery, type Action, type Criteria, type Home, type Match, type Result } from '../contract'
import Dashboard from './Dashboard'
import HomeMap, { homeLabel, placeLabel } from './HomeMap'
import { BuyerProfile } from './guided/BuyerProfile'
import Guidance from './guided/Guidance'
import { Research } from './guided/Research'
import { AreaOverview, Tradeoffs, MoreMatches, flexibleChanges } from './guided/Decisions'

type Props = {
  loaded: Match[]
  busy: boolean
  autoLoad: boolean
  searchId?: string
  result: Result
  send: (action: Action) => void
  fullscreen: boolean
  panel: boolean
  loadView: LoadView
  promptChat?: (prompt: string) => Promise<boolean>
  expand: () => void
}
type Send = Props['send']

function money(n: number) {
  return '$' + n.toLocaleString('en-US')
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
        {home.freewayMiles.toFixed(1)} mi from a highway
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
function Facts({ home, label }: { home: Home; label?: string }) {
  const { price, priceType, beds, baths, sqft } = home
  const hoa = hoaLabel(home)
  const facts = [
    beds != null && beds + ' bd',
    baths != null && baths + ' ba',
    sqft && sqft.toLocaleString('en-US') + ' ft²',
  ].filter(Boolean)
  return (
    <>
      <div className="price">
        {label && (
          <span className="home-number" aria-label={'Home ' + label}>
            {label}
          </span>
        )}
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
      {hoa && <div className="muted">HOA at sale · {hoa}</div>}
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

function PropertyPhoto({
  home,
  galleries = [],
  thumbnail = false,
}: {
  home: Home
  galleries?: Gallery[]
  thumbnail?: boolean
}) {
  const [failed, setFailed] = useState<string[]>([])
  const candidates = galleries.flatMap(({ photos, year }) =>
    photos.map(({ url, room }) => ({ url, label: year ? room + ' · ' + year + ' listing' : room + ' · Listing photo' })),
  )
  const cover = listingPhoto(home)
  if (cover) candidates.unshift({ url: cover.url, label: cover.year ? cover.year + ' listing' : 'Listing photo' })
  const photo = candidates.find(({ url }) => !failed.includes(url))
  if (!photo) return thumbnail ? null : <div className="muted">No property photo available</div>

  const image = (
    <img
      key={photo.url}
      src={photo.url}
      alt={thumbnail ? '' : home.address + ' · ' + photo.label}
      loading={thumbnail ? 'lazy' : 'eager'}
      referrerPolicy="no-referrer"
      onError={() => setFailed((urls) => [...urls, photo.url])}
    />
  )
  if (thumbnail) return image
  return (
    <figure className="property-photo">
      {image}
      <figcaption>
        {photo.url === cover?.url && cover.source ? (
          <a href={cover.source} target="_blank" rel="noreferrer">
            {photo.label} · {new URL(cover.source).hostname.replace(/^www\./, '')} <ExternalLink />
          </a>
        ) : photo.label}
      </figcaption>
    </figure>
  )
}

function RoomPhoto({ photo }: { photo: Gallery['photos'][number] }) {
  const [failed, setFailed] = useState(false)
  return (
    <a className="room-photo" href={photo.url} target="_blank" rel="noreferrer" aria-label={photo.room}>
      {failed ? (
        <span>Preview unavailable</span>
      ) : (
        <img src={photo.url} alt={photo.room} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      )}
      <span className="room-label">{photo.room} <ExternalLink /></span>
    </a>
  )
}

export function ListingPhotos({ gallery, linkOnly = false }: { gallery: Gallery; linkOnly?: boolean }) {
  const { source, year, photos } = gallery
  return (
    <div className="listing-photos">
      <a href={source} target="_blank" rel="noreferrer">
        {new URL(source).hostname.replace(/^www\./, '')} · {year || 'Year unknown'} <ExternalLink />
      </a>
      {linkOnly ? (
        <a className="room-photo" href={photos[0].url} target="_blank" rel="noreferrer">
          {photos[0].room} <ExternalLink />
        </a>
      ) : photos.length > 0 && (
        <div className="room-grid">
          {photos.map((photo) => <RoomPhoto key={photo.url} photo={photo} />)}
        </div>
      )}
    </div>
  )
}

function fullAddress(home: Home) {
  const zip = home.source.match(/\/(\d{5})\/?$/)?.[1]
  return [home.address, home.city, [home.state, zip].filter(Boolean).join(' ')].join(', ')
}

function photoPrompt(home: Home) {
  return (
    'Find interior photos of ' +
    fullAddress(home) +
    '. Start with just that address in image and web search. ' +
    'Check the exact address and unit, then open the listing gallery and inspect the photos. Flag older photos and never substitute nearby homes or generated images. ' +
    photoReplyGuidance +
    ' Keep the photo links with this home in Home Scout. If there are no confirmed photos, say so.'
  )
}

function Details({
  result,
  match,
  saved,
  send,
  dashboard,
  loadView,
  promptChat,
}: {
  result: Result
  match: Match
  saved: boolean
  send: Send
  loadView: LoadView
  promptChat?: Props['promptChat']
  dashboard: boolean
}) {
  const { home, reasons, unknown, conflicts } = match
  const galleries = galleriesFor(home, result.state)
  const places = matchingPlaces(home, destinationsFor(result.criteria, result.state.preferences))
  const recommendation = result.recommendations?.find((item) => item.id === home.id)
  const otherReasons = reasons.filter((line) => !recommendation?.reason.includes(line))
  const preview = dashboard && !result.state.activeTab
  const [feedback, setFeedback] = useState('')
  async function ask(text: string, confirmation: string) {
    if (!promptChat) return
    setFeedback('Sending to chat…')
    setFeedback((await promptChat(text)) ? confirmation : 'Ask in chat instead — “' + text + '”')
  }
  return (
    <article className="detail">
      <div>
        <div className="between">
          <Button
            color="primary"
            variant="ghost"
            opticallyAlign="start"
            onClick={() => send({ type: conflicts.length ? 'results' : 'select' })}
          >
            <ArrowLeft />
            {conflicts.length ? 'Back to matching homes' : 'Back to homes'}
          </Button>
          <Save home={home} saved={saved} send={send} />
        </div>
        <PropertyPhoto home={home} galleries={galleries} />
        <Facts home={home} label={homeLabel(match, result.state)} />
        <div className="muted">
          {[home.type, home.year && 'Built in ' + home.year, home.date].filter(Boolean).join(' · ')}
        </div>
        {!!conflicts.length && (
          <div role="status" className="mismatch">
            <strong>Outside your current filters</strong>
            {conflicts.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
        <div className="home-view-actions">
          {dashboard && (
            <Button
              color="primary"
              disabled={!promptChat}
              onClick={() =>
                ask(
                  `What should I know about ${fullAddress(home)}? Use the Home Scout details to summarize the sale, how it fits my search, and what I should verify.`,
                  'Question sent. See ChatGPT for the answer.',
                )
              }
            >
              <MessageCircle size={16} /> Ask about this home
            </Button>
          )}
          <StreetView home={home} load={loadView} />
          <Button
            color="secondary"
            variant="outline"
            disabled={!promptChat}
            onClick={() => ask(photoPrompt(home), 'Photo search sent. See ChatGPT for results.')}
          >
            <Images size={16} /> Find photos
          </Button>
        </div>
        {feedback && <p role="status">{feedback}</p>}
        {galleries && (
          <section aria-label="Listing photos" className="photo-sources">
            <strong>{saved ? 'Photo links saved with this home' : 'Listing photos'}</strong>
            {galleries.map((gallery) => (
              <ListingPhotos
                key={gallery.source + gallery.year}
                gallery={gallery}
                linkOnly={!home.image && galleries.length === 1 && gallery.photos.length === 1}
              />
            ))}
          </section>
        )}
        {recommendation && (
          <p className="why">
            <strong>{recommendation.label}</strong> {recommendation.reason}
          </p>
        )}
        {!preview && otherReasons.length > 0 && (
          <>
            <h3>How it fits</h3>
            {otherReasons.map((reason) => (
              <p key={reason}>{reason}</p>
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
        {!preview && <Research result={result} home={home} send={send} expanded={dashboard} />}
      </div>
      <div>
        {home.freewayMiles != null && (
          <p className="muted">{home.freewayMiles.toFixed(2)} mi from the nearest highway · straight line</p>
        )}
        {places.length > 0 && (
          <>
            <h3>Places · straight-line distance</h3>
            {(preview ? places.slice(0, 3) : places).map((p, i) => (
              <a key={p.source} href={p.source} target="_blank" rel="noreferrer">
                <span className="place-index">{placeLabel(i)}</span>
                {p.name} · {p.miles.toFixed(2)} mi <ExternalLink />
              </a>
            ))}
          </>
        )}
        {dashboard && !preview && (
          <>
            <h3>What to verify</h3>
            <p className="muted">Current availability and property condition are unknown.</p>
            <ul className="checks">
              {result.checklist?.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </>
        )}
        <PropertyDetails home={home} galleries={galleries} />
        <div className="actions">
          <a href={home.source} target="_blank" rel="noreferrer">
            Property source <ExternalLink />
          </a>
        </div>
      </div>
    </article>
  )
}

function Comparison({ result, send }: { result: Result; send: Send }) {
  const { state, compared, saved, open, matches } = result
  const [ids, setIds] = useState(state.ids ?? [])
  const choices = new Map([...open, ...saved, ...matches, ...compared].map(({ home }) => [home.id, home]))
  const labels = { saved: 'Saved homes', open: 'Open homes', choose: 'Choose homes' } as const
  return (
    <>
      <div className="choices compare-options">
        {(['saved', 'open', 'choose'] as const).map((scope) => (
          <Button
            key={scope}
            color="primary"
            size="md"
            variant={scope === state.scope ? 'solid' : 'outline'}
            aria-pressed={scope === state.scope}
            onClick={() => {
              setIds(state.ids ?? [])
              send({ type: 'compare', scope })
            }}
          >
            {labels[scope]}
          </Button>
        ))}
      </div>
      {!state.scope ? (
        <p className="subtle">Compare your shortlist, your open tabs or individual homes.</p>
      ) : state.scope === 'choose' && !state.ids ? (
        <fieldset className="compare-choices">
          <legend>Choose at least two homes from your tabs, saves or current results.</legend>
          <Button
            color="primary"
            disabled={ids.length < 2}
            onClick={() => send({ type: 'compare', scope: 'choose', ids })}
          >
            Compare {ids.length} homes
          </Button>
          {[...choices.values()].map((home) => (
            <label key={home.id}>
              <input
                type="checkbox"
                checked={ids.includes(home.id)}
                onChange={(e) =>
                  setIds(e.target.checked ? [...ids, home.id] : ids.filter((id) => id !== home.id))
                }
              />
              <span>
                {home.address}, {home.city}
              </span>
              <b>{home.price != null && money(home.price)}</b>
            </label>
          ))}
        </fieldset>
      ) : compared.length < 2 ? (
        <p className="placeholder">
          {state.scope === 'open'
            ? 'Open at least two homes in Explore.'
            : 'Save at least two homes to compare them.'}
        </p>
      ) : (
        <>
          <p className="subtle">Recorded sales · {compared.length} homes · Distances are straight lines</p>
          <div className="comparison" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th>{state.scope === 'choose' ? 'Chosen homes' : labels[state.scope]}</th>
                  {compared.map(({ home }) => (
                    <th key={home.id}>{home.address}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.comparison.map(({ label, values }) => (
                  <tr key={label}>
                    <th>{label}</th>
                    {values.map((value, i) => (
                      <td key={compared[i].home.id}>{value}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  )
}

function MoreHomes({ start, length, total, busy, autoLoad, send }: Pick<Props, 'busy' | 'autoLoad' | 'send'> & {
  start: number
  length: number
  total: number
}) {
  const end = start + length
  const marker = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!marker.current || busy || !autoLoad || length >= 36 || end >= total) return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect()
        send({ type: 'results', offset: end })
      }
    }, { rootMargin: '0px 0px 180px' })
    observer.observe(marker.current)
    return () => observer.disconnect()
  }, [busy, autoLoad, length, end, total, send])
  return (
    <div ref={marker} className="between pagination">
      <span aria-live="polite">
        {start > 0 && (start + 1).toLocaleString() + '–'}{end.toLocaleString()} of {total.toLocaleString()} homes
      </span>
      {end < total && (
        <Button color="primary" variant="outline" disabled={busy} onClick={() => send({ type: 'results', offset: end })}>
          Load more
        </Button>
      )}
    </div>
  )
}

export default function App({
  loaded,
  busy,
  autoLoad,
  searchId,
  result,
  send,
  fullscreen,
  panel,
  expand,
  loadView,
  promptChat,
}: Props) {
  const { state, criteria, saved, matches } = result
  const [limit, setLimit] = useState(3)
  const [editor, setEditor] = useState<keyof Criteria | 'all'>()
  const editing = !!editor
  const isSaved = state.mode === 'saved'
  const compare = state.mode === 'compare'
  const rows = isSaved ? saved : matches
  const selected = result.selected
  const offset = isSaved ? 0 : (loaded[0]?.number ?? 1) - 1
  const total = isSaved ? saved.length : (result.total ?? matches.length)
  const verified = result.confirmed ?? rows.filter((m) => !m.unknown.length).length
  const heading = compare
    ? 'Compare homes'
    : isSaved
      ? 'Saved homes'
      : verified < total
        ? verified.toLocaleString() + ' verified · ' + (total - verified).toLocaleString() + ' uncertain'
        : total.toLocaleString() + (total === 1 ? ' home sale' : ' home sales')
  const inlinePosition = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    if (!fullscreen && !selected && inlinePosition.current != null) {
      window.scrollTo(0, inlinePosition.current)
      inlinePosition.current = undefined
    }
  }, [fullscreen, selected])
  const select = (match: Match) => {
    if (!fullscreen && !selected) inlinePosition.current = window.scrollY
    const target = match.number && !isSaved ? Math.floor((match.number - 1) / 12) * 12 : undefined
    send({ type: 'select', id: match.home.id, offset: target })
  }
  const page = isSaved ? saved : loaded
  const visible = fullscreen || !isSaved ? page : page.slice(0, limit)
  const unsupported = [...new Set([...outsideCoverage(criteria), ...outsideCoverage(state.preferences)])]
  const canGuide = !isSaved && !compare && !selected && !state.temporary
  const changes = canGuide && !editing && verified < 5 ? flexibleChanges(result) : []
  const footer = (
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
  )
  const map = (
    <HomeMap
      dashboard={fullscreen}
      searchId={searchId}
      result={result}
      send={send}
      rows={rows}
      state={state}
      criteria={criteria}
      select={select}
    />
  )
  const details = selected && (
    <Details
      result={result}
      key={selected.home.id}
      match={selected}
      saved={state.saved.includes(selected.home.id)}
      send={send}
      loadView={loadView}
      promptChat={promptChat}
      dashboard={fullscreen}
    />
  )
  const list = (
    <>
      {offset > 0 && (
        <Button color="primary" variant="outline" disabled={busy} onClick={() => send({ type: 'results', offset: offset - 12 })}>
          Show earlier homes
        </Button>
      )}
      {visible.map((match, i) => {
        const { home } = match
        const photoYear = listingPhoto(home)?.year
        return (
          <div key={home.id}>
            {!isSaved && offset + i === verified && <h3>Needs verification</h3>}
            <article className="row">
              <button className="summary" onClick={() => select(match)}>
                <PropertyPhoto home={home} galleries={galleriesFor(home, state)} thumbnail />
                <div>
                  <Facts home={home} label={homeLabel(match, state)} />
                  <div className="hint">
                    {recommendationHint(result, match)}
                    {state.viewed.includes(home.id) && <span>Viewed</span>}
                    {photoYear ? <span>{photoYear} listing photo</span> : state.galleries?.[home.id] && <span>Photos</span>}
                  </div>
                </div>
              </button>
              <Save home={home} saved={state.saved.includes(home.id)} send={send} />
            </article>
          </div>
        )
      })}
      {visible.length < page.length && (
        <Button color="primary" variant="outline" size="lg" block onClick={() => setLimit(limit + 6)}>
          Show more homes
        </Button>
      )}
      {!isSaved && total > 12 && (
        <MoreHomes start={offset} length={page.length} total={total} busy={busy} autoLoad={autoLoad && !editing} send={send} />
      )}
    </>
  )
  if (fullscreen)
    return (
      <Dashboard
        searchId={searchId}
        result={result}
        send={send}
        exit={panel ? undefined : expand}
        map={selected || rows.length ? map : null}
        details={details}
        list={list}
        comparison={<Comparison result={result} send={send} />}
        footer={footer}
      />
    )
  return (
    <main className="scout">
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
              onClick={() => setEditor(editing ? undefined : 'all')}
            >
              <SlidersHorizontal />
            </Button>
          )}
          {saved.length > 1 && !compare && (
            <Button color="primary" variant="soft" onClick={() => send({ type: 'compare', scope: 'saved' })}>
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
          <Button color="primary" variant="solid" onClick={expand}>
            <Expand /> Dashboard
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
      {!compare && (
        <BuyerProfile
          result={result}
          send={send}
          editing={canGuide && editing}
          edit={canGuide ? setEditor : undefined}
        />
      )}
      {changes.length > 0 && <MoreMatches changes={changes} send={send} />}
      {canGuide && editor && (
        <Guidance
          key={editor}
          initialField={editor === 'all' ? undefined : editor}
          edit
          result={result}
          send={send}
          close={() => setEditor(undefined)}
        />
      )}
      {compare ? (
        <Comparison result={result} send={send} />
      ) : (
        <div className={'content' + (!rows.length ? ' empty' : '')}>
          {(selected || rows.length > 0) && map}
          <section className="homes">
            {selected ? (
              details
            ) : (
              <>
                {!isSaved && !editing && <AreaOverview result={result} send={send} />}
                {canGuide && !editing && verified > 0 && (
                  <Guidance edit={false} result={result} send={send} close={() => setEditor(undefined)} />
                )}
                {!rows.length && (
                  <div className="placeholder">
                    {isSaved
                      ? 'Use the heart on a home to save it here.'
                      : 'No homes match all of your requirements.'}
                  </div>
                )}
                {!isSaved && !editing && !changes.length && (
                  <Tradeoffs result={result} send={send} />
                )}
                {list}
              </>
            )}
          </section>
        </div>
      )}
      {footer}
    </main>
  )
}
