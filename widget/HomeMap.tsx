import { useEffect, useRef, useState } from 'react'
import { Map as MapLibre, Marker, LngLatBounds, NavigationControl } from 'maplibre-gl'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { LocateFixed } from 'lucide-react'
import { placesFor } from './places'
import type { Criteria, Match, SearchState } from '../contract'

type MapProps = {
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

export default function HomeMap({ rows, state, criteria, select }: MapProps) {
  const container = useRef<HTMLDivElement>(null)
  const instance = useRef<MapLibre | null>(null)
  const [failed, setFailed] = useState(false)
  const [fit, setFit] = useState(0)
  const [placeToggle, setPlaceToggle] = useState<{ layer: string; show: boolean }>()
  const selected = rows.find((row) => row.home.id === state.selected)
  const around = selected ? [selected] : rows
  const near = criteria.near ?? state.preferences.near
  const layer = (selected?.home.id ?? '') + '/' + (near ?? '')
  const showPlaces = placeToggle?.layer === layer ? placeToggle.show : !!(selected || near)
  const anchor = criteria.anchor ?? state.preferences.anchor
  const places = new Map(
    around.flatMap(({ home }) => placesFor(home, near)).map((place) => [place.source, place]),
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
  for (const { home } of around) bounds.extend([home.lng, home.lat])
  if (anchor) bounds.extend([anchor.lng, anchor.lat])
  if (showPlaces && (selected || near)) {
    for (const place of places.values()) bounds.extend([place.lng, place.lat])
  }
  const boundsKey = bounds.toString()
  useEffect(() => {
    instance.current?.fitBounds(bounds, {
      padding: { left: 50, top: 57, bottom: 52, right: 65 },
      maxZoom: selected ? 15 : 14,
      duration: 0,
    })
  }, [boundsKey, fit, state.selected])

  useEffect(() => {
    const map = instance.current
    if (!map) return
    const markers: Marker[] = []
    function add(element: HTMLElement, point: { lng: number; lat: number }) {
      markers.push(
        new Marker({ element, offset: element.dataset.status === 'selected' ? [0, -21] : [0, 0] })
          .setLngLat(point)
          .addTo(map!),
      )
    }
    if (showPlaces) {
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
      }
    }
    if (anchor) {
      const pin = document.createElement('span')
      pin.className = 'anchor-pin'
      pin.textContent = anchor.name
      add(pin, anchor)
    }
    const pins = around
      .map(({ home, unknown }, index) => {
        const pin = document.createElement('button')
        const saved = state.saved.includes(home.id)
        const active = state.selected === home.id
        const viewed = state.viewed.includes(home.id)
        pin.className = 'home-pin'
        pin.dataset.status = active ? 'selected' : saved ? 'saved' : viewed ? 'viewed' : 'default'
        pin.textContent =
          (saved ? '♥ ' : '') +
          (home.price === null ? String(index + 1) : compact.format(home.price)) +
          (unknown.length ? ' ?' : '')
        pin.title = home.address
        pin.setAttribute('aria-label', 'View ' + home.address + ' on map')
        pin.setAttribute('aria-pressed', String(active))
        pin.onclick = () => select(home.id)
        add(pin, home)
        return { pin, home, priority: active ? 2 : saved ? 1 : 0 }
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
    }
    declutter()
    map.on('moveend', declutter)
    return () => {
      map.off('moveend', declutter)
      markers.forEach((marker) => marker.remove())
    }
  }, [rows, state, select, showPlaces, near, anchor])

  return (
    <div className="map-shell">
      <div ref={container} className="map-canvas" />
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
            onClick={() => setFit(fit + 1)}
          >
            <LocateFixed />
          </Button>
          {places.size > 0 && (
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
