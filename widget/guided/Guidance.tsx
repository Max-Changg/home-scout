import { SchoolAnswers, schoolTarget } from './SchoolAnswers'
import { Conditions, conditionFields } from './Conditions'
import { useState } from 'react'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { Input } from '@openai/apps-sdk-ui/components/Input'
import { Check, ChevronDown, Plus, X } from 'lucide-react'
import type { Action, Criteria, Result } from '../../contract'
import { label, nextPrompt, promptAction, questions, type Question } from './questions'

type Props = {
  result: Result
  send: (action: Action) => void
  edit: boolean
  initialField?: keyof Criteria
  close: () => void
}

function initialValues(key: keyof Criteria, result: Result) {
  const c = { ...result.state.preferences, ...result.criteria }
  if (key === 'weights') return Object.keys(c.weights ?? {})
  if (key === 'proximity') return c.proximity?.map((p) => p.near.toLowerCase()) ?? []
  const value = c[key]
  if (typeof value === 'boolean') return [value ? 'Yes' : 'No']
  if (Array.isArray(value)) return value.map(String)
  return value === undefined ? [] : [String(value)]
}

function Answer({ result, send, edit, close, q }: Props & { q: Question }) {
  const multi = q.kind === 'multi'
  const [chosen, setChosen] = useState(() => initialValues(q.key, result))
  const { preferences } = result.state
  const weights: Partial<Record<keyof Criteria, number>> = preferences.weights ?? {}
  const [priority, setPriority] = useState(
    q.key in preferences ? (weights[q.key] ?? 1) : !(q.key in result.criteria) && q.prefer ? 1 : 0,
  )
  const prefer = priority > 0
  const [custom, setCustom] = useState(false)
  const [text, setText] = useState('')
  const [invalid, setInvalid] = useState(false)
  const options = Array.from(new Set([...q.choices.map(String), ...initialValues(q.key, result)]))
  function apply(values: string[]) {
    const action = promptAction(q, values, prefer, result)
    if (!action) {
      setInvalid(true)
      return
    }
    if (
      action.preferences &&
      q.key !== 'weights' &&
      q.key !== 'maxMiles' &&
      (priority > 1 || weights[q.key])
    ) {
      action.preferences.weights = { ...weights, [q.key]: priority }
    }
    send(action)
    close()
  }
  const showApply = multi || edit || custom
  return (
    <form
      className="answer"
      onSubmit={(e) => {
        e.preventDefault()
        const added = custom && text.trim() ? text.trim() : undefined
        apply(added ? (multi ? [...chosen, ...added.split(',')] : [added]) : chosen)
      }}
    >
      <div className="between">
        <h3>{q.title}</h3>
        {!edit && (
          <Button
            color="primary"
            size="sm"
            variant="ghost"
            onClick={() => send({ type: 'refine', skip: q.key })}
          >
            <X aria-hidden />
            Skip
          </Button>
        )}
      </div>
      <div className="choices">
        {options.map((value) => {
          const active = chosen.includes(value) && (multi || !custom)
          return (
            <Button
              key={value}
              size="md"
              color="primary"
              variant={active ? 'solid' : 'outline'}
              aria-pressed={active}
              onClick={() => {
                setInvalid(false)
                if (multi) setChosen(active ? chosen.filter((n) => n !== value) : [...chosen, value])
                else if (edit) {
                  setChosen([value])
                  setCustom(false)
                  setText('')
                } else apply([value])
              }}
            >
              {active && <Check />}
              <span className="chip-label">{label(q.key, value)}</span>
            </Button>
          )
        })}
        {q.kind !== 'fixed' && (
          <Button
            color="primary"
            size="md"
            variant={custom ? 'soft' : 'outline'}
            aria-pressed={custom}
            onClick={() => {
              setCustom(!custom)
              setInvalid(false)
            }}
          >
            <Plus />
            Other
          </Button>
        )}
        {showApply && !custom && (
          <Button color="primary" size="md" disabled={!chosen.length} type="submit">
            Apply
          </Button>
        )}
      </div>
      {custom && (
        <div className="custom-answer">
          <Input
            size="lg"
            autoFocus
            aria-label={q.key === 'weights' ? 'Custom priority' : 'Custom ' + q.field.toLowerCase()}
            value={text}
            inputMode={q.kind === 'number' ? 'decimal' : 'text'}
            maxLength={150}
            placeholder={
              q.key === 'maxPrice'
                ? 'e.g. 1,850,000'
                : q.kind === 'number'
                  ? 'Enter a number'
                  : q.key === 'weights'
                    ? 'Home feature, e.g. townhouse'
                    : 'Enter a place or feature'
            }
            onChange={(e) => {
              setText(e.currentTarget.value)
              setInvalid(false)
            }}
            invalid={invalid}
          />
          <Button
            color="primary"
            size="lg"
            type="submit"
            disabled={!text.trim() && (!multi || !chosen.length)}
          >
            Apply
          </Button>
        </div>
      )}
      {invalid && (
        <p role="alert">{q.kind === 'number' ? 'Enter a positive number.' : 'Choose fewer options.'}</p>
      )}
      <div className="strength">
        {q.key === 'weights' ? (
          <span>Choose one or more to rank higher. Unknown features stay unverified.</span>
        ) : q.key === 'maxMiles' ? (
          <span>{prefer ? 'Preferred' : 'Required'} · Straight-line distance</span>
        ) : (
          <div role="group" aria-label="Priority">
            <button type="button" aria-pressed={!prefer} onClick={() => setPriority(0)}>
              Must-have
            </button>
            <button type="button" aria-pressed={prefer && priority < 4} onClick={() => setPriority(1)}>
              Preference
            </button>
            <button type="button" aria-pressed={priority >= 4} onClick={() => setPriority(5)}>
              High priority
            </button>
          </div>
        )}
        {multi && q.key !== 'weights' && <span>Choose any that apply</span>}
      </div>
    </form>
  )
}

export default function Guidance(props: Props) {
  const { result, send, edit, close } = props
  const [field, setField] = useState<keyof Criteria | undefined>(props.initialField)
  const available = questions(result)
  const q = edit ? available.find((item) => item.key === field) : nextPrompt(result)
  const suggestion = result.suggestions?.find((item) => !result.state.skipped?.includes(item.label))
  if (!edit && schoolTarget(result)) return <SchoolAnswers {...props} />
  if (!edit && suggestion)
    return (
      <div className="guidance">
        <div className="between">
          <h3>{suggestion.label}</h3>
          <Button
            color="primary"
            size="sm"
            variant="ghost"
            onClick={() => send({ type: 'refine', skip: suggestion.label })}
          >
            <X aria-hidden />
            Skip
          </Button>
        </div>
        <Button
          color="primary"
          size="md"
          variant="outline"
          onClick={() => send({ ...suggestion.action, skip: suggestion.label })}
        >
          Add preference
        </Button>
      </div>
    )
  if (!q && !edit) return null
  return (
    <section className="guidance" aria-label={edit ? 'Edit search' : 'Refine your search'}>
      {edit && (
        <div className="between">
          <label className="field-select">
            <select
              aria-label="Search field"
              value={field ?? ''}
              onChange={(event) => setField(event.target.value as keyof Criteria)}
            >
              <option disabled value="">
                Choose a filter
              </option>
              {Object.entries(conditionFields).map(([key, title]) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
              {available.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.field}
                  {item.key in result.criteria
                    ? ' · required'
                    : item.key in result.state.preferences
                      ? ' · preferred'
                      : ''}
                </option>
              ))}
            </select>
            <ChevronDown size={15} aria-hidden />
          </label>
          <Button color="primary" variant="ghost" size="md" onClick={close}>
            Done
          </Button>
        </div>
      )}
      {edit && field && Object.hasOwn(conditionFields, field) && (
        <Conditions key={field} field={field as keyof typeof conditionFields} {...props} />
      )}
      {q && <Answer key={q.key + JSON.stringify(initialValues(q.key, result))} q={q} {...props} />}
    </section>
  )
}
