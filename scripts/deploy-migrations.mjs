import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { stageProductionMigrations } from './production-migrations.mjs'

const projectRef = 'cqmnkbbkvfketmskjqaq'
const cliVersion = '3.1.0'

export function migrationTarget(value) {
  if (!value) throw new Error('SUPABASE_MIGRATION_DB_URL is required for this deployment')

  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error('SUPABASE_MIGRATION_DB_URL is not a valid PostgreSQL connection URL')
  }

  const direct = url.hostname === `db.${projectRef}.supabase.co` && url.username === 'postgres'
  const sessionPooler =
    url.hostname.endsWith('.pooler.supabase.com') && url.username === `postgres.${projectRef}`

  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    (!direct && !sessionPooler) ||
    (url.port && url.port !== '5432') ||
    url.pathname !== '/postgres' ||
    !url.password
  ) {
    throw new Error(
      'Use the PostgreSQL direct or Session pooler URL for Supabase project ' + projectRef,
    )
  }

  if (url.hash || [...url.searchParams.keys()].some((key) => key !== 'sslmode')) {
    throw new Error('Unsupported PostgreSQL connection options for deployment migrations')
  }

  const sslMode = url.searchParams.get('sslmode')
  if (sslMode && !['require', 'verify-ca', 'verify-full'].includes(sslMode)) {
    throw new Error('Supabase migrations require an encrypted PostgreSQL connection')
  }
  url.searchParams.set('sslmode', sslMode ?? 'require')
  return url
}

export function runMigrations(env, run = spawnSync) {
  const url = migrationTarget(env.SUPABASE_MIGRATION_DB_URL)
  const target = url.toString()
  const { SUPABASE_MIGRATION_DB_URL: _migrationUrl, ...cliEnv } = env
  const workdir = mkdtempSync(join(tmpdir(), 'lex-supabase-'))
  try {
    const source = fileURLToPath(new URL('../supabase/migrations', import.meta.url))
    const baseline = JSON.parse(
      readFileSync(new URL('./production-migration-baseline.json', import.meta.url), 'utf8'),
    )
    const guard = stageProductionMigrations(source, workdir, baseline)
    const cli = ['--yes', 'supabase@' + cliVersion]
    const db = ['--remote=' + target, '--workdir', workdir]
    const steps = [
      ['db', 'query', '--read-only', '--file', guard],
      ['db', 'push', '--include-all', '--yes', '--skip-vault'],
    ]
    for (const step of steps) {
      const result = run('npx', [...cli, ...step, ...db], { env: cliEnv, encoding: 'utf8' })
      if (result.status === 0) continue
      let details = [result.stdout, result.stderr, result.error?.message].filter(Boolean).join('\n')
      for (const secret of [
        target,
        env.SUPABASE_MIGRATION_DB_URL,
        url.password,
        decodeURIComponent(url.password),
      ]) {
        if (secret) details = details.replaceAll(secret, '[redacted]')
      }
      const message = 'Supabase migrations failed. The deployment has been stopped.'
      throw new Error(details ? message + '\n' + details.trimEnd().slice(-4000) : message)
    }
  } finally {
    rmSync(workdir, { recursive: true, force: true })
  }
  console.info('Supabase migrations are up to date for ' + projectRef)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.env.VERCEL_ENV === 'production') {
      runMigrations(process.env)
    } else if (['preview', 'development'].includes(process.env.VERCEL_ENV)) {
      console.info('Supabase production migrations are skipped in Vercel previews')
    } else {
      throw new Error('VERCEL_ENV is required to determine the deployment target')
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
