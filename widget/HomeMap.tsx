import { useEffect, useRef, useState } from 'react'
import { Map as MapLibre, Marker, LngLatBounds, NavigationControl } from 'maplibre-gl'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { LocateFixed } from 'lucide-react'
import { destinationsFor, matchingPlaces } from './places'
import './map.css'
import type { Action, Bounds, Criteria, Match, Result, SearchState, Pin } from '../contract'

type MapProps = {
  searchId?: string
  group?: Pin
  showGroup?: (group: Pin) => void
  result?: Result
  send?: (action: Action) => void
  rows: Match[]
  state: SearchState
  criteria: Criteria
  select: (id: string) => void
}

const compact = new Intl.NumberFormat('en-US', {
  notation: 'compact',
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 2,
})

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

export default function HomeMap({
  searchId,
  rows,
  state,
  criteria,
  select,
  result,
  send,
  group,
  showGroup,
}: MapProps) {
  const container = useRef<HTMLDivElement>(null)
  const instance = useRef<MapLibre | null>(null)
  const [failed, setFailed] = useState(false)
  const [fit, setFit] = useState(0)
  const [placeToggle, setPlaceToggle] = useState<{ layer: string; show: boolean }>()
  const [viewport, setViewport] = useState<Bounds>()
  const selected = result?.selected ?? rows.find((row) => row.home.id === state.selected)
  const around = selected ? [selected] : rows
  const destinations = destinationsFor(criteria, state.preferences)
  const near = destinations.join(' · ')
  const overview = !selected && state.mode === 'results' && result?.extent ? result : undefined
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
  }, [boundsKey, fit, state.selected, storageKey])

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
        pin.textContent = selected ? String(++index) : ''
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
    const points: Pin[] =
      overview?.pins ??
      around.map(({ home, unknown }) => ({
        lat: home.lat,
        lng: home.lng,
        id: home.id,
        price: home.price,
        address: home.address,
        unknown: !!unknown.length,
        count: 1,
      }))
    const pins = points
      .flatMap((point, index) => {
        const pin = document.createElement('button')
        if (point.bounds) {
          const bounds = point.bounds
          pin.className = 'scout-cluster'
          pin.textContent = point.count.toLocaleString('en-US')
          pin.setAttribute('aria-label', 'Explore ' + point.count + ' homes in this area')
          if (showGroup && point.preview?.length) {
            pin.setAttribute('aria-pressed', String(point === group))
            pin.onclick = () => showGroup(point)
          } else if (point.count === result?.total) {
            pin.setAttribute('aria-label', 'View sales at this location')
            pin.onclick = () => document.querySelector<HTMLElement>('.row .summary')?.focus()
          } else pin.onclick = () => send?.({ type: 'refine', criteria: { bounds } })
          add(pin, point)
          return []
        }
        const id = point.id!
        const saved = state.saved.includes(id)
        const active = state.selected === id
        const viewed = state.viewed.includes(id)
        pin.className = 'home-pin'
        pin.dataset.status = active ? 'selected' : saved ? 'saved' : viewed ? 'viewed' : 'default'
        pin.textContent =
          (saved ? '♥ ' : '') +
          (point.price == null ? String(index + 1) : compact.format(point.price)) +
          (point.unknown ? ' ?' : '')
        pin.title = point.address! + (saved ? ' · Saved' : viewed ? ' · Viewed' : '')
        pin.setAttribute('aria-label', 'View ' + point.address + ' on map')
        pin.setAttribute('aria-pressed', String(active))
        pin.onclick = () => select(id)
        add(pin, point)
        return [{ pin, home: point, priority: active ? 2 : saved ? 1 : 0 }]
      })
      .sort((a, b) => b.priority - a.priority)
    // Keep crowded homes discoverable as dots rather than stacking opaque labels.
    function declutter() {
      const labels: { x: number; y: number }[] = []
      for (const { home, pin } of pins) {
        const p = map!.project(home)
        const crowded = labels.some((l) => Math.abs(l.x - p.x) < 78 && Math.abs(l.y - p.y) < 34)
        pin.classList.toggle('crowded', crowded)
        if (!crowded) labels.push(p)
      }
      if (!selected) return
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
  }, [rows, state, select, showPlaces, near, anchor, group, showGroup])

  return (
    <div className="map-shell">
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
}
