import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { assertEightLocaleParity, createTestContext, installDomEnvironment, loadClientBundle } from '@miorin/dsh-plugin-test-kit'
import type { SidebarRightTabDefinition } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { Command, Reply } from '../src/lib/protocol.ts'

const id = 'dsh-workspace-commands'
const header = 'conversation.session.header.utilities'
const composer = 'conversation.input.left'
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
  id: 'build', revision: 'a', name: 'build', dir: '.', source: 'package.json', tool: 'npm',
  argv: ['npm', 'run', 'build'], detail: 'tsc', internal: false,
}

function setup(t: TestContext) {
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
  t.mock.method(globalThis, 'fetch', async () => Response.json({
    ok: true, catalog: { root: '/sample', commands: [command], truncated: false },
    runs: [{ id: 'r1', command, status: 'failed', output: 'Build output', code: 1, started: 0, ended: 2 }],
  } satisfies Reply))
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
  return { ctx, roots, click, mounted, binding, append, focus, opened }
}

const utility = { sessionId: 's1', useDocumentPortal: () => ({ children }: { children: unknown }) => children }

test('the empty session offers commands above the composer until the normal header takes over', async t => {
  const { ctx, roots, click } = setup(t)
  const session = { blank: true, running: false, promptAttempted: false }
  const conversation = { activeTargets: new Set<string>() }
  const render = () => bundle.createSlotElement(ctx.slots.require(composer), {
    locale: ctx.locale, ownerProps: {
      ...utility,
      useSession: (select: (s: typeof session) => boolean) => select(session),
      useConversation: (select: (c: typeof conversation) => boolean) => select(conversation),
    },
  })
  const view = await roots.mountAsync(render())
  const button = document.querySelector<HTMLButtonElement>('.dsh-wc-trigger')!
  Object.defineProperty(document.documentElement, 'clientHeight', { value: 720 })
  button.getBoundingClientRect = () => new window.DOMRect(100, 500, 28, 28)
  await click('.dsh-wc-trigger')
  const layer = document.querySelector<HTMLElement>('.dsh-wc-menu')!
  assert.equal(layer.style.bottom, '226px')
  conversation.activeTargets.add('chat')
  view.rerender(render())
  assert.ok(!document.querySelector('.dsh-wc-trigger,.dsh-wc-menu'))
  conversation.activeTargets.clear()
  session.promptAttempted = true
  view.rerender(render())
  assert.ok(!document.querySelector('.dsh-wc-trigger'))
})

test('the utility dismisses on an outside pointer and routes All commands to the current session', async t => {
  const { ctx, roots, click, opened } = setup(t)
  await roots.mountSlotAsync(ctx.slots.require(header), {
    locale: ctx.locale, ownerProps: utility,
  })
  await click('.dsh-wc-trigger')
  assert.ok(document.querySelector('.dsh-wc-menu'))
  await roots.act(async () => { document.body.dispatchEvent(new window.Event('pointerdown', { bubbles: true })) })
  assert.ok(!document.querySelector('.dsh-wc-menu'))
  await click('.dsh-wc-trigger')
  await click('.dwc-all')
  assert.deepEqual(opened, [id])
  assert.ok(!document.querySelector('.dsh-wc-menu'))
})

test('output appends only to its visible session, and a refused draft edit keeps the result available', async t => {
  const { ctx, roots, click, mounted, binding, append, focus } = setup(t)
  await roots.mountSlotAsync(ctx.slots.require(tab), {
    locale: ctx.locale, ownerProps: { sessionId: 's1', useTabInfo: () => ({ tab: { visible: true } }) },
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
