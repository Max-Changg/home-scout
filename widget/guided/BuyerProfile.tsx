import { Button } from '@openai/apps-sdk-ui/components/Button'
import { Check, ChevronDown, ChevronUp, Undo2, X } from 'lucide-react'
import { weightedFields, type Action, type Criteria, type Result } from '../../contract'
import { priorityFor } from './Priority'
import { conditionFields, conditionLabels } from './Conditions'
import { label, questions } from './questions'

export function labels(c: Criteria) {
  return {
    ...conditionLabels(c),
    bounds: c.bounds && 'Map area',
    similarTo: c.similarTo && 'Similar homes',
    proximity: c.proximity
      ?.map((p) => p.near + (p.maxMiles != null ? ' within ' + p.maxMiles + ' mi' : ''))
      .join(' · '),
    cities: c.cities?.join(', '),
    states: c.states?.join(', '),
    priceType: c.priceType,
    maxPrice: c.maxPrice != null && 'Up to $' + c.maxPrice.toLocaleString('en-US'),
    minBeds: c.minBeds && c.minBeds + '+ beds',
    minBaths: c.minBaths && c.minBaths + '+ baths',
    minYear: c.minYear && 'Built from ' + c.minYear,
    maxYear: c.maxYear && 'Built through ' + c.maxYear,
    minSqft: c.minSqft && c.minSqft.toLocaleString('en-US') + '+ ft²',
    near: c.near && 'Near ' + c.near,
    anchor: c.anchor?.name,
    maxMiles: c.maxMiles && 'Within ' + c.maxMiles + ' mi',
    minFreewayMiles: c.minFreewayMiles && c.minFreewayMiles + '+ mi from freeway',
    downstairs:
      c.downstairs === undefined ? undefined : c.downstairs ? 'Downstairs bedroom' : 'No downstairs bedroom',
    keywords: c.keywords?.join(', '),
  }
}

type Props = {
  result: Result
  send: (action: Action) => void
  editing: boolean
  edit?: (field?: keyof Criteria | 'all') => void
}

const starters = { cities: 'City', minBeds: 'Bedrooms', near: 'Near a place' } as const

function MoreMatches({ result, send }: Pick<Props, 'result' | 'send'>) {
  const { priorityGains, criteria, confirmed } = result
  if (!priorityGains || confirmed == null || confirmed >= 5) return null
  const names = labels(criteria)
  const fields = weightedFields.filter((key) => priorityGains[key] && names[key])
  if (!fields.length) return null
  return (
    <details className="priority-options" open key={result.state.revision}>
      <summary>Want more matches?</summary>
      <p>
        See how many more homes each change adds. High favors matches strongly. Low gives them a small boost.
      </p>
      {fields.map((field) => {
        const radius = (field === 'near' || field === 'anchor') && criteria.maxMiles != null
        const name = String(names[field]) + (radius ? ' · ' + criteria.maxMiles + ' mi' : '')
        return (
          <div key={field} className="between">
            <span>
              {name} <b>+{priorityGains[field]!.toLocaleString('en-US')}</b>
            </span>
            <div role="group" aria-label={'Adjust ' + name}>
              {(['high', 'low'] as const).map((level) => (
                <button
                  type="button"
                  key={level}
                  aria-label={'Make ' + name + ' ' + level + ' priority'}
                  onClick={() => send({ type: 'refine', priority: { field, level } })}
                >
                  {level === 'high' ? 'High' : 'Low'}
                </button>
              ))}
            </div>
          </div>
        )
      })}
    </details>
  )
}

export function BuyerProfile({ result, send, editing, edit }: Props) {
  const { state, criteria } = result
  const { preferences, inferred, temporary } = state
  const previous = state.history?.[0]
  const choices = questions(result)
  const filters = (source: Criteria, preferred: boolean) => {
    const values = labels(source)
    const prior = previous && (preferred ? previous.preferences : previous.base)
    const weights: Partial<Record<keyof Criteria, number>> = source.weights ?? {}
    // A ranking direction (e.g. more space) can be set without a threshold.
    const entries = Object.entries(values).filter(([key, value]) => key !== 'weights' && value)
    for (const key of ['maxPrice', 'minSqft', 'minYear', 'minFreewayMiles'] as const)
      if (weights[key] && source[key] == null) entries.push([key, label('weights', key)])
    return entries.map(([name, value]) => {
      const key = name as keyof Criteria
      const weight = weights[key]
      const directional = source[key] == null && weight
      const changed =
        prior &&
        state.revision === previous.revision + 1 &&
        (JSON.stringify(prior[key]) !== JSON.stringify(source[key]) ||
          weight !== (prior.weights as typeof weights | undefined)?.[key])
      const field = directional ? 'weights' : key
      const editable = editing && (field in conditionFields || choices.some((q) => q.key === field))
      const title =
        (preferred
          ? (directional ? weight : priorityFor(result, key)) >= 4
            ? 'High priority · '
            : 'Low priority · '
          : '') + value
      function remove() {
        if (directional) {
          const rest = { ...preferences.weights }
          delete rest[key as keyof typeof rest]
          send({
            type: 'refine',
            remove: ['weights'],
            preferences: Object.keys(rest).length ? { weights: rest } : {},
          })
          return
        }
        send({
          type: temporary ? 'explore' : 'refine',
          skip: temporary ? undefined : key,
          remove: [key],
          ...(preferred && key in criteria ? { criteria: state.base } : {}),
          ...(!preferred && !temporary && key in preferences ? { preferences } : {}),
        })
      }
      const removeLabel = 'Remove ' + (preferred && key in criteria ? 'preference ' : '') + value
      return (
        <div className="profile-chip" key={key} data-change={!!changed}>
          <button
            type="button"
            aria-label={editable ? 'Edit ' + title : removeLabel}
            onClick={editable ? () => edit?.(field) : remove}
          >
            {changed && <Check size={13} aria-label="Updated" />}
            <span className="chip-label">{title}</span>
            {!editable && <X size={14} aria-hidden />}
          </button>
          {editable && (
            <button type="button" aria-label={removeLabel} onClick={remove}>
              <X size={14} aria-hidden />
            </button>
          )}
        </div>
      )
    })
  }
  const required = filters(criteria, false)
  const preferred = temporary ? [] : filters(preferences, true)
  const start = !required.length && !preferred.length && !inferred.length && !previous
  if (start && (!edit || (!editing && state.skipped?.includes('starters')))) return null

  return (
    <section className="buyer-profile" aria-label="Buyer profile">
      {edit && (
        <div className="between profile-heading">
          <button type="button" aria-expanded={editing} onClick={() => edit(editing ? undefined : 'all')}>
            What matters to you
            {editing ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
          {previous && (
            <Button
              color="primary"
              variant="ghost"
              size="sm"
              aria-label="Undo last change"
              onClick={() => {
                edit()
                send({ type: 'recall', historyRevision: previous.revision })
              }}
            >
              <Undo2 aria-hidden /> Undo
            </Button>
          )}
          {start && !editing && (
            <Button
              color="primary"
              variant="ghost"
              size="sm"
              uniform
              aria-label="Dismiss starters"
              onClick={() => send({ type: 'refine', skip: 'starters' })}
            >
              <X aria-hidden />
            </Button>
          )}
        </div>
      )}
      {start && edit && !editing && (
        <div className="choices">
          {Object.entries(starters).map(([key, title]) => (
            <Button
              color="primary"
              size="sm"
              variant="outline"
              key={key}
              onClick={() => edit(key as keyof Criteria)}
            >
              {title}
            </Button>
          ))}
        </div>
      )}
      <div className="filters" aria-live="polite">
        {editing && required.length > 0 && <strong>Filters</strong>}
        {required}
        {editing && preferred.length > 0 && <strong>Preferences</strong>}
        {preferred}
      </div>
      {edit && !editing && <MoreMatches result={result} send={send} />}
      {editing && inferred.length > 0 && (
        <div className="between">
          <span className="muted">Unconfirmed · {inferred.join(' · ')}</span>
          <Button
            color="primary"
            variant="ghost"
            size="sm"
            onClick={() => send({ type: 'refine', inferred: [] })}
          >
            Clear
          </Button>
        </div>
      )}
    </section>
  )
}
