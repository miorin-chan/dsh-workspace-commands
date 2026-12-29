import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import type { Command, Run, ViewProps } from '../src/lib/protocol.ts'
import { groups, readPreferences } from '../src/client/catalog.ts'
import { approvalEdit, approvalKey, editPreferences, requiresReview } from '../src/lib/preferences.ts'

const build: Command = { id: 'web:build', dir: 'apps/web', name: 'build', source: 'package.json', tool: 'pnpm', argv: ['pnpm', 'run', 'build'], revision: 'v1', detail: 'tsc', internal: false }
const deploy = { ...build, id: 'api:deploy', dir: 'apps/api', name: 'deploy', argv: ['npm', 'run', 'deploy'] }

test('all supported locales include the same runtime labels and only English and Chinese declare details', async () => {
  const labels = await Promise.all(['en', 'zh', 'ja', 'de', 'es', 'fr', 'pt', 'ru'].map(async code => {
    const { ui, meta } = JSON.parse(await readFile(new URL(`../locale/${code}.json`, import.meta.url), 'utf8'))
    assert.equal(meta.title, ui.title)
    assert.equal(!!meta.detail, ['en', 'zh'].includes(code))
    assert.ok(Object.values(ui).every(value => typeof value === 'string' && value.trim()))
    return Object.keys(ui).sort()
  }))
  for (const keys of labels) assert.deepEqual(keys, labels[0])
})

test('confirmation is tied to the manifest, project command and executable, and cannot be remembered for risky operations', () => {
  const empty = readPreferences('not valid JSON')
  const approved = editPreferences(empty, approvalEdit(build, true))
  assert.deepEqual(approved.recent, [])
  assert.deepEqual(approved.approved, [approvalKey(build)])
  for (const changed of [{ revision: 'v2' }, { id: 'api:build' }, { argv: ['bun', 'run', 'build'] }]) {
    assert.ok(!approved.approved.includes(approvalKey({ ...build, ...changed })))
  }
  for (const risky of [deploy, { ...build, detail: 'npm publish' }, { ...build, name: 'db:reset' }]) {
    assert.ok(requiresReview(risky))
    assert.deepEqual(editPreferences(empty, approvalEdit(risky, true)).approved, [])
  }
  assert.deepEqual(editPreferences(approved, approvalEdit(build, false)).approved, [])
})

test('quick menu deduplicates pinned, recent and running commands, but search still reaches hidden scripts', () => {
  const internal = { ...build, name: 'prepare', id: 'prepare', internal: true }
  const run: Run = { command: build, id: '1', status: 'running', started: 10, output: '' }
  const prefs = { recent: [build.id, deploy.id], pinned: [build.id, 'deleted', deploy.id], approved: [] }
  const commands = [build, deploy, internal]
  const quick = groups(commands, [run], prefs, true, '')
  assert.deepEqual(quick.map(group => [group.label, group.items.map(item => item.name)]), [['running', ['build']], ['pinned', ['deploy']]])
  assert.deepEqual(groups(commands, [], prefs, true, 'WEB pre')[0].items, [internal])
  assert.deepEqual(groups(commands, [], readPreferences(null), true, ''), [])
})

test('React menu and panel share pins, confirm keyboard launches, preserve run context and isolate workspaces', async t => {
  const dom = new JSDOM('<div id="app"></div>', { url: 'https://workspace.test' })
  const { window } = dom
  const { document } = window
  Object.assign(globalThis, { window, document, localStorage: window.localStorage, IS_REACT_ACT_ENVIRONMENT: true })
  const { createRoot } = await import('react-dom/client')
  const { createElement: h, act } = await import('react')
  const { View } = await import('../src/client/view.ts')
  const root = createRoot(document.querySelector('#app')!)
  t.after(async () => {
    await act(async () => root.unmount())
    dom.window.close()
    for (const key of ['window', 'document', 'localStorage', 'IS_REACT_ACT_ENVIRONMENT']) Reflect.deleteProperty(globalThis, key)
  })
  const launches: Command[] = []
  const stopped: Run[] = []
  const drafts: string[] = []
  const settings = new Map()
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const { root, edit } = JSON.parse(options.body)
    const previous = settings.get(root) ?? readPreferences(null)
    const preferences = edit ? editPreferences(previous, edit) : previous
    settings.set(root, preferences)
    return Response.json({ ok: true, preferences, runs: [] })
  })
  const run: Run = { id: 'task', command: build, status: 'running', started: 1, output: 'checking' }
  const props: ViewProps = {
    sessionId: 'local',
    root: '/work/apps/web', commands: [{ ...build, dir: '.' }, { ...deploy, dir: '.' }], runs: [], compact: false, loading: false, error: '',
    folders: new Map(), oversized: false, searching: false, loadFolder() {}, searchWorkspace: () => () => {},
    t: key => key, refresh() {}, openPanel() {}, share: text => drafts.push(text), stop: item => stopped.push(item),
    async run(cmd) { launches.push(cmd); return run },
  }
  const render = () => act(async () => root.render(h('div', null, h(View, props), h(View, { ...props, compact: true }))))
  const quick = () => document.querySelector('[data-compact=true]')!
  const panel = () => document.querySelector('[data-compact=false]')!
  const click = (selector: string) => act(async () => quick().querySelector<HTMLElement>(selector)!.click())
  const key = (key: string) => act(async () => {
    document.activeElement!.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
  await render()
  await key('Enter')
  assert.ok(!quick().querySelector('.dwc-card'), 'unselected Enter cannot start a command')
  await click('[aria-label=pin]')
  assert.equal(panel().querySelector('.dwc-group span')?.textContent, 'pinned')
  await key('ArrowDown')
  await click('[aria-label=unpin]')
  await key('Enter')
  assert.ok(!quick().querySelector('.dwc-card'), 'reordering cannot silently select another row')
  await key('ArrowDown')
  await key('Enter')
  assert.deepEqual(launches, [])
  assert.match(quick().querySelector('.dwc-card')!.textContent!, /\/work\/apps\/web/)
  await click('.dwc-remember')
  await key('Escape')
  await click('.dwc-detail span')
  assert.ok(quick().querySelector('.dwc-remember[aria-pressed=true]'))
  await click('.dwc-remember')
  await key('Escape')
  await click('.dwc-launch')
  assert.equal(launches.length, 0)
  await click('.dwc-remember')
  await click('.dwc-primary')
  assert.deepEqual(launches, [props.commands[0]])
  await click('.dwc-action.dwc-failed')
  assert.deepEqual(stopped, [run])
  props.runs = [{ ...run, output: 'missing input', status: 'failed', code: 9 }]
  await render()
  await click('.dwc-share')
  assert.match(drafts[0], /pnpm run build[\s\S]+apps\/web[\s\S]+exit 9[\s\S]+missing input/)
  await key('Escape')
  assert.equal(quick().querySelector('.dwc-launch')?.textContent, '')
  await click('.dwc-detail small')
  assert.ok(quick().querySelector('.dwc-remember[aria-pressed=true]'))
  assert.equal(launches.length, 1, 'clicking the row must not launch an approved command')
  await key('Escape')
  await key('ArrowDown')
  await key('Enter')
  assert.ok(quick().querySelector('.dwc-card'))
  assert.equal(launches.length, 1, 'opening a highlighted result only shows its details')
  await key('Escape')
  await click('.dwc-launch')
  assert.equal(launches.length, 2)
  props.root = '/elsewhere'
  props.runs = []
  await render()
  assert.ok(!panel().querySelector('[aria-label=unpin]'))
  await click('.dwc-launch')
  assert.equal(launches.length, 2)
  assert.ok(quick().querySelector('.dwc-remember[aria-pressed=false]'))
  await key('Escape')
  await click('[title*="deploy"]')
  assert.ok(!quick().querySelector('.dwc-remember'))
  assert.ok(quick().querySelector('.dwc-title button.dwc-shortcut'))
  assert.ok(quick().querySelector('.dwc-primary'))
})
