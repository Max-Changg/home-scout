import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { planSchema } from '../analytics/plan'
import { cases as original } from './cases'
import { challenge } from './challenge'
import { score } from './score'

// Structured outputs require all keys. Translate null back to omission before MCP validation.
const { operation, metric, groupBy, direction, limit, percentile } = planSchema.shape
const batch = z.strictObject({
  answers: z.array(
    z.strictObject({
      status: z.enum(['ok', 'unsupported', 'needs_clarification']),
      plan: z
        .strictObject({
          operation,
          metric: metric.unwrap().nullable(),
          groupBy: groupBy.unwrap().nullable(),
          direction: direction.unwrap().nullable(),
          limit: limit.unwrap().nullable(),
          percentile: percentile.unwrap().nullable(),
        })
        .nullable(),
    }),
  ),
})
const schema = JSON.stringify(z.toJSONSchema(batch))
const yaml = readFileSync(new URL('../analytics/homes.yaml', import.meta.url), 'utf8')
const instructions = `Plan calculations on an already filtered set of historical home sales.
Answer each independent question in order, exactly once. Do not use tools or files.
For a supported question output status ok and the requested plan. Set unused keys to null.
If essential information is ambiguous choose needs_clarification. If the data or operations
cannot answer the question choose unsupported. Both require null plan.`

function prompt(withYaml: boolean, questions: string[]) {
  return [instructions, withYaml ? yaml : '', JSON.stringify(questions)].join('\n')
}

function generate(input: string) {
  const cwd = mkdtempSync(join(tmpdir(), 'scout-pilot-'))
  try {
    writeFileSync(join(cwd, 'schema.json'), schema)
    const run = spawnSync(
      'codex',
      [
        'exec',
        '--ignore-user-config',
        '--ephemeral',
        '--skip-git-repo-check',
        '--sandbox',
        'read-only',
        '--color',
        'never',
        '--disable',
        'shell_tool',
        '--no-subagents',
        '-c',
        'web_search="disabled"',
        '--output-schema',
        'schema.json',
        '--output-last-message',
        'answer.json',
        '-',
      ],
      { cwd, input, encoding: 'utf8', timeout: 150_000 },
    )
    if (run.status !== 0) throw run.error ?? Error(run.stderr.slice(-900))
    return {
      model: run.stderr.match(/^model:\s*(\S+)/m)?.[1] ?? 'CLI default',
      ...batch.parse(JSON.parse(readFileSync(join(cwd, 'answer.json'), 'utf8'))),
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

const live = process.argv[2] === '--live'
const requested = process.argv[3] ?? '5'
const all = requested === 'all' && !live
const batches = ['1', '2', '3', '4', '5', 'challenge']
if (!['--live', '--replay'].includes(process.argv[2]) || (!all && !batches.includes(requested)))
  throw Error('Use --live or --replay with 1 through 5 or challenge. Use --replay all for the full report.')

const totals: Record<string, Record<string, number>> = {}
let provenance: string | undefined
for (const batchId of all ? batches : [requested]) {
  const cases = batchId === 'challenge' ? challenge : original
  const wording = batchId === 'challenge' ? 1 : Number(batchId)
  const questions = cases.map((c) => c.questions[wording - 1])
  for (const condition of ['baseline', 'yaml']) {
    const path = new URL(`./${condition}-${batchId}.json`, import.meta.url)
    const input = prompt(condition === 'yaml', questions)
    const hash = createHash('sha256').update(input).update(schema).digest('hex')
    if (live && !existsSync(path)) {
      const version = spawnSync('codex', ['--version'], { encoding: 'utf8' }).stdout.trim()
      const report = { version, hash, ...generate(input) }
      writeFileSync(path, JSON.stringify(report, null, 2) + '\n')
    }
    const report = JSON.parse(readFileSync(path, 'utf8'))
    const { answers } = batch.parse({ answers: report.answers })
    if (hash !== report.hash || answers.length !== cases.length)
      throw Error('Prompt or answer count mismatch')
    const source = report.model + ' ' + report.version
    if (provenance && provenance !== source) throw Error('Model or CLI version changed between reports')
    provenance = source
    const key = (batchId === 'challenge' ? 'challenge' : 'original') + ' ' + condition
    const tally = (totals[key] ??= {})
    for (const [i, { status, plan }] of answers.entries()) {
      const result = score(cases[i], {
        status,
        plan: plan && Object.fromEntries(Object.entries(plan).filter(([, v]) => v !== null)),
      })
      tally[result] = (tally[result] ?? 0) + 1
      if (result !== 'pass') console.log(condition, questions[i], result, answers[i])
    }
  }
}
console.log(provenance, totals)
// A single batch is a strict accuracy check. Reporting all archived runs also
// shows historical misses, with malformed or mismatched artifacts still fatal.
if (!all && Object.values(totals).some((tally) => Object.keys(tally).some((key) => key !== 'pass')))
  process.exitCode = 1
