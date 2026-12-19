import { z } from 'zod'
import type { Home } from './contract'

export const photoInput = z
  .object({
    searchId: z.string().uuid(),
    id: z.string().min(1).max(150).describe('Original home ID from this search, even if the buyer moved on.'),
    source: z.string().max(550).url().describe('Exact property page with photos. Include the unit.'),
    year: z
      .number()
      .int()
      .min(1900)
      .max(new Date().getFullYear())
      .optional()
      .describe('Year of the gallery listing if confirmed. Never infer it from the sale date.'),
    listingId: z
      .string()
      .regex(/^[a-z0-9]{5,24}$/i)
      .optional()
      .describe('For individual Redfin photos, the MLS number confirmed on the source page.'),
    photos: z
      .array(
        z
          .object({
            url: z.string().url().max(650),
            room: z.enum([
              'Exterior',
              'Kitchen',
              'Living room',
              'Dining room',
              'Bedroom',
              'Bathroom',
              'Office',
              'Other interior',
            ]),
          })
          .strict(),
      )
      .max(6)
      .optional()
      .describe(
        'Only photos you opened and visually confirmed in the exact gallery. Use original links without tracking or signatures. Omit if unavailable.',
      ),
  })
  .strict()

// Accept a complete property path, never an address in a query string or another unit's slug.
export function gallery(home: Home, input: Omit<z.infer<typeof photoInput>, 'searchId'>) {
  const page = new URL(input.source)
  const [street, unit] = home.address.toLowerCase().split(/\s*#\s*/)
  const slug = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
  const city = slug(home.city)
  const address = slug(street)
  const zip = home.source.match(/\/(\d{5})\/?$/)?.[1]
  const path = page.pathname.toLowerCase().replace(/\/$/, '')
  const site = page.hostname.replace(/^www\./, '')
  const https = (url: URL) => url.protocol === 'https:' && !url.username && !url.password && !url.port
  const local = address + (unit ? '-' + slug(unit) : '')
  const full = local + '-' + city + '-ca-' + zip
  const redfinUnit = unit ? '/unit-' + slug(unit) : ''
  const match =
    (site === 'redfin.com' &&
      path.match(/^(.*)\/home\/\d+$/)?.[1] === '/ca/' + city + '/' + address + '-' + zip + redfinUnit) ||
    (site === 'coldwellbankerhomes.com' &&
      path.match(/^(.*)\/pid_\d+$/)?.[1] === '/ca/' + city + '/' + local) ||
    (site === 'homes.com' &&
      path.match(/^\/property\/([^/]+)\/[a-z0-9]+$/)?.[1] === local + '-' + city + '-ca') ||
    (site === 'compass.com' && path.match(/^\/homedetails\/([^/]+)\/[a-z0-9]+_pid$/)?.[1] === full) ||
    (site === 'zillow.com' &&
      path.match(/^\/homedetails\/([^/]+)\/\d+_zpid$/)?.[1]?.replace(/-(apt|unit)-/, '-') === full)
  if (!zip || !match || !https(page))
    throw Error('Use a supported listing page matching the exact street, unit, city and ZIP where present.')
  page.search = ''
  page.hash = ''
  // An unrelated CDN hit is not evidence of a match. Keep the source even when all photos fail.
  const photos = (input.photos ?? []).filter(({ url: link }) => {
    const url = new URL(link)
    if (!https(url) || url.search || url.hash || !/\.(jpg|jpeg|webp|png)$/i.test(url.pathname)) return false
    if (site === 'homes.com' && url.hostname === 'images.homes.com')
      return url.pathname
        .split('/')
        .at(-1)!
        .startsWith(local + '-' + city + '-ca-')
    if (site === 'redfin.com' && url.hostname === 'ssl.cdn-redfin.com' && input.listingId) {
      const listing = url.pathname.match(
        /^\/photo\/\d+\/[a-z0-9]+\/\d+\/(?:genMid\.)?([a-z0-9]+)_\d+(?:_\d+)?\.jpg$/i,
      )?.[1]
      return listing?.toUpperCase() === input.listingId.toUpperCase()
    }
    return false
  })
  return { source: page.href, year: input.year, photos }
}
