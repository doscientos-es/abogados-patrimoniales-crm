// Genera el snapshot versionado del catálogo de juzgados de Justizia (equivalencias de denominación).
// Uso: node scripts/justizia-courts-snapshot.mjs  → reescribe el dataset y muestra el informe de validación.
// Falla (sin escribir) si hay filas vacías, repetidas o códigos que no sean solo dígitos.
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const SOURCE_URL =
  'https://www.justizia.eus/contenidos/informacion/nueva_denominacion_juzgados/es_def/'
const OUTPUT = resolve('src/features/configuracion/infrastructure/justizia-courts-snapshot.ts')
const TERRITORIES = { alava: 'Álava', bizkaia: 'Bizkaia', gipuzkoa: 'Gipuzkoa' }

const NAMED = {
  Aacute: 'Á',
  Eacute: 'É',
  Iacute: 'Í',
  Oacute: 'Ó',
  Uacute: 'Ú',
  aacute: 'á',
  eacute: 'é',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  ntilde: 'ñ',
  Ntilde: 'Ñ',
  ordm: 'º',
  ordf: 'ª',
  uuml: 'ü',
  amp: '&',
  nbsp: ' ',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
}

export function decode(text) {
  return text
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([A-Za-z]+);/g, (whole, name) => NAMED[name] ?? whole)
    .replace(/\s+/g, ' ')
    .trim()
}

/** Extrae las filas (código como texto) agrupadas por territorio y partido judicial. */
export function parseCourts(html) {
  const token =
    /<a name="(alava|bizkaia|gipuzkoa)">|<summary[^>]*>(.*?)<\/summary>|<h3[^>]*>(.*?)<\/h3>|<div style="display: flex; border: 1px solid #ddd; border-top: none;[^"]*">\s*<div[^>]*>(.*?)<\/div>\s*<div[^>]*>(.*?)<\/div>\s*<div[^>]*>(.*?)<\/div>\s*<\/div>/gs
  const courts = []
  let territory = ''
  let district = ''
  let change = ''
  for (const match of html.matchAll(token)) {
    if (match[1]) territory = TERRITORIES[match[1]]
    else if (match[2] !== undefined) district = decode(match[2])
    else if (match[3] !== undefined)
      change = /código/i.test(decode(match[3])) ? 'code_and_name' : 'name'
    else
      courts.push({
        code: decode(match[4]),
        previousName: decode(match[5]),
        name: decode(match[6]),
        territory,
        district,
        change,
      })
  }
  return courts
}

export function validate(courts) {
  const problems = []
  const seen = new Map()
  for (const court of courts) {
    if (!/^\d+$/.test(court.code)) problems.push(`Código no numérico: «${court.code}»`)
    if (!court.name || !court.previousName) problems.push(`Fila vacía: ${court.code}`)
    if (!court.territory || !court.district)
      problems.push(`Sin territorio o partido: ${court.code}`)
    if (seen.has(court.code)) problems.push(`Código repetido: ${court.code}`)
    seen.set(court.code, true)
  }
  return problems
}

async function main() {
  const response = await fetch(SOURCE_URL)
  if (!response.ok) throw new Error(`Justizia respondió ${response.status}`)
  const courts = parseCourts(await response.text())
  const problems = validate(courts)
  const counts = Object.fromEntries(
    Object.values(TERRITORIES).map((t) => [t, courts.filter((c) => c.territory === t).length]),
  )
  process.stdout.write(`Filas: ${courts.length} ${JSON.stringify(counts)}\n`)
  if (!courts.length || problems.length) {
    process.stderr.write(`${problems.join('\n') || 'No se encontró ninguna fila.'}\n`)
    process.exit(1)
  }
  const fetchedOn = new Date().toISOString().slice(0, 10)
  const body = `// Generado por scripts/justizia-courts-snapshot.mjs. No editar a mano.
export const JUSTIZIA_SNAPSHOT = ${JSON.stringify({ sourceUrl: SOURCE_URL, fetchedOn, counts, courts }, null, 2)} as const
`
  writeFileSync(OUTPUT, body)
  process.stdout.write(`Snapshot escrito en ${OUTPUT}\n`)
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) await main()
