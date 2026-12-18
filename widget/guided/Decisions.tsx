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
      onClick={() => send({ type: 'explore', criteria: { cities: [a.city] } })}
      aria-label={'Explore ' + a.city + ' sales'}
    >
      <span className="between">
        <b>{a.city}</b>
        <strong>{a.medianPrice === null ? 'Unknown' : dollars.format(a.medianPrice)}</strong>
      </span>
      <small>
        {[
          number.format(a.count) + (a.count === 1 ? ' sale' : ' sales'),
          a.medianSqft != null && number.format(a.medianSqft) + ' ft²',
          a.medianPricePerSqft != null && dollars.format(a.medianPricePerSqft) + '/ft²',
        ]
          .filter(Boolean)
          .join(' · ')}
      </small>
      {a.medianFreewayMiles != null && <small>Freeway · {a.medianFreewayMiles.toFixed(2)} mi</small>}
      {a.amenities?.map((p) => (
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
    <details className="city-summary">
      <summary>
        City medians
        <span>
          {areas
            .slice(0, 2)
            .map((a) => a.city + ' ' + (a.medianPrice === null ? '—' : compact.format(a.medianPrice)))
            .join(' · ')}
          {areas.length > 2 ? ' · +' + (areas.length - 2) : ''}
        </span>
      </summary>
      {body}
    </details>
  )
}

export function Tradeoffs({ result, send }: Props) {
  const { alternatives } = result
  if (!alternatives.length) return null
  const [first, ...rest] = alternatives
  const option = ({ count, gain, label, action }: Result['alternatives'][number]) => (
    <button key={label} className="between" onClick={() => send(action)}>
      <span>{label}</span>
      <b>
        {number.format(count)} {count === 1 ? 'match' : 'matches'}
        {gain != null && count > gain ? ' (+' + number.format(gain) + ')' : ''}
      </b>
    </button>
  )
  return (
    <div className="alternatives">
      <h3>Try one change</h3>
      {option(first)}
      {!!rest.length && (
        <details>
          <summary>
            {rest.length} more {rest.length === 1 ? 'option' : 'options'}
          </summary>
          {rest.map(option)}
        </details>
      )}
    </div>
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
    return 'Freeway distance ' + current.minFreewayMiles + ' → ' + next.minFreewayMiles + ' mi'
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

// Only explicit replacements can be applied. Dropping a filter remains a temporary preview.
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
