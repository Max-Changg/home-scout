import { useEffect, useRef, useState } from 'react'
import { Map as MapLibre, Marker, LngLatBounds, NavigationControl } from 'maplibre-gl'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { LocateFixed } from 'lucide-react'
import { destinationsFor, matchingPlaces } from './places'
import './map.css'
import type { Action, Bounds, Criteria, Match, Result, SearchState } from '../contract'

type MapProps = {
  dashboard: boolean
  searchId?: string
  result?: Result
  send?: (action: Action) => void
  rows: Match[]
  state: SearchState
  criteria: Criteria
  select: (match: Match) => void
}

const money = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 2,
})

export function homeLabel(match: Match, state: SearchState) {
  if (match.number) return String(match.number)
  const index = state.saved.indexOf(match.home.id)
  return index >= 0 ? 'S' + (index + 1) : undefined
}

export const placeLabel = (index: number) =>
  index < 26 ? String.fromCharCode(65 + index) : 'P' + (index + 1)

// Liberty includes highway shields, street names and airport markers at neighborhood zoom levels.
function applyRoadStyle(map: MapLibre) {
  const dark = document.documentElement.dataset.theme === 'dark'
  map.setStyle('https://tiles.openfreemap.org/styles/liberty', {
    diff: false,
    transformStyle: (_, style) => {
      for (const layer of style.layers) {
        const id = layer.id
        if (id === 'highway-shield-non-us') layer.minzoom = 12
        if (id === 'highway-name-major') layer.minzoom = 11
        if (id === 'highway-name-minor') layer.minzoom = 13
        if (!dark) continue
        if (layer.type === 'background') layer.paint = { 'background-color': '#253144' }
        if (layer.type === 'fill') {
          const color = /park|grass|wood|cemetery|pitch/.test(id)
            ? '#203f3b'
            : /water/.test(id)
              ? '#112b49'
              : /aeroway|building/.test(id)
                ? '#364359'
                : '#293548'
          layer.paint = { ...layer.paint, 'fill-color': color, 'fill-outline-color': color }
        }
        if (layer.type === 'line') {
          const color = id.includes('casing')
            ? '#1b2535'
            : /motorway$/.test(id)
              ? '#9eacbd'
              : /trunk_primary|motorway_link/.test(id)
                ? '#75869d'
                : /secondary_tertiary|aeroway/.test(id)
                  ? '#566881'
                  : /waterway/.test(id)
                    ? '#183959'
                    : '#414f65'
          layer.paint = { ...layer.paint, 'line-color': color }
        }
        if (layer.type === 'symbol' && layer.layout?.['text-field'] && !id.includes('shield')) {
          layer.paint = {
            ...layer.paint,
            'text-color': id.startsWith('label_') ? '#eef2fa' : '#cbd6e6',
            'text-halo-color': '#202b3c',
            'text-halo-width': 1.4,
          }
        }
      }
      return style
    },
  })
}

export default function HomeMap({ dashboard, searchId, rows, state, criteria, select, result, send }: MapProps) {
  const container = useRef<HTMLDivElement>(null)
  const instance = useRef<MapLibre | null>(null)
  const [failed, setFailed] = useState(false)
  const [fit, setFit] = useState(0)
  const [placeToggle, setPlaceToggle] = useState<{ layer: string; show: boolean }>()
  const [viewport, setViewport] = useState<Bounds>()
  const [choices, setChoices] = useState<{ matches: Match[]; trigger: HTMLButtonElement }>()
  // The dashboard preview shares the results camera. Only a full property needs its own map.
  const preview = dashboard && !state.activeTab && state.mode === 'results' && !!result?.extent
  const selected = preview ? undefined : result?.selected ?? rows.find((row) => row.home.id === state.selected)
  const around = selected ? [selected] : rows
  const destinations = destinationsFor(criteria, state.preferences)
  const near = destinations.join(' · ')
  const overview = !selected && state.mode === 'results' && result?.extent ? result : undefined
  const mapped = overview
    ? [...rows, ...(overview.mapExtras ?? [])].sort((a, b) => a.number! - b.number!)
    : around
  const layer = (selected?.home.id ?? '') + '/' + (near ?? '')
  const showPlaces =
    placeToggle?.layer === layer ? placeToggle.show : !!(selected || (near && rows.length === result?.total))
  const anchor = criteria.anchor ?? state.preferences.anchor
  const places = new Map(
    around.flatMap(({ home }) => matchingPlaces(home, destinations)).map((place) => [place.source, place]),
  )

  useEffect(() => {
    let map: MapLibre
    try {
      map = new MapLibre({
        container: container.current!,

        dragRotate: false,
        scrollZoom: false,
        attributionControl: { compact: true },
      })
    } catch {
      setFailed(true)
      return
    }
    applyRoadStyle(map)
    instance.current = map
    map.addControl(new NavigationControl({ showCompass: false }))
    const observer = new MutationObserver(() => applyRoadStyle(map))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    map.on('movestart', () => setChoices(undefined))
    const resize = new ResizeObserver(() => map.resize())
    resize.observe(container.current!)
    map.on('error', () => {
      if (!map.getStyle()?.layers?.length) setFailed(true)
    })
    return () => {
      resize.disconnect()
      observer.disconnect()
      instance.current = null
      map.remove()
    }
  }, [])

  // Keep the current camera when cards are saved or reranked.
  const bounds = new LngLatBounds()
  if (overview?.extent) {
    const { west, east, south, north } = overview.extent
    bounds.extend([west, south]).extend([east, north])
  } else for (const { home } of around) bounds.extend([home.lng, home.lat])
  if (anchor) bounds.extend([anchor.lng, anchor.lat])
  if (showPlaces && (selected || (near && rows.length === result?.total))) {
    for (const place of places.values()) bounds.extend([place.lng, place.lat])
  }
  const boundsKey = bounds.toString()
  type Camera = { key: string; center: [number, number]; zoom: number; viewport?: Bounds }
  const camera = useRef<Camera | undefined>(undefined)
  const storageKey = 'scout-camera-' + searchId + '-' + state.mode
  useEffect(() => {
    const map = instance.current
    if (!map) return
    let previous = camera.current
    if (!selected) {
      try {
        previous = JSON.parse(sessionStorage.getItem(storageKey) || 'null')
      } catch {
        /* Sandbox. */
      }
    }
    if (!selected && previous?.key === boundsKey) {
      map.jumpTo({ center: previous.center, zoom: previous.zoom })
      setViewport(previous.viewport)
    } else {
      setViewport(undefined)
      map.fitBounds(bounds, {
        padding: { left: 44, top: selected ? 64 : 46, bottom: selected ? 55 : 35, right: 51 },
        maxZoom: selected ? 15 : 14,
        duration: 0,
      })
    }
    if (selected) return
    const remember = (event: { originalEvent?: unknown }) => {
      if (!event.originalEvent) return
      const area = map.getBounds()
      camera.current = {
        key: boundsKey,
        center: map.getCenter().toArray(),
        zoom: map.getZoom(),
        viewport: {
          west: area.getWest(),
          east: area.getEast(),
          north: area.getNorth(),
          south: area.getSouth(),
        },
      }
      setViewport(camera.current.viewport)
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(camera.current))
      } catch {
        /* Retain in memory. */
      }
    }
    map.on('moveend', remember)
    return () => {
      map.off('moveend', remember)
    }
  }, [boundsKey, fit, selected?.home.id, storageKey])

  useEffect(() => {
    const map = instance.current
    if (!map) return
    const markers: Marker[] = []
    const numbered: Marker[] = []
    function add(element: HTMLElement, point: { lng: number; lat: number }) {
      markers.push(
        new Marker({ element, offset: element.dataset.status === 'selected' ? [0, -21] : [0, 0] })
          .setLngLat(point)
          .addTo(map!),
      )
    }
    if (showPlaces && (!overview || rows.length === result?.total)) {
      let index = 0
      for (const place of places.values()) {
        const pin = document.createElement('a')
        pin.className = 'place-pin'
        pin.title = place.name
        pin.href = place.source
        pin.target = '_blank'
        pin.rel = 'noopener noreferrer'
        pin.textContent = selected ? placeLabel(index++) : ''
        if (!selected) pin.classList.add('dot')
        pin.setAttribute('aria-label', place.name)
        add(pin, place)
        if (selected) numbered.push(markers.at(-1)!)
      }
    }
    if (anchor) {
      const pin = document.createElement('span')
      pin.className = 'anchor-pin'
      pin.textContent = anchor.name
      add(pin, anchor)
    }
    setChoices(undefined)
    const pins = mapped.map((match) => {
      const { home, unknown } = match
      const saved = state.saved.includes(home.id)
      const active = state.selected === home.id
      const viewed = state.viewed.includes(home.id)
      const pin = document.createElement('button')
      const label = homeLabel(match, state)
      pin.className = 'home-pin'
      pin.dataset.status = active ? (preview ? 'preview' : 'selected') : saved ? 'saved' : viewed ? 'viewed' : 'default'
      const number = document.createElement('span')
      number.textContent = label ?? '•'
      pin.append(number)
      pin.title =
        home.address +
        (saved ? ' · Saved' : viewed ? ' · Viewed' : '') +
        (unknown.length ? ' · Needs verification' : '')
      const price = label && home.price != null ? money.format(home.price) : undefined
      const median = result?.areas?.find((area) => area.city === home.city)?.medianPrice
      if (price && home.price != null && home.priceType === 'sold' && median != null && median > 0) {
        const difference = home.price - median
        const band = Math.abs(difference) <= median * 0.05 ? 'near' : difference < 0 ? 'below' : 'above'
        pin.dataset.band = band
        pin.title +=
          ' · ' +
          price +
          ' · ' +
          (band === 'near' ? 'within 5% of' : band) +
          ' the ' +
          money.format(median) +
          ' median for matching sales in ' +
          home.city
      }
      pin.setAttribute('aria-label', 'View home ' + (label ?? '') + ', ' + pin.title)
      pin.setAttribute('aria-pressed', String(active))
      pin.onclick = (event) => {
        // Keyboard activation identifies a single home, even in a stack.
        if (event.detail && !selected) {
          const hits = document.elementsFromPoint(event.clientX, event.clientY)
          const matches = pins
            .filter((item) => item.pin === pin || hits.includes(item.pin))
            .map((item) => item.match)
          if (matches.length > 1) {
            setChoices({ matches, trigger: pin })
            return
          }
        }
        setChoices(undefined)
        select(match)
      }
      add(pin, home)
      if (price && !selected) pin.dataset.price = price
      return { match, pin }
    })
    function declutter() {
      if (!selected) {
        const labels: { pin?: HTMLElement; x: number; y: number; half: number }[] = []
        const { clientWidth: w, clientHeight: h } = map!.getContainer()
        const visible: { pin: HTMLElement; x: number; y: number; half: number }[] = []
        for (const { match, pin } of pins) {
          const { x, y } = map!.project(match.home)
          const half = pin.offsetWidth / 2
          if (x >= -half && y >= -14 && x <= w + half && y <= h + 14) {
            labels.push({ pin, x, y, half })
            if (pin.dataset.price) visible.push({ pin, x, y, half })
          } else pin.removeAttribute('data-visible')
        }
        // Reserve numbers first. Revealing a price never moves its number or a neighbor.
        const showPrices = map!.getZoom() >= 12
        // Allow 64px beyond the number for the compact price and padding.
        const priceHalf = 32
        for (const { pin, x, y, half } of visible) {
          const center = x + half + priceHalf + 1
          const atEdge = center + priceHalf >= w - (y < 110 ? 50 : 2)
          const fits =
            showPrices &&
            !atEdge &&
            y >= 17 &&
            y <= h - 50 &&
            center - priceHalf > (y < 70 ? 55 : 2) &&
            !(viewport && y > h - 82 && Math.abs(center - w / 2) < 80 + priceHalf) &&
            // A price beside a stack could be mistaken for another sale.
            !labels.some((l) => l.pin && l.pin !== pin && Math.abs(l.x - x) <= l.half && Math.abs(l.y - y) <= 14) &&
            !labels.some((l) => Math.abs(l.x - center) < l.half + priceHalf && Math.abs(l.y - y) < 30)
          pin.toggleAttribute('data-visible', fits)
          pin.toggleAttribute('data-edge', atEdge)
          if (fits) labels.push({ x: center, y, half: priceHalf })
        }
        return
      }
      // Keep each numbered label tied to the actual place when two schools are close together.
      const center = map!.project(selected.home)
      const placed: { x: number; y: number }[] = []
      for (const marker of numbered) {
        const point = map!.project(marker.getLngLat())
        let { x, y } = point
        let shift = 0
        while (
          (Math.abs(center.x - x) < 54 && Math.abs(center.y - 21 - y) < 28) ||
          placed.some((p) => Math.abs(p.x - x) < 26 && Math.abs(p.y - y) < 26)
        ) {
          const distance = 26 * (1 + Math.floor(shift / 4))
          const angle = (shift++ * Math.PI) / 2
          x = point.x + Math.round(Math.sin(angle) * distance)
          y = point.y + Math.round(Math.cos(angle) * distance)
        }
        placed.push({ x, y })
        marker.setOffset([x - point.x, y - point.y])
        const style = marker.getElement().style
        style.setProperty('--leader-angle', Math.atan2(point.y - y, point.x - x) + 'rad')
        style.setProperty('--leader-length', Math.max(0, Math.hypot(point.x - x, point.y - y) - 12) + 'px')
      }
    }
    declutter()
    map.on('moveend', declutter)
    return () => {
      map.off('moveend', declutter)
      markers.forEach((marker) => marker.remove())
    }
  }, [rows, state, select, showPlaces, near, anchor, viewport])

  const mapView = (
    <div className="map-shell" data-dense={mapped.length > 24}>
      {overview && mapped.length > 0 && mapped.length < (overview.total ?? 0) && (
        <span className="map-range">
          Homes {mapped[0].number}–{mapped.at(-1)?.number} of {overview.total?.toLocaleString('en-US')}
        </span>
      )}
      <div ref={container} className="map-canvas" />
      {viewport && overview && (
        <button
          className="scout-area"
          onClick={() => send?.({ type: 'refine', criteria: { bounds: viewport } })}
        >
          Search this area
        </button>
      )}
      {failed ? (
        <p role="status">The map couldn’t load. You can still explore the homes below.</p>
      ) : (
        <div className="map-tools">
          <Button
            color="primary"
            variant="ghost"
            size="lg"
            uniform
            aria-label="Fit homes on map"
            onClick={() => {
              if (!selected) {
                camera.current = undefined
                try {
                  sessionStorage.removeItem(storageKey)
                } catch {
                  /* Sandbox. */
                }
              }
              setFit(fit + 1)
            }}
          >
            <LocateFixed />
          </Button>
          {places.size > 0 && (!overview || rows.length === result?.total) && (
            <Button
              color="primary"
              variant="ghost"
              size="lg"
              aria-pressed={showPlaces}
              onClick={() => setPlaceToggle({ layer, show: !showPlaces })}
            >
              <span className="place-key" />
              <span className="chip-label">{near || 'Nearby'}</span>
            </Button>
          )}
        </div>
      )}
    </div>
  )
  if (!choices) return mapView
  const closeChoices = () => {
    setChoices(undefined)
    choices.trigger.focus({ preventScroll: true })
  }
  return (
    <>
      {mapView}
      <section
        className="home-choices"
        aria-label="Homes at this point"
        onKeyDown={(event) => {
          if (event.key === 'Escape') closeChoices()
        }}
      >
        <button aria-label="Close home choices" onClick={closeChoices}>Close</button>
        <strong>Homes at this point</strong>
        {choices.matches.map((match, index) => (
          <button
            key={match.home.id}
            data-home-id={match.home.id}
            autoFocus={index === 0}
            onClick={() => {
              setChoices(undefined)
              select(match)
            }}
          >
            <span className="home-number">{homeLabel(match, state)}</span>
            <span>{match.home.address}</span>
            {match.home.price != null && <b>{money.format(match.home.price)}</b>}
          </button>
        ))}
      </section>
    </>
  )
}
