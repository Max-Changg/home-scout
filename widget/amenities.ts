import {
  FerrisWheel, Footprints, GraduationCap, ShoppingBasket, TableTennis, TennisBall, Trees, Waves,
} from 'lucide-react'

const amenities = {
  school: { label: 'Schools', Icon: GraduationCap, color: '#7836c4' },
  supermarket: { label: 'Groceries', Icon: ShoppingBasket, color: '#095fd2' },
  park: { label: 'Parks', Icon: Trees, color: '#188034' },
  pool: { label: 'Pools', Icon: Waves, color: '#00768a' },
  trail: { label: 'Trails', Icon: Footprints, color: '#92601e' },
  playground: { label: 'Playgrounds', Icon: FerrisWheel, color: '#bb3e75' },
  tennis: { label: 'Tennis', Icon: TennisBall, color: '#b54511' },
  pickleball: { label: 'Pickleball', Icon: TableTennis, color: '#a0246e' },
}

export const amenityChoices = Object.keys(amenities)

export function amenityFor(value: string) {
  const key = value.trim().toLowerCase()
  return Object.hasOwn(amenities, key) ? amenities[key as keyof typeof amenities] : undefined
}
