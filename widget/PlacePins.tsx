import type { Map as MapLibre, Marker } from 'maplibre-gl'
import { createPortal } from 'react-dom'
import {
  FerrisWheel, Footprints, GraduationCap, MapPin, ShoppingBasket, TableTennis, TennisBall, Trees, Waves,
} from 'lucide-react'
import { schoolKind } from '../search/destinations'
import { miles } from '../search/distance'
import type { Match, Place } from '../contract'

const categories = {
  school: [GraduationCap, '#7836c4'],
  supermarket: [ShoppingBasket, '#095fd2'],
  park: [Trees, '#188034'],
  pool: [Waves, '#00768a'],
  trail: [Footprints, '#92601e'],
  playground: [FerrisWheel, '#bb3e75'],
  tennis: [TennisBall, '#b54511'],
  pickleball: [TableTennis, '#a0246e'],
  place: [MapPin, '#525866'],
} as const

function category(place: Place, destinations: string[]) {
  if (schoolKind(place.kind)) return 'school'
  // A municipal park can be represented by one of its activities.
  const targets = destinations.map((name) => name.trim().toLowerCase())
  if (targets.includes('park') && !targets.includes(place.kind) && /\bpark\b/i.test(place.name))
    return 'park'
  return Object.hasOwn(categories, place.kind) ? place.kind as keyof typeof categories : 'place'
}

export function placePin(place: Place, destinations: string[], match?: Match, letter?: string) {
  const kind = category(place, destinations)
  const [Icon, color] = categories[kind]
  const pin = document.createElement('a')
  pin.className = 'place-pin'
  pin.style.color = color
  pin.href = place.source
  pin.target = '_blank'
  pin.rel = 'noopener noreferrer'
  const distance = match ? miles(match.home, place).toFixed(2) + ' mi' : ''
  const from = match?.number ? ' from #' + match.number : ''
  const label = kind === 'place' ? place.name : kind[0].toUpperCase() + kind.slice(1) + ' · ' + place.name
  const detail = distance && distance + from + ' (straight line)'
  pin.setAttribute('aria-label', [letter, label, detail].filter(Boolean).join(' · '))
  const content = createPortal(
    <>
      <Icon size={16} strokeWidth={2.45} />
      {letter && <span className="place-letter">{letter}</span>}
      <span className="place-name">{place.name}</span>
    </>,
    pin,
    place.source,
  )
  return { place, pin, content }
}

type Box = { x: number; y: number; half: number }

export function layoutPlaces(map: MapLibre, markers: Marker[], occupied: Box[], detail: boolean) {
  if (!markers.length) return
  const canvas = map.getContainer()
  const { width: w, height: h, left, top } = canvas.getBoundingClientRect()
  const controls = Array.from(
    canvas.parentElement!.querySelectorAll('.map-tools, .scout-area, .maplibregl-ctrl'),
    (el) => el.getBoundingClientRect(),
  )
  const blocked = (x: number, y: number, half: number) =>
    controls.some((b) => x + half > b.left - left && x - half < b.right - left &&
      y + 14 > b.top - top && y - 14 < b.bottom - top)
  const tipWidth = Math.min(230, w - 16)
  const margin = tipWidth / 2 + 8
  const icons = []
  // Homes and prices have priority. Keep overview icons within one pin of their location.
  for (const marker of markers) {
    const point = map.project(marker.getLngLat())
    const pin = marker.getElement()
    let { x, y } = point
    if (x < 0 || y < 0 || x > w || y > h) {
      marker.setOffset([0, 0])
      pin.style.display = 'none'
      pin.removeAttribute('data-name')
      continue
    }
    const crowded = () =>
      x < 13 || y < 13 || x > w - 13 || y > h - 13 || blocked(x, y, 14) ||
      occupied.some((b) => Math.abs(b.x - x) < b.half + 14 && Math.abs(b.y - y) < 28)
    for (let i = 0; i < (detail ? 40 : 16) && crowded(); i++) {
      const radius = (detail ? 30 : 14) * (1 + Math.floor(i / 8))
      x = point.x + Math.round(Math.sin(i * Math.PI / 4) * radius)
      y = point.y + Math.round(Math.cos(i * Math.PI / 4) * radius)
    }
    const hide = !detail && crowded()
    pin.style.display = hide ? 'none' : ''
    if (hide) {
      pin.removeAttribute('data-name')
      continue
    }
    const icon = { x, y, half: 12 }
    occupied.push(icon)
    icons.push({ pin, icon })
    marker.setOffset([x - point.x, y - point.y])
    pin.style.setProperty('--leader-angle', Math.atan2(point.y - y, point.x - x) + 'rad')
    pin.style.setProperty('--leader-length', Math.max(0, Math.hypot(point.x - x, point.y - y) - 12) + 'px')
    pin.style.setProperty('--tip-width', tipWidth + 'px')
    pin.style.setProperty('--tip-offset', Math.max(margin - x, Math.min(0, w - margin - x)) + 'px')
    pin.toggleAttribute('data-below', y < 85)
  }
  // Reserve all icons before showing names, so text never hides another place.
  for (const { pin, icon } of icons) {
    const { x, y } = icon
    const half = pin.querySelector<HTMLElement>('.place-name')!.offsetWidth / 2
    const cy = y + 22
    const fits =
      map.getZoom() >= 11.6 &&
      x > half && x + half < w && y > 0 && cy < h - 35 &&
      !blocked(x, cy, half) &&
      !occupied.some((b) => b !== icon && Math.abs(b.x - x) < b.half + half + 4 && Math.abs(b.y - cy) < 24)
    pin.toggleAttribute('data-name', fits)
    if (fits) occupied.push({ x, y: cy, half })
  }
}
