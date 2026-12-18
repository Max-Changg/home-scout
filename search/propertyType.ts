export function propertyType(value: string) {
  const name = value.trim().toLowerCase().replace(/[-_]+/g, ' ')
  if (/^single family( homes?| houses?| residences?)?$/.test(name)) return 'Single family'
  if (/^condo(minium)?s?$/.test(name)) return 'Condo'
  if (/^town ?(home|house)s?$/.test(name)) return 'Townhouse'
}
