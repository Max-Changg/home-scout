import { amenityLabels } from '../search/destinations'
import {
  FerrisWheel, Footprints, GraduationCap, ShoppingBasket, TableTennis, TennisBall, Trees, Waves,
} from 'lucide-react'

type Kind = keyof typeof amenityLabels
const amenities: Record<Kind, { Icon: typeof Trees; color: string }> = {
  school: { Icon: GraduationCap, color: '#7836c4' },
  supermarket: { Icon: ShoppingBasket, color: '#095fd2' },
  park: { Icon: Trees, color: '#188034' },
  pool: { Icon: Waves, color: '#00768a' },
  trail: { Icon: Footprints, color: '#92601e' },
  playground: { Icon: FerrisWheel, color: '#bb3e75' },
  tennis: { Icon: TennisBall, color: '#b54511' },
  pickleball: { Icon: TableTennis, color: '#a0246e' },
}

export const amenityChoices = Object.keys(amenityLabels)

export function amenityFor(value: string) {
  const key = value.trim().toLowerCase() as Kind
  return Object.hasOwn(amenities, key) ? { ...amenities[key], label: amenityLabels[key] } : undefined
}
