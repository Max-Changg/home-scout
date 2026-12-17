import { expect, test } from 'vitest'
import { outsideCoverage } from '../coverage'
test.each([
  [{ cities: ['Seattle'] }, ['Seattle']],
  [{ cities: ['sAn joSe', 'san jose', 'Palo Alto'] }, []],
  [{ states: ['CA', 'california'] }, []],
  [{ states: ['OR', 'WA'] }, ['OR', 'WA']],
  [{ cities: ['Mountain View', 'Sunnyvale', 'Santa Clara', 'Cupertino', 'Austin'] }, ['Austin']],
  [{}, []],
])('records unsupported geographic choices %o', (criteria, expected) => {
  expect(outsideCoverage(criteria)).toEqual(expected)
})
