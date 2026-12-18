import type { Criteria, PriorityField, Result } from '../../contract'

export function priorityFor(result: Result, key: keyof Criteria) {
  const p = result.state.preferences
  if (key in result.criteria || !(key in p)) return 0
  const field = key === 'maxMiles' ? (p.near ? 'near' : 'anchor') : key
  return p.weights?.[field as PriorityField] ?? 1
}

export function Priority({
  value,
  change,
  gain,
}: {
  value: number
  change: (next: number) => void
  gain?: number
}) {
  return (
    <div className="priority-editor">
      <div role="group" aria-label="Priority">
        <button type="button" aria-pressed={!value} onClick={() => change(0)}>
          Require match
        </button>
        <button type="button" aria-pressed={value >= 4} onClick={() => change(5)}>
          High priority
        </button>
        <button type="button" aria-pressed={value > 0 && value < 4} onClick={() => change(1)}>
          Low priority
        </button>
      </div>
      <p>
        {gain
          ? 'Making the current filter flexible adds ' +
            gain.toLocaleString('en-US') +
            (gain === 1 ? ' match' : ' matches') +
            '. '
          : ''}
        {value >= 4
          ? 'Strongly favor homes that match.'
          : value
            ? 'Give matching homes a small boost.'
            : 'Choose a priority to include homes outside this filter.'}
      </p>
    </div>
  )
}
