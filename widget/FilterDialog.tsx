import { useEffect, useRef, useState } from 'react'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { Input } from '@openai/apps-sdk-ui/components/Input'
import { ChevronRight, X } from 'lucide-react'
import type { Action, Result } from '../contract'
import { setDistance, updateRooms, type FilterRow } from './filters'
import { FieldEditor } from './guided/Guidance'
import { questions } from './guided/questions'

type EditorProps = {
  result: Result
  row: FilterRow
  apply: (action: Action) => void
}

function Rooms({ result, row, apply }: EditorProps) {
  const source = row.preferred ? result.state.preferences : result.criteria
  const [rooms, setRooms] = useState({ minBeds: source.minBeds, minBaths: source.minBaths })
  const available = questions(result)
  return (
    <div className="filter-controls">
      {(['minBeds', 'minBaths'] as const).map((key) => {
        const current = source[key]
        const choices = available.find((q) => q.key === key)?.choices.map(Number) ?? []
        if (current != null && !choices.includes(current)) choices.push(current)
        return (
          <fieldset key={key}>
            <legend>{key === 'minBeds' ? 'Bedrooms' : 'Bathrooms'}</legend>
            <div className="choices">
              {[undefined, ...choices.sort((a, b) => a - b)].map((value) => (
                <Button
                  key={value ?? 'any'}
                  color="primary"
                  size="md"
                  variant={rooms[key] === value ? 'solid' : 'outline'}
                  aria-pressed={rooms[key] === value}
                  onClick={() => setRooms({ ...rooms, [key]: value })}
                >
                  {value == null ? 'Any' : value + '+'}
                </Button>
              ))}
            </div>
          </fieldset>
        )
      })}
      <Button color="primary" onClick={() => apply(updateRooms(result, row, rooms.minBeds, rooms.minBaths))}>
        Apply
      </Button>
    </div>
  )
}

function Distance({ result, row, apply }: EditorProps) {
  const [miles, setMiles] = useState(String(row.distance ?? ''))
  const valid = Number.isFinite(Number(miles)) && Number(miles) > 0
  return (
    <form
      className="filter-controls"
      onSubmit={(event) => {
        event.preventDefault()
        if (valid) apply(setDistance(result, row, Number(miles)))
      }}
    >
      <label>
        Maximum distance in miles
        <Input
          aria-label="Maximum distance in miles"
          type="number"
          step="any"
          inputMode="decimal"
          value={miles}
          onChange={(event) => setMiles(event.currentTarget.value)}
        />
      </label>
      <Button color="primary" type="submit" disabled={!valid}>
        Apply
      </Button>
    </form>
  )
}

export default function FilterDialog({
  result,
  send,
  rows,
  initialId,
  close,
}: {
  result: Result
  send: (action: Action) => void
  rows: FilterRow[]
  initialId?: string
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [id, setId] = useState(initialId)
  const row = rows.find((r) => r.id === id)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  useEffect(() => {
    if (id && !initialId) dialog.current?.querySelector('h2')?.focus()
  }, [id, initialId])
  function dismiss() {
    dialog.current?.close()
  }
  function apply(action: Action) {
    dismiss()
    send(action)
  }
  return (
    <dialog
      ref={dialog}
      aria-label="Edit filters"
      onClose={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) dismiss()
      }}
    >
      <div>
        <div className="between">
          <h2 tabIndex={-1}>
            {row?.preferred && 'Prefer · '}
            {row?.title ?? 'Edit filters'}
          </h2>
          <Button color="primary" variant="ghost" uniform aria-label="Close" onClick={dismiss}>
            <X />
          </Button>
        </div>
        {!row ? (
          <div className="filter-list">
            {rows
              .filter((item) => item.editable)
              .map((item) => (
                <button key={item.id} onClick={() => setId(item.id)}>
                  {item.title}
                  <span>
                    {item.detail && item.preferred && 'Prefer · '}
                    {item.detail ?? item.value}
                  </span>
                  <ChevronRight size={16} aria-hidden />
                </button>
              ))}
          </div>
        ) : row.field === 'minBeds' ? (
          <Rooms result={result} row={row} apply={apply} />
        ) : row.field === 'proximity' || row.field === 'near' || row.field === 'anchor' ? (
          <Distance result={result} row={row} apply={apply} />
        ) : (
          <FieldEditor
            result={result}
            field={row.field}
            preferred={row.preferred}
            send={send}
            close={dismiss}
          />
        )}
      </div>
    </dialog>
  )
}
