import { useState } from 'react'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { Input } from '@openai/apps-sdk-ui/components/Input'
import { Check, Plus, Undo2, X } from 'lucide-react'
import { roadRanges, type Action, type Criteria, type Result, type RoadRange } from '../../contract'
import { roadLabel } from '../../search/distance'
import { answerQuestion, lifestylePreview, walkablePlaces, type ChatQuestion } from '../../search/questions'
import { amenityFor } from '../amenities'
import { labels } from './BuyerProfile'
import './question-card.css'

type Props = {
  result: Result
  question?: ChatQuestion
  send: (action: Action) => void
  promptChat: (text: string) => void
}
const examples = {
  lifestyle: 'e.g. More space between homes',
  condo: 'Enter a home type',
  types: 'Enter another type or feature',
  year: 'Earliest year, e.g. 1975',
  beds: 'Minimum bedrooms',
  budget: 'e.g. $1.8M',
  distance: 'Distance in miles',
  quiet: 'Minimum miles from a highway',
  walkable: 'Nearby place, e.g. tennis court',
}

function MemoryChoices({ question: q, send }: { question: ChatQuestion; send: Props['send'] }) {
  const { filters, sameArea } = q.memory!
  const [editing, setEditing] = useState(false)
  const [selected, setSelected] = useState(filters)
  const entries = Object.entries(labels(filters))
    .filter(([k, value]) => k !== 'maxMiles' && value)
    .map(([k, value]) => ({
      key: k as keyof Criteria,
      label:
        String(value) +
        (k === 'near' && filters.maxMiles != null ? ' within ' + filters.maxMiles + ' mi' : ''),
    }))
  const fresh = () => send({ type: 'refine', skip: q.key })
  return (
    <div className="answer">
      <div className="between">
        <h3>{editing ? 'Which filters should we keep?' : q.title}</h3>
        <Button size="sm" color="primary" variant="ghost" uniform aria-label="Dismiss" onClick={fresh}>
          <X />
        </Button>
      </div>
      {editing ? (
        <div className="choices memory-edit">
          {entries.map(({ key, label }) => {
            const active = key in selected
            return (
              <Button
                key={key}
                color="primary"
                variant={active ? 'solid' : 'outline'}
                size="md"
                aria-pressed={active}
                onClick={() => {
                  const next = { ...selected }
                  for (const field of key === 'near' ? (['near', 'maxMiles'] as const) : [key]) {
                    if (active) delete next[field]
                    else if (field in filters) Object.assign(next, { [field]: filters[field] })
                  }
                  setSelected(next)
                }}
              >
                {active && <Check />}
                {label}
              </Button>
            )
          })}
        </div>
      ) : (
        <p>
          {entries.map((e) => e.label).join(' · ')}
          <br />
          <span className="muted">{q.detail}</span>
        </p>
      )}
      <div className="choices">
        <Button
          color="primary"
          size="md"
          disabled={!Object.keys(selected).length}
          onClick={() => send({ type: 'refine', criteria: selected, skip: 'intro:show' })}
        >
          {editing ? 'Apply filters' : sameArea ? 'Restore filters' : 'Use filters'}
        </Button>
        <Button
          color="primary"
          variant="outline"
          size="md"
          onClick={() => {
            setSelected(filters)
            setEditing(!editing)
          }}
        >
          {editing ? 'Cancel' : 'Edit filters'}
        </Button>
        <Button color="secondary" variant="ghost" size="md" onClick={fresh}>
          Start fresh
        </Button>
      </div>
    </div>
  )
}

function Choices({ result, question: q, send, promptChat }: Props & { question: ChatQuestion }) {
  const walkable = q.kind === 'walkable'
  const { criteria } = result
  const fixed = (near: string) =>
    (criteria.near === near && (criteria.maxMiles ?? Infinity) <= 0.5) ||
    criteria.proximity?.some((p) => p.near === near && (p.maxMiles ?? Infinity) < 0.5)
  const [chosen, setChosen] = useState<string[]>(() => walkable
    ? q.options.flatMap(({ near }) => near && (fixed(near) ||
        criteria.proximity?.some((p) => p.near === near && p.maxMiles === 0.5)) ? [near] : [])
    : [])
  const [custom, setCustom] = useState(false)
  const [text, setText] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [range, setRange] = useState<RoadRange>()
  if (q.kind === 'memory') return <MemoryChoices question={q} send={send} />
  const starter = q.key.startsWith('intro:')
  const lifestyle = q.kind === 'lifestyle'
  const freeway = chosen.includes('freeway')
  const other = custom && text.trim()
  const destinations = chosen.filter((v) => v !== 'freeway')
  const placesFull = (result.criteria.proximity?.length ?? 0) + destinations.length >= 8
  const values = lifestyle
    ? chosen.map((v) => (v === 'freeway' && range ? roadLabel(range) : v))
    : other
      ? [...chosen, other]
      : chosen
  const preview = lifestylePreview(q, values)
  const nearby = destinations.map((p) => (p === 'park' ? 'a park' : 'groceries')).join(' and ')
  const count =
    chosen.length && !other && q.options.every((o) => o.count != null)
      ? q.options.reduce((sum, option) => sum + (chosen.includes(option.label) ? option.count! : 0), 0)
      : undefined
  function apply(answers: string[]) {
    const action = answerQuestion(result, q, answers)
    if (action) send(action)
    else setInvalid(true)
  }
  return (
    <form
      className="answer"
      onSubmit={(e) => {
        e.preventDefault()
        if (lifestyle && custom) {
          const details = [
            freeway && (range ? roadLabel(range) + ' from the nearest highway' : 'away from highways'),
            nearby && 'within 0.5 mi of ' + nearby,
            other,
          ].filter(Boolean)
          if (other) promptChat('By “quiet and walkable” I mean ' + details.join(', '))
        } else apply(values)
      }}
    >
      <div className="between">
        <h3>{q.title}</h3>
        <Button
          size="sm"
          color="primary"
          variant="ghost"
          uniform
          aria-label="Dismiss"
          onClick={() => send({ type: 'refine', skip: q.key })}
        >
          <X />
        </Button>
      </div>
      <p className="muted">{q.detail}</p>
      <div className="choices">
        {lifestyle || walkable ? (
          q.options.map(({ label, near }) => {
            const key = near ?? 'freeway'
            const selected = chosen.includes(key)
            const Icon = selected ? Check : amenityFor(key)?.Icon
            const disabled = walkable
              ? fixed(key) || (!selected && walkablePlaces(criteria, [...chosen, key]).length > 8)
              : !selected && !!near && placesFull
            return (
              <Button
                key={key}
                size="md"
                color="primary"
                variant={selected ? 'solid' : 'outline'}
                aria-pressed={selected}
                disabled={disabled}
                onClick={() => {
                  if (!near) setRange(undefined)
                  setChosen(selected ? chosen.filter((v) => v !== key) : [...chosen, key])
                }}
              >
                {walkable && Icon && <Icon size={15} aria-hidden />}
                {label}
              </Button>
            )
          })
        ) : q.multiple ? (
          <>
            <select
              className="type-picker"
              aria-label="Home types"
              multiple
              size={q.options.length}
              value={chosen}
              onChange={(e) => setChosen(Array.from(e.currentTarget.selectedOptions, (o) => o.value))}
            >
              {q.options.map(({ label, count }) => (
                <option key={label} value={label}>
                  {label} · {count}
                </option>
              ))}
            </select>
            {q.options.map(({ label, count }) => (
              <label className="type-option" key={label}>
                <input
                  type="checkbox"
                  checked={chosen.includes(label)}
                  aria-label={label}
                  onChange={(e) =>
                    setChosen(e.target.checked ? [...chosen, label] : chosen.filter((v) => v !== label))
                  }
                />
                {label} <span className="muted">{count}</span>
              </label>
            ))}
          </>
        ) : (
          q.options.map(({ label, count }) => (
            <Button size="md" color="primary" variant="outline" key={label} onClick={() => apply([label])}>
              {starter && q.kind === 'budget' ? 'Up to ' : ''}
              {label}
              {starter && q.kind === 'beds' ? ' beds' : ''}
              {starter && count != null && (
                <span className="muted">
                  {' '}
                  · {count.toLocaleString('en-US')} {count === 1 ? 'sale' : 'sales'}
                </span>
              )}
            </Button>
          ))
        )}
        {q.kind !== 'walkable' && (
          <Button
            size="md"
            color="primary"
            variant="outline"
            aria-expanded={custom}
            selected={custom}
            onClick={() => {
              setCustom(!custom)
              setInvalid(false)
            }}
          >
            <Plus />
            Other
          </Button>
        )}
        {starter && (
          <Button
            size="md"
            color="secondary"
            variant="ghost"
            onClick={() => send({ type: 'refine', skip: q.key })}
          >
            {q.kind === 'budget' ? 'Not sure' : 'No preference'}
          </Button>
        )}
      </div>
      {lifestyle && freeway && (
        <div className="freeway-choice">
          <strong>{q.distanceTitle}</strong>
          <span className="muted">{q.distanceDetail}</span>
          <div className="choices">
            {roadRanges.map((option) => (
              <Button
                key={option}
                size="md"
                color="primary"
                variant={range === option ? 'solid' : 'outline'}
                aria-pressed={range === option}
                onClick={() => setRange(option)}
              >
                {roadLabel(option)}
              </Button>
            ))}
          </div>
        </div>
      )}
      {preview && !custom && (
        <div className="lifestyle-preview">
          {nearby && (
            <span className="muted">
              Within 0.5 mi of {nearby} in a straight line. Walking routes are unverified.
            </span>
          )}
          <div aria-live="polite">
            {preview.count ? (
              <Button type="submit" color="primary" size="md">
                Show {preview.count} {preview.count === 1 ? 'home' : 'homes'}
              </Button>
            ) : (
              <strong>No matches. Try another distance or remove a choice.</strong>
            )}
          </div>
        </div>
      )}
      {(custom || (q.multiple && !lifestyle)) && (
        <div className={walkable ? 'place-apply' : 'custom-answer'}>
          {walkable && <span className="muted" aria-live="polite">{chosen.length} selected</span>}
          {custom && (
            <Input
              aria-label="Custom answer"
              size="lg"
              maxLength={150}
              autoFocus
              value={text}
              placeholder={examples[q.kind]}
              invalid={invalid}
              onChange={(e) => {
                setText(e.currentTarget.value)
                setInvalid(false)
              }}
            />
          )}
          <Button type="submit" color="primary" size="md" disabled={lifestyle ? !other : !values.length}>
            {lifestyle ? 'Send to chat' : 'Apply'}
            {count != null && ' · ' + count + (count === 1 ? ' match' : ' matches')}
          </Button>
        </div>
      )}
      {invalid && <p role="alert">{q.multiple ? 'Choose a type that isn’t excluded.' : examples[q.kind]}</p>}
    </form>
  )
}

export function QuestionCard({ result, question, send, promptChat }: Props) {
  const { state, criteria, confirmed } = result
  const prior = state.history?.[0]
  const [reply, setReply] = useState<{ revision: number; skip: string }>()
  const acknowledged = reply && state.revision > reply.revision && state.skipped?.includes(reply.skip)
  const before = labels(prior?.base ?? {})
  const current = labels(criteria)
  const changed = Object.entries(current).flatMap(([field, label]) => {
    if (!prior || prior.revision + 1 !== state.revision || before[field as keyof typeof before] === label)
      return []
    if (field === 'proximity' && criteria.proximity?.length) {
      const groups = new Map<number | undefined, Set<string>>()
      for (const { near, maxMiles } of criteria.proximity) {
        const names = groups.get(maxMiles) ?? new Set<string>()
        names.add(amenityFor(near)?.label ?? near)
        groups.set(maxMiles, names)
      }
      return [...groups].map(([distance, names]) =>
        [...names].join(', ') + (distance == null ? '' : ' within ' + distance + ' mi'))
    }
    if (field === 'excludeTypes' && label === 'No Condo') return 'No condos'
    return label || 'Removed ' + before[field as keyof typeof before]
  })
  const replies: Record<string, string> = {
    'answered:condo': 'Yes, include condos',
    'answered:year': 'Yes, include older homes',
  }
  const summary =
    acknowledged && !reply.skip.startsWith('intro:')
      ? (replies[reply.skip] ?? 'Dismissed · You can still ask in chat')
      : changed.join(' · ')
  const placeSummary = !!summary && !!criteria.proximity?.length && before.proximity !== current.proximity
  return (
    <section className="chat-question" aria-label="Clarifying question">
      {(summary || prior || !question) && (
        <div className="between reply" role="status" data-places={placeSummary}>
          <span>
            {summary && (
              <strong>
                <Check size={15} aria-hidden />
                {summary}
              </strong>
            )}
            {!question?.key.startsWith('intro:') && (
              <span className="muted">
                {confirmed} {confirmed === 1 ? 'match' : 'matches'}
                {result.total != null &&
                  confirmed != null &&
                  result.total > confirmed &&
                  ' · ' + (result.total - confirmed) + ' unverified'}
              </span>
            )}
          </span>
          {prior && (
            <Button color="primary" variant="ghost" size="sm" onClick={() => send({ type: 'back' })}>
              <Undo2 />
              Go back
            </Button>
          )}
        </div>
      )}
      {question && (
        <Choices
          key={state.revision}
          result={result}
          question={question}
          promptChat={promptChat}
          send={(action) => {
            if (action.skip && !action.criteria) setReply({ revision: state.revision, skip: action.skip })
            send(action)
          }}
        />
      )}
    </section>
  )
}
