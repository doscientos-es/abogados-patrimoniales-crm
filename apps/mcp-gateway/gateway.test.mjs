import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { test } from 'node:test'

import { createGateway } from './gateway.mjs'

const secret = 'a'.repeat(64)
const host = 'mcp.lex.test'

async function setup(t, fetchImpl) {
  const server = createGateway({ upstream: 'https://worker.example', host, secret, fetchImpl })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  return (path, { method = 'GET', headers = {}, body } = {}) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: server.address().port,
          path,
          method,
          headers: { Host: host, ...headers },
        },
        (res) => {
          const chunks = []
          res.on('data', (chunk) => chunks.push(chunk))
          res.on('end', () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks).toString(),
            }),
          )
        },
      )
      req.on('error', reject)
      req.end(body)
    })
}

test('forwards only allowlisted OAuth headers and preserves cookie and redirect', async (t) => {
  const send = await setup(t, async (url, opts) => {
    assert.equal(url.href, 'https://worker.example/authorize?state=synthetic')
    assert.equal(opts.redirect, 'manual')
    assert.equal(opts.headers.get('x-lex-gateway-secret'), secret)
    assert.equal(opts.headers.get('x-forwarded-host'), null)
    assert.equal(opts.headers.get('cookie'), 'one=fake')
    return new Response(null, {
      status: 303,
      headers: [
        ['location', 'https://www.lex.test/conexion-chatgpt'],
        ['set-cookie', '__Host-one=fake; Path=/; Secure; HttpOnly; SameSite=Lax'],
        ['set-cookie', '__Host-two=fake; Path=/; Secure; HttpOnly; SameSite=Lax'],
        ['cache-control', 'public, max-age=60'],
      ],
    })
  })
  const r = await send('/authorize?state=synthetic', {
    headers: {
      Cookie: 'one=fake',
      'X-Lex-Gateway-Secret': 'untrusted',
      'X-Forwarded-Host': 'bad.test',
    },
  })
  assert.equal(r.status, 303)
  assert.equal(r.headers.location, 'https://www.lex.test/conexion-chatgpt')
  assert.equal(r.headers['set-cookie'].length, 2)
  assert.equal(r.headers['cache-control'], 'no-store')
})

test('rejects unknown hosts, routes, methods and oversized requests without calling upstream', async (t) => {
  const send = await setup(t, () => {
    assert.fail('Unexpected upstream request')
  })
  assert.equal((await send('/healthz')).status, 204)
  assert.equal((await send('/mcp', { headers: { Host: 'wrong.test' } })).status, 404)
  assert.equal((await send('//wrong.test/mcp')).status, 404)
  assert.equal((await send('/authorize/../mcp')).status, 404)
  assert.equal((await send('/token')).status, 405)
  assert.equal((await send('/mcp', { method: 'POST', body: 'x'.repeat(65_537) })).status, 413)
})

test('forwards browser CORS and original body without forwarding visitor forwarding headers', async (t) => {
  const send = await setup(t, async (url, opts) => {
    assert.equal(url.pathname, '/consent')
    assert.equal(opts.headers.get('origin'), 'https://www.lex.test')
    assert.equal(opts.headers.get('authorization'), 'Bearer synthetic')
    assert.equal(opts.headers.get('x-forwarded-for'), null)
    assert.equal(opts.body.toString(), '{}')
    return Response.json({}, { headers: { 'Access-Control-Allow-Origin': 'https://www.lex.test' } })
  })
  const r = await send('/consent', {
    method: 'POST',
    body: '{}',
    headers: {
      origin: 'https://www.lex.test',
      authorization: 'Bearer synthetic',
      'x-forwarded-for': '127.0.0.1',
    },
  })
  assert.equal(r.status, 200)
  assert.equal(r.headers['access-control-allow-origin'], 'https://www.lex.test')
})
