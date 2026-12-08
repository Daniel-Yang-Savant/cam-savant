import assert from 'node:assert/strict'
import test from 'node:test'
import { NextRequest } from 'next/server'
import { ADMIN_COOKIE_NAME, ADMIN_SESSION_MAX_AGE_SECONDS, createAdminSession } from '../lib/admin-auth'
import { postopPrescriptions } from '../lib/opd-prescriptions'
import { orthopedicPlanPhases } from '../lib/opd-plan-phases-orthopedic'
import { nonOrthopedicPlanPhases } from '../lib/opd-plan-phases-nonorthopedic'
import { GET } from '../app/api/admin/opd/templates/route'

test('each procedure has a complete set of unique, independently copyable Plan phases', () => {
  const phaseLibrary = { ...orthopedicPlanPhases, ...nonOrthopedicPlanPhases }
  assert.equal(postopPrescriptions.length, 15)
  assert.equal(new Set(postopPrescriptions.map(({ id }) => id)).size, 15)
  assert.deepEqual(Object.keys(phaseLibrary).sort(), postopPrescriptions.map(({ id }) => id).sort())
  assert.equal(postopPrescriptions.reduce((total, { phases }) => total + phases.length, 0), 59)

  for (const prescription of postopPrescriptions) {
    const { phases, title, planTitle, safety, safetyZh } = prescription
    assert.match(safetyZh, /\p{Script=Han}/u, `${title}: workspace safety reminder stays Chinese`)
    assert.ok(phases.length >= 3, title)
    assert.equal(new Set(phases.map(({ id }) => id)).size, phases.length, title)
    assert.equal(new Set(phases.map(({ label }) => label)).size, phases.length, title)
    assert.equal(new Set(phaseLibrary[prescription.id].map(({ plan }) => plan)).size, phases.length, title)
    for (const phase of phases) {
      assert.ok(phase.plan.startsWith(`Procedure: ${planTitle}\n\nPhase: ${phase.label}\n\n`))
      assert.ok(phase.plan.includes(`General Precautions: ${safety}`), `${title}: safety survives copying`)
      assert.ok(phase.plan.includes('Follow-up: ____'))
      assert.match(phase.plan, /^Therapeutic Exercise:/m)
      assert.match(phase.plan, /^Precautions:/m)
      assert.doesNotMatch(phase.plan, /\p{Script=Han}|[：；，。／＿｜]/u, `${title} / ${phase.id}: copied Plan must be entirely English`)
      assert.doesNotMatch(phase.label, /\p{Script=Han}|[：；，。／＿｜]/u)
      assert.match(phase.labelZh, /\p{Script=Han}/u, `${title} / ${phase.id}: workspace phase label stays Chinese`)
      assert.doesNotMatch(phase.plan, /undefined|\[object Object\]|待醫師確認|現有 Notion|(?:^|\n)[SOA]:/)
    }
  }
})

test('ACL preserves six original phases with distinct exercises and precautions', () => {
  const acl = postopPrescriptions.find(({ id }) => id === 'acl-reconstruction')!
  assert.deepEqual(acl.phases.map(({ id }) => id), [
    'week-1', 'weeks-2-4', 'weeks-4-8', 'weeks-8-12', 'month-3', 'months-4-6',
  ])
  assert.match(acl.phases[0].plan, /ankle pumps/i)
  assert.doesNotMatch(acl.phases[0].plan, /light straight-line jogging/)
  assert.match(acl.phases[1].plan, /mini-squats 0–30°/i)
  assert.match(acl.phases[2].plan, /90–45°/)
  assert.match(acl.phases[3].plan, /balance board/)
  assert.match(acl.phases[4].plan, /No running, jumping, or pivoting/)
  assert.match(acl.phases[5].plan, /After clearance, progress from light straight-line jogging/)
  assert.match(acl.phases[5].plan, /single LSI value or postoperative month alone cannot determine return to sport/i)
})

test('supplemental head-neck and VATS plans also have stage-specific precautions', () => {
  const headNeck = postopPrescriptions.find(({ id }) => id === 'head-neck-cancer-integrated')!
  const vats = postopPrescriptions.find(({ id }) => id === 'vats-lung-resection-integrated')!
  assert.equal(headNeck.phases.length, 3)
  assert.equal(vats.phases.length, 4)
  for (const { plan } of headNeck.phases) assert.match(plan, /pedicle|donor-site/)
  for (const { plan } of vats.phases) assert.match(plan, /chest[- ]drain/i)
  assert.match(vats.phases[0].plan, /within 24 hours/i)
  assert.match(vats.phases[3].plan, /pulmonary rehabilitation/)
})

test('admin API returns only the phase-based prescription fields with no-store caching', async (t) => {
  const originalSecret = process.env.ADMIN_SECRET
  t.after(() => { if (originalSecret === undefined) delete process.env.ADMIN_SECRET; else process.env.ADMIN_SECRET = originalSecret })
  process.env.ADMIN_SECRET = 'synthetic-opd-admin-private-secret'
  const session = await createAdminSession(process.env.ADMIN_SECRET)
  const response = await GET(new NextRequest('https://opd.example.test/api/admin/opd/templates', {
    headers: { cookie: `${ADMIN_COOKIE_NAME}=${session}` },
  }))
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store, max-age=0, must-revalidate')
  const data = await response.json()
  assert.equal(data.templates.length, 39)
  assert.equal(data.prescriptions.length, 15)
  for (const prescription of data.prescriptions) {
    assert.deepEqual(Object.keys(prescription).sort(), ['category', 'hint', 'id', 'phases', 'safety', 'safetyZh', 'title'])
    assert.equal(prescription.safetyZh, postopPrescriptions.find(({ id }) => id === prescription.id)!.safetyZh)
    assert.deepEqual(prescription.phases, postopPrescriptions.find(({ id }) => id === prescription.id)!.phases)
  }
})

test('OPD data cannot be read without a valid admin session even when the proxy is skipped', async (t) => {
  const originalSecret = process.env.ADMIN_SECRET
  t.after(() => { if (originalSecret === undefined) delete process.env.ADMIN_SECRET; else process.env.ADMIN_SECRET = originalSecret })
  const secret = 'synthetic-opd-admin-private-secret'
  process.env.ADMIN_SECRET = secret
  const expired = await createAdminSession(secret, Date.now() - (ADMIN_SESSION_MAX_AGE_SECONDS + 1) * 1000)
  const forged = await createAdminSession('different-synthetic-opd-private-secret')
  for (const cookie of [undefined, secret, expired, forged]) {
    const headers: Record<string, string> = cookie ? { cookie: `${ADMIN_COOKIE_NAME}=${cookie}` } : {}
    const response = await GET(new NextRequest('https://opd.example.test/api/admin/opd/templates', { headers }))
    assert.equal(response.status, 401)
    assert.deepEqual(await response.json(), { error: 'Unauthorized' })
    assert.match(response.headers.get('cache-control') ?? '', /private.*no-store/)
  }
})
