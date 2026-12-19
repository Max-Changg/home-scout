import { coverageNote, outsideCoverage } from '../coverage'
import './styles.css'
import { useState, type ReactNode } from 'react'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { StreetView, type LoadView } from './StreetView'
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
import { Images, MapPin, SlidersHorizontal } from 'lucide-react'
import { destinationsFor, matchingPlaces, placesFor } from './places'
import { photoReplyGuidance, type Gallery, type Action, type Criteria, type Home, type Match, type Result } from '../contract'
import Dashboard from './Dashboard'
import HomeMap, { homeLabel, placeLabel } from './HomeMap'
import { BuyerProfile, labels } from './guided/BuyerProfile'
import Guidance from './guided/Guidance'
import { Research } from './guided/Research'
import { AreaOverview, Tradeoffs, MoreMatches, flexibleChanges } from './guided/Decisions'

type Props = {
  searchId?: string
  result: Result
  send: (action: Action) => void
  fullscreen: boolean
  panel: boolean
  loadView: LoadView
  findPhotos?: (prompt: string) => void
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

function PropertyPhoto({ home }: { home: Home }) {
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  if (failed) return null
  const { lat, lng } = home
  const box = [lng - 0.00065, lat - 0.00029, lng + 0.00065, lat + 0.00029].map((n) => n.toFixed(6)).join(',')
  const src =
    home.image ??
    'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox=' +
      box +
      '&bboxSR=4326&imageSR=3857&format=jpg&size=480,270&f=image'
  return (
    <figure className="property-photo">
      <img
        src={src}
        referrerPolicy="no-referrer"
        alt={home.image ? home.address : 'Aerial view of the area near ' + home.address}
        onError={() => setFailed(true)}
        onLoad={() => setReady(true)}
      />
      <figcaption>
        {ready ? (home.image ? 'Property photo' : 'Aerial view nearby · USDA / USGS') : 'Loading image…'}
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

export function ListingPhotos({ gallery }: { gallery: Gallery }) {
  const { source, year, photos } = gallery
  return (
    <div className="listing-photos">
      <a href={source} target="_blank" rel="noreferrer">
        {new URL(source).hostname.replace(/^www\./, '')} · {year || 'Year unknown'} <ExternalLink />
      </a>
      {photos.length > 0 && (
        <div className="room-grid">
          {photos.map((photo) => <RoomPhoto key={photo.url} photo={photo} />)}
        </div>
      )}
    </div>
  )
}

function photoPrompt(home: Home) {
  const zip = home.source.match(/\/(\d{5})\/?$/)?.[1]
  const address = [home.address, home.city, [home.state, zip].filter(Boolean).join(' ')].join(', ')
  return (
    'Find interior photos of ' +
    address +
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
  findPhotos,
  map,
}: {
  result: Result
  match: Match
  saved: boolean
  send: Send
  loadView: LoadView
  findPhotos?: (prompt: string) => void
  dashboard: boolean
  map: ReactNode
}) {
  const { home, reasons, unknown, conflicts } = match
  const galleries = result.state.galleries?.[home.id]
  const places = matchingPlaces(home, destinationsFor(result.criteria, result.state.preferences))
  const recommendation = result.recommendations?.find((item) => item.id === home.id)
  const otherReasons = reasons.filter((line) => !recommendation?.reason.includes(line))
  const [reason, setReason] = useState('')
  const expanded = dashboard && !!result.state.activeTab
  const preview = dashboard && !expanded
  return (
    <article className={'detail' + (expanded ? ' property' : '')}>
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
        {dashboard ? (
          <PropertyPhoto home={home} />
        ) : (
          home.image && <img src={home.image} alt={home.address} />
        )}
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
          {preview && (
            <Button color="primary" onClick={() => send({ type: 'open', id: home.id })}>
              <Expand /> Open home
            </Button>
          )}
          <StreetView home={home} load={loadView} />
          <Button
            color="secondary"
            variant="outline"
            disabled={!findPhotos}
            onClick={() => findPhotos?.(photoPrompt(home))}
          >
            <Images size={16} /> Find photos
          </Button>
        </div>
        {galleries && (
          <section aria-label="Listing photos" className="photo-sources">
            <strong>{saved ? 'Photo links saved with this home' : 'Listing photos'}</strong>
            {galleries.map((gallery) => (
              <ListingPhotos key={gallery.source + gallery.year} gallery={gallery} />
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
        {!preview && <Research result={result} home={home} send={send} expanded={expanded} />}
      </div>
      <div>
        {expanded && map}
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
        {expanded && (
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
        <div className="between actions">
          <div className="choices">
            <a href={home.source} target="_blank" rel="noreferrer">
              Property source <ExternalLink />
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

export default function App({
  searchId,
  result,
  send,
  fullscreen,
  panel,
  expand,
  loadView,
  findPhotos,
}: Props) {
  const { state, criteria, saved, matches } = result
  const [limit, setLimit] = useState(3)
  const [editor, setEditor] = useState<keyof Criteria | 'all'>()
  const editing = !!editor
  const isSaved = state.mode === 'saved'
  const compare = state.mode === 'compare'
  const rows = isSaved ? saved : matches
  const selected = result.selected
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
  const select = (match: Match) => {
    const target = match.number && !isSaved ? Math.floor((match.number - 1) / 12) * 12 : undefined
    send({ type: 'select', id: match.home.id, offset: target })
  }
  const page = isSaved ? saved : rows.slice(0, 12)
  const visible = fullscreen ? page : page.slice(0, limit)
  const unsupported = [...new Set([...outsideCoverage(criteria), ...outsideCoverage(state.preferences)])]
  const canGuide = !isSaved && !compare && !selected && !state.temporary
  const changes = canGuide && !editing && offset === 0 && verified < 5 ? flexibleChanges(result) : []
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
      findPhotos={findPhotos}
      dashboard={fullscreen}
      map={map}
    />
  )
  const list = (
    <>
      {visible.map((match, i) => {
        const { home } = match
        return (
          <div key={home.id}>
            {!isSaved && offset + i === verified && <h3>Needs verification</h3>}
            <article className="row">
              <button className="summary" onClick={() => select(match)}>
                {home.image && <img src={home.image} alt="" />}
                <div>
                  <Facts home={home} label={homeLabel(match, state)} />
                  <div className="hint">
                    {recommendationHint(result, match)}
                    {state.viewed.includes(home.id) && <span>Viewed</span>}
                    {state.galleries?.[home.id] && <span>Photos</span>}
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
      {!isSaved && (offset > 0 || offset + page.length < total) && visible.length === page.length && (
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
  )
  const undoHide = (
    <>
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
        undoHide={undoHide}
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
      {(state.temporary || !!state.history?.length) && (
        <div className="between notice">
          {state.temporary ? 'Exploring changes' : 'Filters updated'}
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
      {canGuide && editing && (
        <details className="memory">
          <summary>Search memory</summary>
          <p className="muted">
            This search only · {state.viewed.length} viewed · {state.dismissed.length} hidden ·{' '}
            {state.saved.length} saved
          </p>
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
                    setEditor(undefined)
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
                {!isSaved && !editing && offset === 0 && <AreaOverview result={result} send={send} />}
                {canGuide && !editing && verified > 0 && offset === 0 && (
                  <Guidance edit={false} result={result} send={send} close={() => setEditor(undefined)} />
                )}
                {!rows.length && (
                  <div className="placeholder">
                    {isSaved
                      ? 'Use the heart on a home to save it here.'
                      : 'No homes match all of your requirements.'}
                  </div>
                )}
                {!isSaved && !editing && offset === 0 && !changes.length && (
                  <Tradeoffs result={result} send={send} />
                )}
                {list}
              </>
            )}
            {undoHide}
          </section>
        </div>
      )}
      {footer}
    </main>
  )
}
