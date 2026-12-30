import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { assertEightLocaleParity, createTestContext, installDomEnvironment, loadClientBundle } from '@miorin/dsh-plugin-test-kit'
import type { SidebarRightTabDefinition } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { Command, Preferences, Reply } from '../src/lib/protocol.ts'
import { editPreferences } from '../src/lib/preferences.ts'

const id = 'dsh-workspace-commands'
const header = 'conversation.session.header.utilities'
const frame = 'conversation.hero.frame'
const tab = 'sidebar.right.pane.tab'
const bundle = loadClientBundle(new URL('../client.js', import.meta.url), { expectedId: `@miorin/${id}` })

test('one translated guide card opens its matching tab and all registrations are released', () => {
  const tabs = new Set<SidebarRightTabDefinition>()
  const ctx = createTestContext({ activeLocale: 'zh', services: {
    sidebarRightTabs: { register(def: SidebarRightTabDefinition) {
      tabs.add(def)
      return () => { tabs.delete(def) }
    } },
  } })
  bundle.plugin.apply(ctx)
  const [definition] = tabs
  assert.equal(tabs.size, 1)
  assert.equal(definition.guide?.[0].title(), '工作区命令')
  assert.equal(ctx.slots.require(tab).options.key, definition.id)
  assert.equal(ctx.slots.require(`${tab}.title`).options.key, definition.id)
  assert.equal(ctx.slots.require(header).options.id, id)
  assertEightLocaleParity(ctx.locale.getNamespace(id)!)
  ctx.disposeSync()
  assert.equal(tabs.size, 0)
  assert.equal(ctx.locale.getNamespace(id), undefined)
  ctx.assertClean()
})

const command: Command = {
  id: JSON.stringify(['.', 'package.json', 'build']), revision: 'a', name: 'build', dir: '.', source: 'package.json', tool: 'npm',
  argv: ['npm', 'run', 'build'], detail: 'tsc', internal: false,
}

function setup(t: TestContext, running = false) {
  const dom = installDomEnvironment({ fromUrl: import.meta.url })
  const opened: string[] = []
  const mounted = { sessionId: 's1' }
  const binding = { ctx: {} }
  const append = t.mock.fn((_target: typeof binding, _options: { whenDraftExists: string; prompt: string }) => 'applied')
  const focus = t.mock.fn()
  const ctx = createTestContext({ activeLocale: 'en', services: {
    sidebarRightTabs: { register: () => () => {} },
    sidebarRight: {
      mounted: { getSnapshot: () => mounted.sessionId }, isFullscreen: () => false,
      openTab: (kind: string) => opened.push(kind),
    },
    sessions: { binding: (sessionId: string) => sessionId === 's1' ? binding : undefined },
    conversation: { input: {
      for: () => ({ canInsertReferences: () => true, focus }),
      requestDraftInitialization: append,
    } },
  } })
  const requests: { action: string; dir?: string; cursor?: string }[] = []
  const current = { ...command }
  const settings = { prefs: { pinned: [], recent: [], approved: [] } as Preferences, fail: false }
  const nested = { ...command, dir: 'web/app', name: 'lint', id: JSON.stringify(['web/app', 'package.json', 'lint']) }
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    const input = JSON.parse(String(options.body))
    requests.push(input)
    const { action, dir, cursor } = input
    const root = '/sample'
    if (action === 'preferences') {
      if (settings.fail) return Response.json({ ok: false, error: 'error' })
      if (input.edit) settings.prefs = editPreferences(settings.prefs, input.edit)
      return Response.json({ ok: true, preferences: settings.prefs, runs: [] })
    }
    const status = running ? 'running' as const : requests.some(r => r.action === 'run') ? 'success' as const : 'failed' as const
    const runs = [{ id: 'r1', command: current, status, output: 'Build output', code: status === 'success' ? 0 : 1, started: 0, ended: 2 }]
    const result: Reply = action === 'workspace' ? { ok: true, root, runs }
      : action === 'search' ? { ok: true, runs, batch: { commands: cursor ? [nested] : [current], cursor: cursor ? undefined : 'next', oversized: false } }
      : action === 'catalog' ? { ok: true, runs, catalog: { root, dir, oversized: false,
        commands: dir === '.' ? [current] : dir === 'web/app' ? [nested] : [],
        children: dir === '.' ? ['web', 'api'] : dir === 'web' ? ['web/app'] : [] } }
      : { ok: true, started: 'r1', runs }
    return Response.json(result)
  })
  bundle.plugin.apply(ctx)
  const roots = bundle.createRootManager()
  t.after(async () => {
    await roots.unmountAllAsync()
    ctx.disposeSync()
    dom.restore()
    ctx.assertClean()
  })
  const click = (selector: string) => roots.act(async () => {
    const target = document.querySelector<HTMLButtonElement>(selector)
    assert.ok(target, selector)
    target.click()
  })
  return { ctx, roots, click, mounted, binding, append, focus, opened, requests, current, settings }
}

// DSH creates one portal component per document, stable across header preference updates.
const Portal = ({ children }: { children: unknown }) => children
const utility = { sessionId: 's1', useDocumentPortal: () => Portal,
  useSession: (select: (session: { cwd: string }) => unknown) => select({ cwd: '/sample' }) }

test('the standalone home keeps commands outside the composer until the normal header takes over', async t => {
  const { ctx, roots, click } = setup(t)
  assert.ok(!ctx.slots.has('conversation.input.left'))
  assert.ok(!ctx.slots.has('conversation.session.header.corner'))
  const render = (hero: boolean, sessionId?: string, blank = true) => bundle.createSlotElement(ctx.slots.require(frame), {
    ownerProps: {
      hero, children: 'Conversation',
      renderSlot: (name: string) => bundle.createSlotElement(ctx.slots.require(name), {
        locale: ctx.locale, ownerProps: {
          ...utility, sessionId,
          useSession: (select: (s?: { cwd: string; blank: boolean }) => unknown) =>
            select(sessionId ? { cwd: '/sample', blank } : undefined),
        },
      }),
    },
  })
  const view = await roots.mountAsync(render(true))
  assert.ok(!document.querySelector('.dsh-wc-trigger'))
  await roots.act(async () => view.rerender(render(true, 's1')))
  const button = document.querySelector<HTMLButtonElement>('.dsh-wc-trigger')!
  assert.equal(button.dataset.atlasLandmark, 'workspace-commands')
  assert.ok(document.body.textContent?.includes('Conversation'))
  await click('.dsh-wc-trigger')
  assert.ok(document.querySelector('.dsh-wc-menu'))
  view.rerender(render(true, 's1', false))
  assert.ok(!document.querySelector('.dsh-wc-trigger,.dsh-wc-menu'))
  view.rerender(render(false, 's1'))
  assert.ok(!document.querySelector('.dsh-wc-trigger'))
  assert.equal(document.body.textContent, 'Conversation')
})

test('the utility dismisses on an outside pointer and routes All commands to the current session', async t => {
  const { ctx, roots, click, opened, requests } = setup(t)
  await roots.mountSlotAsync(ctx.slots.require(header), {
    locale: ctx.locale, ownerProps: utility,
  })
  assert.deepEqual(requests.map(r => r.action), ['preferences'])
  await click('.dsh-wc-trigger')
  assert.ok(document.querySelector('.dsh-wc-menu'))
  assert.equal(document.querySelectorAll('.dwc-head button').length, 1)
  assert.deepEqual(requests.filter(r => r.action !== 'preferences').map(r => r.dir ?? r.action), ['workspace', '.'])
  await click('.dsh-wc-toggle')
  assert.ok(!document.querySelector('.dsh-wc-menu'))
  await click('.dsh-wc-toggle')
  await roots.act(async () => { document.body.dispatchEvent(new window.Event('pointerdown', { bubbles: true })) })
  assert.ok(!document.querySelector('.dsh-wc-menu'))
  await click('.dsh-wc-trigger')
  await click('.dwc-all')
  assert.deepEqual(opened, [id])
  assert.ok(!document.querySelector('.dsh-wc-menu'))
})

test('migration retries on storage failure and never imports browser approvals or launches a command', async t => {
  const { ctx, roots, requests, settings, click } = setup(t)
  const key = 'dsh-workspace-commands:v1:/sample'
  localStorage.setItem(key, JSON.stringify({ pinned: [command.id], recent: [command.id], shortcut: command.id, approved: ['old'] }))
  settings.fail = true
  await roots.mountSlotAsync(ctx.slots.require(header), { locale: ctx.locale, ownerProps: utility })
  await click('.dsh-wc-trigger')
  assert.match(document.querySelector('[role=alert]')!.textContent!, /workspace-commands.json/)
  assert.ok(localStorage.getItem(key))
  settings.fail = false
  await roots.act(async () => { window.dispatchEvent(new window.Event('focus')) })
  assert.deepEqual(settings.prefs, { pinned: [command.id], recent: [command.id], shortcut: command.id, approved: [] })
  assert.equal(localStorage.getItem(key), null)
  assert.equal(document.querySelector('.dsh-wc-run')?.textContent, 'build')
  assert.ok(!requests.some(r => r.action === 'run'))
  settings.fail = true
  await click('.dwc-shortcut-row .dwc-detail')
  await click('.dwc-shortcut')
  assert.ok(document.querySelector('.dwc-shortcut[aria-pressed=true]'))
  assert.ok(document.querySelector('[role=alert]'))
})

test('output appends only to its visible session, and a refused draft edit keeps the result available', async t => {
  const { ctx, roots, click, mounted, binding, append, focus } = setup(t)
  await roots.mountSlotAsync(ctx.slots.require(tab), {
    locale: ctx.locale, ownerProps: { ...utility, useTabInfo: () => ({ tab: { visible: true } }) },
  })
  await click('.dwc-row .dwc-failed')
  const share = () => roots.act(async () => {
    const button = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes(ctx.locale.bind(id)('share')))
    assert.ok(button)
    button.click()
  })
  mounted.sessionId = 's2'
  await share()
  assert.equal(append.mock.callCount(), 0)
  mounted.sessionId = 's1'
  append.mock.mockImplementationOnce(() => 'blocked')
  await share()
  assert.ok(document.querySelector('[role=alert]'))
  assert.equal(focus.mock.callCount(), 0)
  await share()
  assert.ok(!document.querySelector('[role=alert]'))
  assert.equal(focus.mock.callCount(), 1)
  const [target, options] = append.mock.calls.at(-1)!.arguments
  assert.ok(target === binding)
  assert.equal(options.whenDraftExists, 'append')
  assert.match(options.prompt, /Build output/)
})

test('editing a running task keeps the output mounted and syncs both settings without process actions', async t => {
  const { ctx, roots, click, requests } = setup(t, true)
  await roots.mountSlotAsync(ctx.slots.require(header), { locale: ctx.locale, ownerProps: utility })
  await roots.mountSlotAsync(ctx.slots.require(tab), {
    locale: ctx.locale, ownerProps: { ...utility, useTabInfo: () => ({ tab: { visible: true } }) },
  })
  await click('[data-compact=false] .dwc-row .dwc-detail')
  const log = document.querySelector('[data-compact=false] .dwc-output')
  assert.equal(log?.textContent, 'Build output')
  await click('.dwc-title .dwc-remember')
  await click('button.dwc-shortcut')
  assert.ok(document.querySelector('.dsh-wc-run'))
  await click('.dsh-wc-toggle')
  assert.equal(document.querySelectorAll('.dsh-wc-menu .dwc-detail').length, 1)
  assert.ok(!document.querySelector('.dsh-wc-menu .dwc-launch'))
  await click('.dsh-wc-menu .dwc-shortcut-row .dwc-detail')
  const menuLog = document.querySelector('.dsh-wc-menu .dwc-output')
  assert.ok(menuLog)
  assert.equal(document.querySelectorAll('.dsh-wc-menu .dwc-title button[aria-pressed=true]').length, 2)
  assert.equal(document.querySelector('.dsh-wc-menu button.dwc-shortcut')?.getAttribute('title'), ctx.locale.bind(id)('removeShortcut'))
  await click('.dsh-wc-menu .dwc-shortcut')
  assert.ok(document.querySelector('[data-compact=false] .dwc-shortcut[aria-pressed=false]'))
  await click('.dsh-wc-menu .dwc-remember')
  assert.ok(!document.querySelector('[data-compact=false] .dwc-title [aria-pressed=true],.dsh-wc-run'))
  assert.ok(log === document.querySelector('[data-compact=false] .dwc-output'))
  assert.ok(menuLog === document.querySelector('.dsh-wc-menu .dwc-output'))
  assert.ok(document.querySelector('[data-compact=false] .dwc-action.dwc-failed'))
  assert.ok(!requests.some(r => r.action === 'run' || r.action === 'stop'))
})

test('only expanded folders load, cached reopen costs nothing and explicit search reaches unopened folders', async t => {
  const { ctx, roots, click, requests } = setup(t)
  await roots.mountSlotAsync(ctx.slots.require(tab), {
    locale: ctx.locale, ownerProps: { ...utility, useTabInfo: () => ({ tab: { visible: true } }) },
  })
  const dirs = () => requests.filter(r => r.action === 'catalog').map(r => r.dir)
  assert.deepEqual(dirs(), ['.'])
  assert.ok(!document.querySelector('[data-folder="web/app"]'))
  await click('[data-folder="web"] > button')
  assert.deepEqual(dirs(), ['.', 'web'])
  await click('[data-folder="web"] > button')
  await click('[data-folder="web"] > button')
  assert.deepEqual(dirs(), ['.', 'web'])
  await roots.act(async () => {
    const input = document.querySelector<HTMLInputElement>('.dwc-search input')!
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input, 'lint')
    input.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  assert.deepEqual(requests.filter(r => r.action === 'search').map(r => r.cursor), [undefined, 'next'])
  assert.match(document.querySelector('.dwc-detail')!.textContent!, /lint/)
  await click('.dwc-detail')
  assert.match(document.querySelector('.dwc-card')!.textContent!, /web\/app/)
  assert.ok(!requests.some(r => r.action === 'run'))
})

test('a single shortcut action pins, replaces and removes without changing approval or running commands', async t => {
  const { ctx, roots, click, requests } = setup(t)
  await roots.mountSlotAsync(ctx.slots.require(header), { locale: ctx.locale, ownerProps: utility })
  await roots.mountSlotAsync(ctx.slots.require(tab), {
    locale: ctx.locale, ownerProps: { ...utility, useTabInfo: () => ({ tab: { visible: true } }) },
  })
  const tLabel = ctx.locale.bind(id)
  const action = () => document.querySelector('.dwc-title button.dwc-shortcut')?.getAttribute('title')
  await click('[data-folder="."] .dwc-detail')
  assert.equal(action(), tLabel('shortcut'))
  const controls = document.querySelectorAll('.dwc-title button[aria-pressed=false]')
  assert.equal(controls.length, 2)
  for (const button of controls) {
    assert.ok(button.querySelector('svg'))
    assert.ok(button.getAttribute('aria-label'))
    assert.equal(button.textContent, '')
  }
  assert.ok(!document.querySelector('.dwc-card input, .dwc-card .dwc-shortcut, .dwc-card .dwc-remember'))
  await click('.dwc-remember')
  assert.equal(document.querySelector('.dwc-remember')?.getAttribute('title'), tLabel('restoreConfirmation'))
  await click('button.dwc-shortcut')
  assert.equal(action(), tLabel('removeShortcut'))
  await click('.dwc-head button')
  await click('[data-folder="web"] > button')
  await click('[data-folder="web/app"] > button')
  await click('[data-folder="web/app"] .dwc-detail')
  assert.equal(action(), tLabel('replaceShortcut'))
  assert.equal(document.querySelector('.dsh-wc-run')?.textContent, 'build')
  await click('button.dwc-shortcut')
  assert.equal(action(), tLabel('removeShortcut'))
  assert.equal(document.querySelector('.dsh-wc-run')?.textContent, 'lint')
  assert.ok(document.querySelector('.dwc-remember[aria-pressed=false]'))
  await click('button.dwc-shortcut')
  assert.equal(action(), tLabel('shortcut'))
  assert.ok(!document.querySelector('.dsh-wc-run'))
  await click('.dwc-head button')
  await click('[data-folder="."] .dwc-detail')
  assert.ok(document.querySelector('.dwc-remember[aria-pressed=true]'))
  assert.ok(!requests.some(r => r.action === 'run' || r.action === 'stop'))
})

test('entry shortcut is explicit, saves without launching and checks the current revision on every click', async t => {
  const { ctx, roots, click, requests, current } = setup(t)
  await roots.mountSlotAsync(ctx.slots.require(header), { locale: ctx.locale, ownerProps: utility })
  const launches = () => requests.filter(r => r.action === 'run').length
  await click('.dsh-wc-toggle')
  await click('.dwc-row .dwc-detail')
  await click('.dwc-shortcut')
  assert.equal(document.querySelector('.dsh-wc-run')?.textContent, 'build')
  assert.ok(document.querySelector('.dsh-wc-toggle[data-atlas-landmark="workspace-commands"]'))
  await click('.dsh-wc-toggle')
  await click('.dsh-wc-run')
  assert.ok(document.querySelector('.dwc-shortcut[aria-pressed=true]'))
  await click('.dwc-remember')
  await click('.dsh-wc-toggle')
  await click('.dsh-wc-toggle')
  await click('.dwc-shortcut-row .dwc-detail')
  assert.ok(document.querySelector('.dwc-shortcut[aria-pressed=true]'))
  await click('.dsh-wc-toggle')
  assert.equal(launches(), 0)
  await click('.dsh-wc-run')
  assert.equal(launches(), 1)
  assert.ok(document.querySelector('.dwc-output'))
  current.revision = 'new'
  await click('.dsh-wc-run')
  assert.equal(launches(), 1)
  assert.ok(document.querySelector('.dwc-shortcut[aria-pressed=true]'))
  assert.ok(document.querySelector('.dwc-remember[aria-pressed=false]'))
  await click('.dwc-shortcut')
  assert.ok(!document.querySelector('.dsh-wc-run'))
})

test('a shortcut selected from an open sidebar shares its result with that sidebar', async t => {
  const { ctx, roots, click, requests } = setup(t)
  await roots.mountSlotAsync(ctx.slots.require(header), { locale: ctx.locale, ownerProps: utility })
  await roots.mountSlotAsync(ctx.slots.require(tab), {
    locale: ctx.locale, ownerProps: { ...utility, useTabInfo: () => ({ tab: { visible: true } }) },
  })
  await click('.dwc-row .dwc-detail')
  await click('.dwc-shortcut')
  await click('.dwc-remember')
  await click('.dwc-head button')
  assert.ok(document.querySelector('[data-compact=false] .dwc-row .dwc-failed'))
  await click('.dsh-wc-run')
  assert.ok(document.querySelector('[data-compact=false] .dwc-row .dwc-success'))
  assert.equal(requests.filter(r => r.action === 'run').length, 1)
})
