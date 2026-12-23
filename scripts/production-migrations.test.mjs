import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { runMigrations } from './deploy-migrations.mjs'

const secret = 'fixture-password'
const env = {
  SUPABASE_MIGRATION_DB_URL:
    'postgresql://postgres.cqmnkbbkvfketmskjqaq:' +
    secret +
    '@aws-0-eu-west-2.pooler.supabase.com:5432/postgres',
}

test('reconciles the baseline before pushing only new SQL in production', () => {
  const calls = []
  runMigrations(env, (command, args, options) => {
    calls.push(args.slice(2, 4))
    const workdir = args.at(-1)
    const staged = join(workdir, 'supabase', 'migrations')
    assert.equal(command, 'npx')
    assert.equal(options.env.SUPABASE_MIGRATION_DB_URL, undefined)
    assert.equal(existsSync(join(staged, '20260902120000_crm_core.sql')), false)
    assert.match(
      readFileSync(join(staged, '20260902123805_production_history.sql'), 'utf8'),
      /raise exception/,
    )
    assert.match(
      readFileSync(join(staged, '20261209090648_explicit_task_continuation.sql'), 'utf8'),
      /crm_complete_task_with_continuation/,
    )
    if (args[3] === 'query') {
      assert.ok(args.includes('--read-only'))
      const guard = readFileSync(args[args.indexOf('--file') + 1], 'utf8')
      assert.match(guard, /^\s*select\b/i)
      assert.match(guard, /20260902123805/)
    } else {
      assert.ok(args.includes('--skip-vault'))
      assert.ok(args.includes('--include-all'))
    }
    return { status: 0 }
  })
  assert.deepEqual(calls, [
    ['db', 'query'],
    ['db', 'push'],
  ])
})

test('does not push if the baseline is missing and redacts connection details', () => {
  const calls = []
  assert.throws(
    () =>
      runMigrations(env, (_command, args) => {
        calls.push(args[3])
        return { status: 1, stderr: 'missing baseline ' + env.SUPABASE_MIGRATION_DB_URL }
      }),
    (error) => error.message.includes('missing baseline') && !error.message.includes(secret),
  )
  assert.deepEqual(calls, ['query'])
})
