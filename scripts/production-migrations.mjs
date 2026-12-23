import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const versionPattern = /^\d{14}$/
const filePattern = /^(\d{14})_[\w-]+\.sql$/

export function stageProductionMigrations(source, workdir, { remoteVersions, historicalFiles }) {
  const historicalVersions = new Set(remoteVersions)
  if (
    historicalVersions.size !== remoteVersions.length ||
    !remoteVersions.every((version) => versionPattern.test(version))
  ) {
    throw new Error('Invalid production migration baseline versions')
  }

  for (const [file, digest] of Object.entries(historicalFiles)) {
    if (!filePattern.test(file))
      throw new Error('Invalid migration path in the production baseline')
    const contents = readFileSync(join(source, file), 'utf8').replace(/\r\n/g, '\n')
    if (createHash('sha256').update(contents).digest('hex') !== digest) {
      throw new Error(
        'Historical migration changed: ' + file + '. Put schema changes in a new migration.',
      )
    }
  }

  const destination = join(workdir, 'supabase', 'migrations')
  mkdirSync(destination, { recursive: true })
  copyFileSync(join(source, '..', 'config.toml'), join(workdir, 'supabase', 'config.toml'))
  for (const version of historicalVersions) {
    // Supabase must see the actual production IDs to reconcile its ledger. If an ID
    // disappears between validation and push, this file fails instead of recording it.
    writeFileSync(
      join(destination, version + '_production_history.sql'),
      "do $$ begin raise exception 'Missing historical production migration " +
        version +
        "'; end $$;\n",
    )
  }

  const stagedVersions = new Set(historicalVersions)
  for (const file of readdirSync(source).sort()) {
    if (!file.endsWith('.sql') || Object.hasOwn(historicalFiles, file)) continue
    const version = file.match(filePattern)?.[1]
    if (!version || stagedVersions.has(version))
      throw new Error('Invalid or duplicate migration version: ' + file)
    stagedVersions.add(version)
    copyFileSync(join(source, file), join(destination, file))
  }

  const guard = join(workdir, 'verify-production-baseline.sql')
  const ids = remoteVersions.map((version) => "'" + version + "'").join(',')
  writeFileSync(
    guard,
    `
do $$
begin
  if exists (
    select 1
    from unnest(array[${ids}]) as baseline(version)
    where not exists (
      select 1 from supabase_migrations.schema_migrations as applied
      where applied.version = baseline.version
    )
  ) then
    raise exception 'Production migration history is missing an entry from the verified baseline';
  end if;
end $$;
`,
  )
  return guard
}
