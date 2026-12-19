import type { Home } from '../contract'

export function monthlyHoa({ features }: Home) {
  const quote = features?.hoaQuote
  return quote?.period === 'quarterly' ? quote.amount / 3 : features?.monthly
}

export function hoaLabel({ features }: Home) {
  const quote = features?.hoaQuote
  if (quote)
    return (
      '$' +
      quote.amount.toLocaleString('en-US') +
      (quote.period === 'quarterly' ? '/quarter' : ' · frequency unknown')
    )
  if (features?.monthly != null) return '$' + features.monthly.toLocaleString('en-US') + '/mo'
}
