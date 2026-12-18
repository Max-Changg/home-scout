import { useState } from 'react'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { Input } from '@openai/apps-sdk-ui/components/Input'
import type { Action, Criteria, Result } from '../../contract'
import { label } from './questions'

export const conditionFields = {
  budget: 'Flexible budget',
  excludeTypes: 'Exclude home types',
  anyProximity: 'Either destination',
  relativeTo: 'Compare with a home',
}
type Field = keyof typeof conditionFields
type Props = { field: Field; result: Result; send: (action: Action) => void; close: () => void }

function displayAmount(amount?: number) {
  return amount == null ? '' : label('maxPrice', amount)
}

export function conditionLabels(c: Criteria) {
  const b = c.budget,
    r = c.relativeTo
  const priorities: Partial<Record<keyof Criteria, string>> = {
    maxPrice: 'Price',
    minSqft: 'Space',
    minYear: 'Year',
    minFreewayMiles: 'Freeway distance',
    minBeds: 'Beds',
    minBaths: 'Baths',
    keywords: 'Features',
    near: 'Location',
    proximity: 'Nearby places',
    anyProximity: 'Either destination',
    cities: 'City',
    downstairs: 'Downstairs bedroom',
    anchor: 'Distance',
    maxYear: 'Year',
    budget: 'Budget',
    excludeTypes: 'Excluded types',
    relativeTo: 'Relative size or price',
  }
  return {
    budget:
      b &&
      displayAmount(b.target) +
        ' · ' +
        displayAmount(b.ceiling) +
        (b.minBeds ? ' for ' + b.minBeds + '+ beds' : ' stretch'),
    excludeTypes: c.excludeTypes?.map((t) => 'No ' + t).join(' · '),
    anyProximity: c.anyProximity
      ?.map((p) => p.near + (p.maxMiles != null ? ' ≤ ' + p.maxMiles + ' mi' : ''))
      .join(' or '),
    relativeTo:
      r &&
      [
        r.minSavings != null && displayAmount(r.minSavings) + '+ less',
        r.minExtraSqft != null && r.minExtraSqft + '+ more ft²',
      ]
        .filter(Boolean)
        .join(' · '),
    weights:
      c.weights &&
      Object.entries(c.weights)
        .map(([key, n]) => (priorities[key as keyof Criteria] ?? key) + ' ×' + n)
        .join(' · '),
  }
}

function amount(value: string) {
  const match = value
    .trim()
    .toLowerCase()
    .match(/^\$?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)([mk]?)$/)
  if (!match) return NaN
  return Number(match[1].replaceAll(',', '')) * (match[2] === 'm' ? 1e6 : match[2] === 'k' ? 1e3 : 1)
}

export function Conditions({ field, result, send, close }: Props) {
  const c = { ...result.state.preferences, ...result.criteria }
  const [excludeTypes, setExcluded] = useState(c.excludeTypes ?? [])
  const [prefer, setPrefer] = useState(field in result.state.preferences)
  const [error, setError] = useState('')
  const [count, setCount] = useState(Math.max(2, c.anyProximity?.length ?? 0))
  const homes = new Map([...result.saved, ...result.matches].map((m) => [m.home.id, m.home.address]))
  if (c.relativeTo && !homes.has(c.relativeTo.id)) homes.set(c.relativeTo.id, 'Previous reference home')
  function submit(data: FormData) {
    const value = (name: string) => String(data.get(name) ?? '').trim()
    let patch: Criteria
    if (field === 'budget') {
      const target = amount(value('target')),
        ceiling = amount(value('ceiling'))
      const minBeds = value('minBeds') ? Number(value('minBeds')) : undefined
      if (!(target > 0 && ceiling >= target && Number.isFinite(ceiling)))
        return setError('Enter a target and an equal or higher maximum.')
      if (minBeds != null && (!Number.isInteger(minBeds) || minBeds < 1))
        return setError('Use a whole number of bedrooms.')
      patch = { budget: { target, ceiling, minBeds } }
    } else if (field === 'excludeTypes') {
      if (!excludeTypes.length) return setError('Choose a home type to exclude.')
      patch = { excludeTypes }
    } else if (field === 'anyProximity') {
      const anyProximity: Criteria['anyProximity'] = []
      for (let i = 0; i < count; i++) {
        const near = value('near' + i),
          distance = value('miles' + i)
        if (!near && !distance) continue
        if (!near || (distance && (!Number.isFinite(Number(distance)) || Number(distance) < 0)))
          return setError('Enter a destination and a valid radius in miles.')
        anyProximity.push({ near, maxMiles: distance ? Number(distance) : undefined })
      }
      if (!anyProximity.length) return setError('Enter at least one destination.')
      patch = { anyProximity }
    } else {
      const id = value('reference')
      const minSavings = value('savings') ? amount(value('savings')) : undefined
      const minExtraSqft = value('extra') ? Number(value('extra')) : undefined
      if (
        !id ||
        (minSavings == null && minExtraSqft == null) ||
        [minSavings, minExtraSqft].some((n) => n != null && (!Number.isFinite(n) || n <= 0))
      )
        return setError('Choose a home and enter savings or extra floor area above zero.')
      patch = { relativeTo: { id, minSavings, minExtraSqft } }
    }
    send({
      type: 'refine',
      remove: field === 'budget' ? ['maxPrice', 'budget'] : [field],
      ...(prefer ? { preferences: patch } : { criteria: patch }),
    })
    close()
  }
  function input(name: string, title: string, initial?: number | string, placeholder?: string) {
    return (
      <label style={{ display: 'grid', gap: 4, minWidth: 0, flex: 1, fontSize: 13 }}>
        {title}
        <Input
          name={name}
          defaultValue={initial ?? ''}
          placeholder={placeholder}
          maxLength={150}
          inputMode={
            name.startsWith('near') || ['savings', 'target', 'ceiling'].includes(name) ? 'text' : 'decimal'
          }
        />
      </label>
    )
  }
  return (
    <form
      className="answer"
      onSubmit={(e) => {
        e.preventDefault()
        submit(new FormData(e.currentTarget))
      }}
    >
      {field === 'budget' && (
        <>
          <div className="choices">
            {input('target', 'Target', c.budget?.target ?? c.maxPrice, '$2M')}
            {input('ceiling', 'Maximum', c.budget?.ceiling, '$2.3M')}
          </div>
          {input('minBeds', 'Minimum beds above target (optional)', c.budget?.minBeds, 'Any')}
        </>
      )}
      {field === 'excludeTypes' && (
        <div className="choices">
          {[...new Set(['Condo', 'Townhouse', 'Single family', ...(c.excludeTypes ?? [])])].map((type) => (
            <Button
              key={type}
              type="button"
              color="primary"
              variant={excludeTypes.includes(type) ? 'solid' : 'outline'}
              aria-pressed={excludeTypes.includes(type)}
              onClick={() =>
                setExcluded(
                  excludeTypes.includes(type)
                    ? excludeTypes.filter((t) => t !== type)
                    : [...excludeTypes, type],
                )
              }
            >
              {type}
            </Button>
          ))}
        </div>
      )}
      {field === 'anyProximity' && (
        <>
          <p>Match any one place. Distances are straight-line miles.</p>
          {Array.from({ length: count }, (_, i) => (
            <div className="choices" key={i}>
              {input(
                'near' + i,
                'Place ' + (i + 1),
                c.anyProximity?.[i]?.near,
                i === 0 ? 'Tennis' : 'Groceries',
              )}
              {input('miles' + i, 'Radius ' + (i + 1) + ' (mi)', c.anyProximity?.[i]?.maxMiles, 'Any')}
            </div>
          ))}
          {count < 8 && (
            <Button color="primary" variant="ghost" type="button" onClick={() => setCount(count + 1)}>
              Add another place
            </Button>
          )}
        </>
      )}
      {field === 'relativeTo' && (
        <>
          <select
            aria-label="Reference home"
            name="reference"
            style={{ width: '100%', paddingBlock: 8 }}
            defaultValue={c.relativeTo?.id ?? ''}
          >
            <option value="">Choose a saved home or result</option>
            {Array.from(homes, ([id, address]) => (
              <option value={id} key={id}>
                {address}
              </option>
            ))}
          </select>
          <div className="choices">
            {input('savings', 'At least $ less', c.relativeTo?.minSavings)}
            {input('extra', 'At least ft² more', c.relativeTo?.minExtraSqft)}
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="between" style={{ marginTop: 10 }}>
        <div className="strength">
          <div role="group" aria-label="Priority">
            <button type="button" aria-pressed={!prefer} onClick={() => setPrefer(false)}>
              Must-have
            </button>
            <button type="button" aria-pressed={prefer} onClick={() => setPrefer(true)}>
              Preference
            </button>
          </div>
        </div>
        <Button type="submit" color="primary">
          Apply
        </Button>
      </div>
    </form>
  )
}
