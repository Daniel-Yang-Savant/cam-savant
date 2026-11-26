import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { parseDocument } from 'htmlparser2'

const html = fs.readFileSync(new URL('../public/fsm/studio/index.html', import.meta.url), 'utf8')
function section(start, end) {
  const offset = html.indexOf(start)
  assert.notEqual(offset, -1, `Missing source section: ${start}`)
  const finish = html.indexOf(end, offset)
  assert.notEqual(finish, -1, `Missing source section end: ${end}`)
  return html.slice(offset, finish)
}

// Exercise the application's real event callback and its real escaping/step
// helpers. No browser or production account is involved in these regressions.
function printProtocols(protocols, frequencyMaps = {}) {
  let onClick, printedHtml = '', printCalls = 0, popupCalls = 0
  const alerts = []
  const context = vm.createContext({
    USER_PROTOCOLS: protocols,
    FREQ_A_MAP: {}, FREQ_B_MAP: {}, FREQ_ZH_A: {}, FREQ_ZH_B: {},
    ...frequencyMaps,
    $: id => {
      assert.equal(id, 'exportPdfBtn')
      return { addEventListener: (event, handler) => { assert.equal(event, 'click'); onClick = handler } }
    },
    alert: message => alerts.push(message),
    window: { open: () => {
      popupCalls++
      return {
        document: { write: value => { printedHtml += value }, close() {} },
        focus() {}, print: () => { printCalls++ },
      }
    } },
    setTimeout: callback => callback(),
  })
  vm.runInContext(section('function normalizeStep(', 'function stepDurationLabel('), context)
  vm.runInContext(section('function escapeHtml(', '\n\n// ='), context)
  vm.runInContext(section("$('exportPdfBtn').addEventListener('click'", '\n  renderProtocolList();'), context)
  assert.equal(typeof onClick, 'function')
  onClick()
  return { printedHtml, printCalls, popupCalls, alerts, document: parseDocument(printedHtml) }
}

function descendants(node) {
  return (node.children || []).flatMap(child => [child, ...descendants(child)])
}
const text = node => node.type === 'text' ? node.data : (node.children || []).map(text).join('')
const elements = (node, tag) => descendants(node).filter(child => child.name === tag)
const normalStep = () => ({ freq_a: 40, freq_b: 116, polarity: 'Alternating', wave: 'Medium', duration: 4 })

test('bulk PDF treats protocol names and indications as literal text', () => {
  const name = '<img src=x onerror="alert(1)"> & "name"'
  const indication = '</p><script>alert(1)</script><p data-injected="yes">'
  for (const names of [{ name_zh: name, indication_zh: indication }, { name_en: name, indication_en: indication }, { name }]) {
    const result = printProtocols([{ ...names, steps: [normalStep()] }])
    assert.equal(result.printCalls, 1)
    assert.equal(elements(result.document, 'h2').map(text)[0], '1. ' + name)
    if (names.indication_zh || names.indication_en) assert.ok(elements(result.document, 'p').some(node => text(node) === indication))
    assert.equal(elements(result.document, 'img').length, 0)
    assert.equal(elements(result.document, 'script').length, 0)
    assert.equal(descendants(result.document).some(node => node.attribs?.['data-injected']), false)
  }
})

test('bulk PDF also escapes all raw step fields and frequency descriptions', () => {
  const marker = '</td><img src=x data-injected="yes"><td>&'
  for (const field of ['freq_a', 'freq_b', 'polarity', 'wave', 'duration']) {
    const result = printProtocols([{ name: 'Synthetic', steps: [{ ...normalStep(), [field]: marker }] }])
    assert.equal(elements(result.document, 'img').length, 0, field)
    assert.ok(text(result.document).includes(marker), field)
    assert.equal(elements(result.document, 'td').length, 6, field)
  }
  for (const map of ['FREQ_A_MAP', 'FREQ_B_MAP', 'FREQ_ZH_A', 'FREQ_ZH_B']) {
    const frequency = map.includes('_A') ? 40 : 116
    const result = printProtocols([{ name: 'Synthetic', steps: [normalStep()] }], { [map]: { [frequency]: marker } })
    assert.equal(elements(result.document, 'img').length, 0, map)
    assert.ok(text(result.document).includes(marker), map)
    assert.equal(elements(result.document, 'td').length, 6, map)
  }
})

test('bulk PDF preserves ordinary text, numeric zero, decimal values and compact steps', () => {
  const result = printProtocols([{
    name: '頸部 & 肩部', indication_zh: '評估 < 10 分鐘',
    steps: [
      { freq_a: 0, freq_b: 0.5, polarity: 'Positive', wave: 'Gentle', duration: 0 },
      { a: 40, b: 116, p: 'A', w: 'S', d: 2.5 },
    ],
  }], { FREQ_ZH_A: { 40: '一般文字 & 說明' } })
  assert.equal(elements(result.document, 'h2').map(text)[0], '1. 頸部 & 肩部')
  assert.deepEqual(elements(result.document, 'td').map(text), [
    '1', '0', '0.5', 'Positive', 'Gentle', '0 min',
    '2', '40一般文字 & 說明', '116', 'Alternating', 'Sharp', '2.5 min',
  ])
  assert.equal(result.printCalls, 1)
})

test('bulk PDF empty list reports no protocols and does not open a print window', () => {
  const result = printProtocols([])
  assert.deepEqual(result.alerts, ['尚無協定可列印。'])
  assert.equal(result.popupCalls, 0)
  assert.equal(result.printCalls, 0)
})
