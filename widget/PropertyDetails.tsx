import { ExternalLink } from '@openai/apps-sdk-ui/components/Icon'
import { hoaLabel } from '../search/hoa'
import type { Gallery, Home } from '../contract'

function yesNo(value?: boolean) {
  return value == null ? null : value ? 'Yes' : 'No'
}

export function PropertyDetails({ home, galleries }: { home: Home; galleries?: Gallery[] }) {
  const f = home.features
  if (!f) return null
  const interiors = f.interiors?.filter(
    ({ url }) => !galleries?.some((gallery) => gallery.photos.some((photo) => photo.url === url)),
  )
  const facts = [
    ['Stories', f.stories],
    ['Bedroom', f.bedroom],
    ['Layout', f.layout],
    ['Outdoor space', f.outdoor],
    [
      home.type === 'Single family' ? 'Lot size' : 'Parcel size',
      f.lot && f.lot.toLocaleString('en-US') + ' ft²',
    ],
    ['Garage', f.garage === false ? 'No' : f.garageDetail ?? yesNo(f.garage)],
    ['Parking', f.parking],
    ['Fireplace', yesNo(f.fireplace)],
    ['Basement', yesNo(f.basement)],
    ['Waterfront', yesNo(f.waterfront)],
    ['Pool', f.pool],
    ['Cooling', f.cooling],
    ['Heating', f.heating && f.heating[0].toUpperCase() + f.heating.slice(1)],
    ['HOA at sale', hoaLabel(home) ?? (home.type === 'Condo' || home.type === 'Townhouse' ? 'Unknown' : null)],
  ].filter(([, value]) => value != null)
  if (!facts.length && !f.updates && !f.listing && !interiors?.length) return null
  return (
    <section className="property-details" aria-label="Property details">
      <h3>Property details</h3>
      <div className="muted">
        {f.listingYear ? f.listingYear + ' listing · ' : 'Sale records · '}Current condition unknown
      </div>
      {f.updates && <p>{f.updates}</p>}
      {!!interiors?.length && (
        <div className="interiors">
          {interiors.map(({ room, url }) => (
            <a href={url} key={url} target="_blank" rel="noreferrer">
              <img
                loading="lazy"
                referrerPolicy="no-referrer"
                src={url}
                alt=""
                onError={(e) => {
                  e.currentTarget.hidden = true
                }}
              />
              <span>
                {room} · {f.listingYear} <ExternalLink />
              </span>
            </a>
          ))}
        </div>
      )}
      <dl>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {f.hoaIncludes && (
        <p>
          Reported HOA coverage includes {f.hoaIncludes}.{' '}
          {f.hoaIncludesSource && (
            <a href={f.hoaIncludesSource} target="_blank" rel="noreferrer">
              Coverage source <ExternalLink />
            </a>
          )}
        </p>
      )}
      {f.hoaPeriodSource && (
        <p>
          <a href={f.hoaPeriodSource} target="_blank" rel="noreferrer">
            Monthly fee source <ExternalLink />
          </a>
        </p>
      )}
      {f.listing && (
        <a href={f.listing} target="_blank" rel="noreferrer">
          View historical listing <ExternalLink />
        </a>
      )}
    </section>
  )
}
