import { useState } from 'react'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { Input } from '@openai/apps-sdk-ui/components/Input'
import { Check, Plus, Undo2, X } from 'lucide-react'
import type { Action, Result } from '../../contract'
import { answerQuestion, type ChatQuestion } from '../../search/questions'
import { labels } from './BuyerProfile'
import './question-card.css'

type Props = { result: Result; question?: ChatQuestion; send: (action: Action) => void }
const examples = {
  condo: 'Enter a home type',
  types: 'Enter another type or feature',
  year: 'Earliest year, e.g. 1975',
  beds: 'Minimum bedrooms',
  budget: 'e.g. $1.8M',
  distance: 'Distance in miles',
  quiet: 'Minimum miles from a freeway',
  walkable: 'Nearby place, e.g. tennis court',
}

function Choices({ result, question: q, send }: Props & { question: ChatQuestion }) {
  const [chosen, setChosen] = useState<string[]>([])
  const [custom, setCustom] = useState(false)
  const [text, setText] = useState('')
  const [invalid, setInvalid] = useState(false)
  const other = custom && text.trim()
  const values = other ? [...chosen, other] : chosen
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
        apply(values)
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
        {q.multiple ? (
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
          q.options.map(({ label }) => (
            <Button size="md" color="primary" variant="outline" key={label} onClick={() => apply([label])}>
              {label}
            </Button>
          ))
        )}
        <Button
          size="md"
          color="primary"
          variant="outline"
          aria-expanded={custom}
          onClick={() => {
            setCustom(!custom)
            setInvalid(false)
          }}
        >
          <Plus />
          Other
        </Button>
      </div>
      {(custom || q.multiple) && (
        <div className="custom-answer">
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
          <Button type="submit" color="primary" size="md" disabled={!values.length}>
            Apply{count != null && ' · ' + count + (count === 1 ? ' match' : ' matches')}
          </Button>
        </div>
      )}
      {invalid && <p role="alert">{q.multiple ? 'Choose a type that isn’t excluded.' : examples[q.kind]}</p>}
    </form>
  )
}

export function QuestionCard({ result, question, send }: Props) {
  const { state, criteria, confirmed } = result
  const prior = state.history?.[0]
  const [reply, setReply] = useState<{ revision: number; skip: string }>()
  const acknowledged = reply && state.revision > reply.revision && state.skipped?.includes(reply.skip)
  const before = labels(prior?.base ?? {})
  const changed = Object.entries(labels(criteria)).flatMap(([field, label]) => {
    if (!prior || prior.revision + 1 !== state.revision || before[field as keyof typeof before] === label)
      return []
    if (field === 'excludeTypes' && label === 'No Condo') return 'No condos'
    return label || 'Removed ' + before[field as keyof typeof before]
  })
  const replies: Record<string, string> = {
    'answered:condo': 'Yes, include condos',
    'answered:year': 'Yes, include older homes',
    'answered:quiet': 'No minimum freeway distance',
  }
  const summary = acknowledged
    ? (replies[reply.skip] ?? 'Dismissed · Edit anytime in Profile')
    : changed.join(' · ')
  return (
    <section className="chat-question" aria-label="Clarifying question">
      {(summary || prior || !question) && (
        <div className="between reply" role="status">
          <span>
            {summary && (
              <strong>
                <Check size={15} aria-hidden />
                {summary}
              </strong>
            )}
            <span className="muted">
              {confirmed} {confirmed === 1 ? 'match' : 'matches'}
              {result.total != null &&
                confirmed != null &&
                result.total > confirmed &&
                ' · ' + (result.total - confirmed) + ' unverified'}
            </span>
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
          send={(action) => {
            if (action.skip && !action.criteria) setReply({ revision: state.revision, skip: action.skip })
            send(action)
          }}
        />
      )}
    </section>
  )
}
