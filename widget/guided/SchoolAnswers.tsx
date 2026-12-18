import { useState } from 'react'
import { Button } from '@openai/apps-sdk-ui/components/Button'
import { Input } from '@openai/apps-sdk-ui/components/Input'
import { Plus, X } from 'lucide-react'
import type { Action, Result } from '../../contract'
import { schoolKind } from '../../search/destinations'

const money = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 2,
})
export function schoolTarget({ criteria, state }: Result) {
  for (const layer of ['criteria', 'preferences'] as const) {
    const c = layer === 'criteria' ? criteria : state.preferences
    if (c.near && schoolKind(c.near)) return { layer, field: 'near' as const, name: c.near }
    for (const field of ['proximity', 'anyProximity'] as const) {
      const item = c[field]?.find((p) => schoolKind(p.near))
      if (item) return { layer, field, name: item.near }
    }
  }
}
type Props = { result: Result; send: (action: Action) => void }
export function SchoolAnswers({ result, send }: Props) {
  const { state, criteria } = result
  const target = schoolTarget(result)
  const [custom, setCustom] = useState(false)
  const [text, setText] = useState('')
  if (!target) return null
  const { layer, name, field } = target
  const source = layer === 'criteria' ? criteria : state.preferences
  const area = result.areas?.length === 1 ? result.areas[0] : undefined
  const skip = state.skipped ?? []
  const home =
    !criteria.keywords?.length &&
    !criteria.excludeTypes?.length &&
    !state.preferences.keywords?.length &&
    !skip.includes('keywords')
  const level = schoolKind(name) === 'school' && !skip.includes('schoolLevel')
  const key = home ? 'keywords' : 'schoolLevel'
  const options = home ? ['Single family', 'Townhouse', 'Condo'] : ['Elementary', 'Middle', 'High']
  function answer(value: string) {
    if (!value.trim()) return
    const near = options.includes(value) ? value.toLowerCase() + ' school' : value.trim()
    const patch =
      field === 'near'
        ? { near }
        : { [field]: source[field]?.map((p) => (p.near === name ? { ...p, near } : p)) }
    send(
      home ? { type: 'refine', criteria: { keywords: [value.trim()] } } : { type: 'refine', [layer]: patch },
    )
    setCustom(false)
    setText('')
  }
  return (
    <section className="guidance school-answers" aria-label="School search">
      {area?.middleHalf && (
        <div className="price-range">
          <strong>{area.middleHalf.map((v) => money.format(v)).join(' – ')}</strong> · Middle 50% of{' '}
          {area.count.toLocaleString('en-US')} matching sales in {area.city}
        </div>
      )}
      <p className="muted">Public schools · Straight-line distance only. Verify attendance boundaries.</p>
      {(home || level) && (
        <>
          <div className="between">
            <h3>{home ? 'Which homes should we include?' : 'Which school level matters to you?'}</h3>
            <Button
              size="sm"
              color="primary"
              variant="ghost"
              uniform
              aria-label={'Dismiss ' + (home ? 'home type' : 'school level')}
              onClick={() => {
                setText('')
                setCustom(false)
                send({ type: 'refine', skip: key })
              }}
            >
              <X />
            </Button>
          </div>
          <div className="choices">
            {options.map((value) => (
              <Button key={value} color="primary" size="md" variant="outline" onClick={() => answer(value)}>
                {value}
              </Button>
            ))}
            <Button
              variant="outline"
              color="primary"
              size="md"
              onClick={() => setCustom(!custom)}
              aria-expanded={custom}
            >
              <Plus />
              Other
            </Button>
          </div>
          {custom && (
            <form
              className="custom-answer"
              onSubmit={(e) => {
                e.preventDefault()
                answer(text)
              }}
            >
              <Input
                size="lg"
                aria-label={home ? 'Custom home type' : 'School name'}
                autoFocus
                placeholder={home ? 'Enter a property type' : 'e.g. El Carmelo Elementary'}
                value={text}
                maxLength={150}
                onChange={(e) => setText(e.currentTarget.value)}
              />
              <Button type="submit" size="lg" color="primary" disabled={!text.trim()}>
                Apply
              </Button>
            </form>
          )}
        </>
      )}
    </section>
  )
}
