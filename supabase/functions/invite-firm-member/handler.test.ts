import assert from 'node:assert/strict'
import { test } from 'node:test'

import { handleInvitation } from './handler.ts'

const firmId = '8b769017-66e3-469f-84cf-2bd070d3c784'
const request = (body: object) =>
  new Request('https://example.test/invite-firm-member', {
    method: 'POST',
    headers: { Authorization: 'Bearer fixture' },
    body: JSON.stringify(body),
  })

test('only an owner or administrator of the requested firm can see pending identities', async () => {
  const pending = [{ userId: 'invited', name: 'Persona ficticia', email: 'invited@example.test' }]
  const lookup = (role: string | null) =>
    handleInvitation(request({ action: 'list_pending', firmId }), {
      identify: async () => 'actor',
      role: async (targetFirm, actor) => {
        assert.equal(targetFirm, firmId)
        assert.equal(actor, 'actor')
        return role
      },
      invite: async () => assert.fail('Unexpected send'),
      addMember: async () => assert.fail('Unexpected member write'),
      listPending: async (targetFirm) => {
        assert.equal(role, 'admin')
        assert.equal(targetFirm, firmId)
        return pending
      },
    })
  assert.equal((await lookup('lawyer')).status, 403)
  assert.equal((await lookup(null)).status, 403)
  const allowed = await lookup('admin')
  assert.equal(allowed.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual(await allowed.json(), { pending })
})

test('reports whether the provider accepted the send before adding access', async () => {
  let additions = 0
  for (const invitedId of [null, 'new-user']) {
    const response = await handleInvitation(
      request({ name: 'Persona ficticia', email: 'invited@example.test', firmId, role: 'lawyer' }),
      {
        identify: async () => 'actor',
        role: async () => 'owner',
        invite: async () => invitedId,
        addMember: async (_, id) => {
          assert.equal(id, 'new-user')
          additions++
          return true
        },
        listPending: async () => assert.fail('Unexpected lookup'),
      },
    )
    assert.equal(response.status, invitedId ? 200 : 502)
    assert.deepEqual(
      await response.json(),
      invitedId ? { success: true } : { error: 'email_failed' },
    )
  }
  assert.equal(additions, 1)
})
