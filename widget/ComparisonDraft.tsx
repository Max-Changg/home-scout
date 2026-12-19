import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, X } from 'lucide-react'
import type { Home } from '../contract'

export default function ComparisonDraft({
  homes,
  remove,
  submit,
}: {
  homes: Home[]
  remove: (id: string) => void
  submit?: (message: string) => Promise<void>
}) {
  const [prompt, setPrompt] = useState('Compare these homes.')
  const chips = useRef<HTMLDivElement>(null)
  const last = homes.at(-1)?.id
  useLayoutEffect(() => {
    const row = chips.current
    if (row) row.scrollTo(row.scrollWidth, row.scrollHeight)
  }, [last])
  const ready = homes.length >= 2 && prompt.trim() && submit
  return (
    <form
      className="comparison-draft"
      onSubmit={(event) => {
        event.preventDefault()
        if (!ready) return
        const addresses = homes.map((h) => h.address + ', ' + h.city + (h.date ? ' (' + h.date + ')' : ''))
        void submit(prompt.trim() + '\n\n' + addresses.join('\n'))
      }}
    >
      <div role="status">
        {!homes.length
          ? 'Select homes to compare'
          : homes.length === 1
            ? 'Select one more home'
            : homes.length + ' homes selected'}
      </div>
      {homes.length > 0 && (
        <div className="draft-homes" ref={chips}>
          {homes.map((home) => (
            <button
              key={home.id}
              type="button"
              onClick={() => remove(home.id)}
              aria-label={'Remove ' + home.address + ' from comparison'}
            >
              {home.address} <X size={14} />
            </button>
          ))}
        </div>
      )}
      <div className="draft-message">
        <textarea
          rows={1}
          aria-label="Comparison question"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />
        <button
          type="submit"
          disabled={!ready}
          aria-label="Send comparison to chat"
          title="Send comparison to chat"
        >
          <ArrowUp size={20} />
        </button>
      </div>
    </form>
  )
}
