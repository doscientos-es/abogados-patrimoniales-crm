import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const output = new URL('./.vercel/output/', import.meta.url)
const routes = new Map([
  ['/healthz', 'health'],
  ['/mcp', 'mcp'],
  ['/authorize', 'authorize'],
  ['/token', 'token'],
  ['/consent', 'consent'],
  ['/.well-known/oauth-authorization-server', 'oauth-metadata'],
  ['/.well-known/oauth-protected-resource/mcp', 'resource-metadata'],
])
for (const [path, name] of routes) {
  const dir = new URL('functions/' + name + '.func/', output)
  await mkdir(dir, { recursive: true })
  await copyFile(
    fileURLToPath(new URL('./gateway.mjs', import.meta.url)),
    new URL('gateway.mjs', dir),
  )
  await writeFile(
    new URL('.vc-config.json', dir),
    JSON.stringify({
      runtime: 'nodejs24.x',
      handler: 'index.mjs',
      launcherType: 'Nodejs',
      shouldAddHelpers: false,
    }),
  )
  await writeFile(
    new URL('index.mjs', dir),
    [
      "import { createGatewayHandler } from './gateway.mjs'",
      'const handler = createGatewayHandler({',
      '  upstream: process.env.LEX_GATEWAY_UPSTREAM, host: "mcp.lex.eus",',
      '  secret: process.env.LEX_OAUTH_GATEWAY_SECRET,',
      '})',
      'export default function handle(req, res) {',
      '  const cut = (req.url ?? "").indexOf("?")',
      '  req.url = ' + JSON.stringify(path) + ' + (cut < 0 ? "" : req.url.slice(cut))',
      '  return handler(req, res)',
      '}',
    ].join('\n'),
  )
}
await writeFile(
  new URL('config.json', output),
  JSON.stringify({
    version: 3,
    routes: Array.from(routes, ([path, name]) => ({
      src: '^' + path.replaceAll('.', '[.]') + '$',
      dest: '/' + name,
    })),
  }),
)
