import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const appearance = fs.readFileSync(new URL('../public/fsm/studio/appearance.js', import.meta.url), 'utf8')
const themeKey = 'fsm_studio_theme'

function preview({ storage = new Map(), blockedStorage = false, lang = 'zh-Hant' } = {}) {
  const documentEvents = new Map()
  const windowEvents = new Map()
  const elements = new Map()
  const microtasks = []
  const root = { dataset: {}, lang }
  const meta = { attrs: {}, setAttribute(name, value) { this.attrs[name] = value } }
  const element = () => ({
    attrs: {}, textContent: '', events: new Map(),
    setAttribute(name, value) { this.attrs[name] = value },
    addEventListener(event, callback) { this.events.set(event, callback) },
  })
  const context = vm.createContext({
    document: {
      documentElement: root,
      querySelector: selector => selector === 'meta[name="theme-color"]' ? meta : null,
      getElementById: id => elements.get(id) || null,
      addEventListener: (event, callback) => documentEvents.set(event, callback),
    },
    window: { addEventListener: (event, callback) => windowEvents.set(event, callback) },
    localStorage: {
      getItem(key) { if (blockedStorage) throw new Error('Storage blocked'); return storage.get(key) ?? null },
      setItem(key, value) { if (blockedStorage) throw new Error('Storage blocked'); storage.set(key, value) },
    },
    queueMicrotask: callback => microtasks.push(callback),
  })
  vm.runInContext(appearance, context)
  return {
    root, meta, storage, elements,
    mount() {
      for (const id of ['themeToggle', 'themeLabel', 'langToggle']) elements.set(id, element())
      documentEvents.get('DOMContentLoaded')()
    },
    click(id) { elements.get(id).events.get('click')() },
    flush() { while (microtasks.length) microtasks.shift()() },
    storageEvent(event) { windowEvents.get('storage')(event) },
  }
}

test('saved appearance is applied before controls mount and restored after reload', () => {
  const storage = new Map([[themeKey, 'light'], ['unrelated-preference', 'keep']])
  const first = preview({ storage })
  assert.equal(first.root.dataset.theme, 'light')
  assert.equal(first.meta.attrs.content, '#f7f8fa')
  first.mount()
  assert.equal(first.elements.get('themeLabel').textContent, '暖白深藍')
  assert.equal(first.elements.get('themeToggle').attrs['aria-pressed'], 'true')

  first.click('themeToggle')
  assert.equal(first.root.dataset.theme, 'dark')
  assert.equal(storage.get(themeKey), 'dark')
  const reload = preview({ storage })
  reload.mount()
  assert.equal(reload.root.dataset.theme, 'dark')
  assert.equal(reload.elements.get('themeToggle').attrs['aria-pressed'], 'false')
  reload.click('themeToggle')
  assert.equal(preview({ storage }).root.dataset.theme, 'light')
  assert.equal(storage.get('unrelated-preference'), 'keep')
})

test('unsupported saved appearance falls back to the original dark style', () => {
  for (const value of [null, '', 'Light', 'system', '<script>']) {
    const page = preview({ storage: new Map([[themeKey, value]]) })
    page.mount()
    assert.equal(page.root.dataset.theme, 'dark', `Unexpected theme for ${String(value)}`)
    assert.equal(page.meta.attrs.content, '#0c1518')
  }
})

test('blocked storage does not prevent loading or changing the page appearance', () => {
  const page = preview({ blockedStorage: true })
  page.mount()
  assert.equal(page.root.dataset.theme, 'dark')
  assert.doesNotThrow(() => page.click('themeToggle'))
  assert.equal(page.root.dataset.theme, 'light')
  assert.equal(page.elements.get('themeLabel').textContent, '暖白深藍')
  page.click('themeToggle')
  assert.equal(page.root.dataset.theme, 'dark')
})

test('language changes update the theme control accessible name after the language handler', () => {
  const page = preview()
  page.mount()
  assert.equal(page.elements.get('themeToggle').attrs['aria-label'], '切換為暖白深藍風格')
  page.click('langToggle')
  page.root.lang = 'en'
  page.flush()
  assert.equal(page.elements.get('themeLabel').textContent, 'Midnight teal')
  assert.equal(page.elements.get('themeToggle').attrs['aria-label'], 'Switch to porcelain blue')
  page.click('themeToggle')
  assert.equal(page.elements.get('themeLabel').textContent, 'Porcelain blue')
  assert.equal(page.elements.get('themeToggle').attrs.title, 'Switch to midnight teal')
  page.click('langToggle')
  page.root.lang = 'zh-Hant'
  page.flush()
  assert.equal(page.elements.get('themeToggle').attrs['aria-label'], '切換為深色青綠風格')
})

test('another tab can update or clear appearance without unrelated storage events changing it', () => {
  const page = preview()
  page.mount()
  page.storageEvent({ key: themeKey, newValue: 'light' })
  assert.equal(page.root.dataset.theme, 'light')
  assert.equal(page.elements.get('themeToggle').attrs['aria-pressed'], 'true')
  page.storageEvent({ key: 'fsm_lang', newValue: 'en' })
  assert.equal(page.root.dataset.theme, 'light')
  page.storageEvent({ key: null, newValue: null })
  assert.equal(page.root.dataset.theme, 'dark')
})
