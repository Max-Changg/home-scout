import { Button } from '@openai/apps-sdk-ui/components/Button'
import type { Action, Criteria, Result } from '../../contract'
import './decisions.css'

type Props = { result: Result; send: (action: Action) => void }
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })
const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
})
const compact = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 2,
})

export function AreaOverview({ result, send, expanded = false }: Props & { expanded?: boolean }) {
  const areas = result.areas ?? []
  if (!areas.length) return expanded ? <p>No area sales to compare yet.</p> : null
  const rows = areas.map((a) => (
    <button
      key={a.city}
      className="city-sale"
      onClick={() => send({ type: 'refine', criteria: { cities: [a.city] } })}
      title={'Show only ' + a.city + ' sales'}
    >
      <span className="between">
        <b>{a.city}</b>
        <strong>{a.medianPrice === null ? 'Unknown' : (expanded ? dollars : compact).format(a.medianPrice)}</strong>
      </span>
      {expanded ? (
        <small>
          {[
            number.format(a.count) + (a.count === 1 ? ' sale' : ' sales'),
            a.medianSqft != null && number.format(a.medianSqft) + ' ft²',
            a.medianPricePerSqft != null && dollars.format(a.medianPricePerSqft) + '/ft²',
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
      ) : (
        <small>Avg. per sq ft: {a.averagePricePerSqft == null ? '—' : dollars.format(a.averagePricePerSqft)}</small>
      )}
      {expanded && a.medianFreewayMiles != null && <small>Highway · {a.medianFreewayMiles.toFixed(2)} mi</small>}
      {expanded && a.amenities?.map((p) => (
        <small key={p.name}>
          {p.name} · {p.medianMiles.toFixed(2)} mi{p.count < a.count && ' (' + p.count + ' measured)'}
        </small>
      ))}
    </button>
  ))
  const body = (
    <>
      <p className="muted">
        Medians for confirmed matches. Distances are straight lines. Select a city to try it.
      </p>
      {rows}
    </>
  )
  if (expanded)
    return (
      <>
        <h3>Median sale price by city</h3>
        {body}
      </>
    )
  return (
    <section className="city-summary">
      <h3>Median sale price by city</h3>
      <p className="muted">Based on sales matching your filters.</p>
      <div className="city-grid">{rows}</div>
    </section>
  )
}

export function Tradeoffs({ result, send }: Props) {
  const { alternatives, state, criteria } = result
  const undo = !state.temporary && !!state.history?.length
  const radius = alternatives.find(({ action }) => action.criteria?.maxMiles != null)
  const destination = [criteria.near, criteria.anchor?.name].filter(Boolean).join(' and ')
  // Relaxing the radius is a subset of removing it. Equal gains mean the same homes.
  const options = alternatives.filter(({ action, gain }) =>
    !(action.remove?.includes('maxMiles') && radius && radius.gain === gain),
  )
  if (!options.length && !undo) return null
  return (
    <section className="alternatives">
      <div className="between">
        <h3>{options.length ? 'Expand your search' : 'Search updated'}</h3>
        {undo && (
          <Button color="primary" variant="ghost" size="sm" onClick={() => send({ type: 'back' })}>
            Undo
          </Button>
        )}
      </div>
      <div className="change-options">
        {options.map(({ label, gain, count, action }) => (
          <button key={label} onClick={() => send(action)}>
            {action.remove?.includes('maxMiles') && destination
              ? 'Any distance to ' + destination
              : action.criteria?.maxPrice != null
                ? 'Up to ' + budgetLabel(action.criteria.maxPrice)
                : label}
            <b>{number.format(gain ?? count)} {gain != null ? 'more' : 'matches'}</b>
          </button>
        ))}
      </div>
    </section>
  )
}

function budgetLabel(price: number) {
  return price % 10000 === 0 ? compact.format(price) : dollars.format(price)
}

function describeChange(current: Criteria, next: Criteria) {
  if (next.maxPrice != null && current.maxPrice != null)
    return 'Budget ' + budgetLabel(current.maxPrice) + ' → ' + budgetLabel(next.maxPrice)
  if (next.minBeds != null) return 'Bedrooms ' + current.minBeds + '+ → ' + next.minBeds + '+'
  if (next.minBaths != null) return 'Bathrooms ' + current.minBaths + '+ → ' + next.minBaths + '+'
  if (next.minSqft != null)
    return 'Floor area ' + number.format(current.minSqft!) + ' → ' + number.format(next.minSqft) + ' ft²'
  if (next.minFreewayMiles != null)
    return 'Highway distance ' + current.minFreewayMiles + ' → ' + next.minFreewayMiles + ' mi'
  if (next.maxMiles != null)
    return (
      'Distance to ' +
      [current.near, current.anchor?.name].filter(Boolean).join(' and ') +
      ' ' +
      current.maxMiles +
      ' → ' +
      next.maxMiles +
      ' mi'
    )
  if (next.cities) return 'Also include ' + next.cities.at(-1)
}

// Only show concrete replacement values here.
export function flexibleChanges({ alternatives, criteria }: Result) {
  return alternatives.flatMap(({ action, gain, count }) => {
    if (!action.criteria || action.remove || !gain || gain <= 0) return []
    const title = describeChange(criteria, action.criteria)
    return title ? [{ title, criteria: action.criteria, gain, count }] : []
  })
}

export function MoreMatches({
  changes,
  send,
}: {
  changes: ReturnType<typeof flexibleChanges>
  send: Props['send']
}) {
  return (
    <details className="more-matches" open>
      <summary>Want more matches?</summary>
      <p>Change one filter and keep the rest. You can undo it.</p>
      {changes.map(({ title, criteria, gain, count }) => (
        <div key={title} className="between">
          <div>
            <strong>{title}</strong>
            <p>
              +{number.format(gain)} {gain === 1 ? 'match' : 'matches'} · {number.format(count)} total
            </p>
          </div>
          <Button
            color="primary"
            size="sm"
            variant="outline"
            aria-label={'Make flexible · ' + title}
            onClick={() => send({ type: 'refine', criteria })}
          >
            Make flexible
          </Button>
        </div>
      ))}
    </details>
  )
}
