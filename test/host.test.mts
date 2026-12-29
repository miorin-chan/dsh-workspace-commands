import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, readFile, readdir, link, symlink } from 'node:fs/promises'
import { approvalEdit, approvalKey } from '../src/lib/preferences.ts'
import { createFileSymlink } from '../test-support/file-symlink.mts'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// Load the exact Host artifact. Some parsers load in source tests but fail when bundled.
import { apply } from '../index.js'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'wc-host-'))
  const project = join(root, 'child')
  const source = join(project, 'package.json')
  await mkdir(project)
  await writeFile(source, JSON.stringify({ scripts: { check: 'echo ok' } }))
  const session = { id: 'local' }
  const second = { id: 'second' }
  const disposers = []
  const events = new Map()
  const launches = []
  let route
  const trust = new Map()
  const ctx = {
    storageDomain: { open: async () => ({ table: () => ({ get: key => trust.get(key), put: async (key, value) => trust.set(key, value) }), close() {} }) },
    sessions: { get: id => [session, second].find(item => item.id === id) },
    workingDirectory: { get: () => root, host: () => undefined },
    connection: { fetch: { register: spec => { route = spec; return () => { route = undefined } } } },
    effect: fn => disposers.unshift(fn()),
    on: (name, fn) => events.set(name, fn),
    subprocess: {
      async resolveExecutable(name) { return '/bin/' + name },
      spawn(spec) {
        const { promise, resolve } = Promise.withResolvers()
        launches.push({ spec, resolve })
        spec.signal.addEventListener('abort', () => resolve({ signal: 'SIGTERM', exitCode: null }))
        return {
          done: promise, waitForExit: async () => true,
          collected: { stdout: { readFrom: () => ({ text: '\u001b[31mtest\u001b[0m', lossy: true }) } },
        }
      },
    },
  }
  apply(ctx)
  t.after(async () => {
    for (const dispose of disposers) await dispose()
    assert.ok(!route)
    assert.ok(root.startsWith(join(tmpdir(), 'wc-host-')))
    await rm(root, { recursive: true, force: true })
  })
  async function send(action, fields = {}, type = 'application/json') {
    const response = await route.fetch(new Request('http://localhost' + route.path, {
      method: 'POST', body: JSON.stringify({ action, sessionId: session.id, root, ...fields }),
      headers: { 'content-type': type },
    }))
    return response.ok ? response.json() : response.status
  }
  const { catalog: { commands: [cmd] } } = await send('catalog', { dir: 'child' })
  return { ctx, send, launches, cmd, project, source, events, session, root, second }
}

test('settings are lazy, merge concurrent sessions and never give a copied approval authority', async t => {
  const { send, cmd, root, second, project, launches, ctx } = await fixture(t)
  const prefs = async (edit?, sessionId = 'local') => (await send('preferences', { edit, sessionId })).preferences
  assert.deepEqual(await prefs(), { pinned: [], recent: [], approved: [] })
  assert.deepEqual(await readdir(root), ['child'])
  await Promise.all([prefs({ kind: 'pin', id: cmd.id, active: true }), prefs({ kind: 'shortcut', id: cmd.id }, second.id)])
  await prefs({ kind: 'recent', id: cmd.id })
  await prefs(approvalEdit(cmd, true))
  const expected = { pinned: [cmd.id], recent: [cmd.id], shortcut: cmd.id, approved: [approvalKey(cmd)] }
  assert.deepEqual(await prefs(undefined, second.id), expected)
  assert.deepEqual(await prefs({ kind: 'import', pinned: [], recent: [] }), expected)
  const dir = join(root, '.dsh'), path = join(dir, 'workspace-commands.json')
  assert.deepEqual(await readdir(dir), ['workspace-commands.json'])
  const text = await readFile(path, 'utf8')
  assert.deepEqual(JSON.parse(text).shortcut, ['child', 'package.json', 'check'])
  assert.ok(!text.includes(root) && !text.includes('echo ok'))
  await mkdir(join(project, '.dsh'))
  await writeFile(join(project, '.dsh', 'workspace-commands.json'), text)
  ctx.workingDirectory.get = () => project
  assert.equal((await send('preferences', { edit: { kind: 'shortcut' } })).error, 'changed')
  assert.deepEqual((await send('preferences', { root: project })).preferences, { ...expected, approved: [] })
  ctx.workingDirectory.get = () => root
  await prefs(approvalEdit(cmd, false))
  await writeFile(path, text)
  assert.deepEqual((await prefs()).approved, [])
  assert.equal((await send('run', { ...cmd, skipConfirmation: true })).error, 'changed')
  assert.equal(launches.length, 0)
})

test('damaged, oversized and linked settings are not followed or replaced', async t => {
  const { send, root, project, cmd, launches, ctx } = await fixture(t)
  const dir = join(root, '.dsh'), path = join(dir, 'workspace-commands.json')
  const edit = { kind: 'shortcut', id: cmd.id }
  ctx.workingDirectory.host = () => ({ id: 'remote' })
  assert.equal((await send('preferences', { edit })).error, 'remote')
  ctx.workingDirectory.host = () => undefined
  assert.equal((await send('preferences', { edit: { ...edit, id: JSON.stringify(['..', 'package.json', 'check']) } })).error, 'error')
  assert.equal((await send('preferences', { edit: { kind: 'approval', id: cmd.id, key: 'forged' } })).error, 'error')
  await mkdir(dir)
  for (const raw of ['{', '{"version":2}', ' '.repeat(262145)]) {
    await writeFile(path, raw)
    assert.equal((await send('preferences', { edit })).error, 'error')
    assert.equal(await readFile(path, 'utf8'), raw)
  }
  const valid = JSON.stringify({ version: 1, pinned: [], recent: [], approved: [] })
  await writeFile(path, valid)
  assert.equal((await send('preferences', { edit })).preferences.shortcut, cmd.id)
  await rm(path)
  const target = join(root, 'other-settings.json')
  await writeFile(target, valid)
  await link(target, path)
  assert.equal((await send('preferences', { edit })).error, 'error')
  assert.equal(await readFile(path, 'utf8'), valid)
  await rm(path)
  await t.test('settings file symlink', async t => {
    if (!await createFileSymlink(t, target, path)) return
    assert.equal((await send('preferences', { edit })).error, 'error')
    assert.equal(await readFile(path, 'utf8'), valid)
  })
  assert.equal(await readFile(target, 'utf8'), valid)
  await rm(dir, { recursive: true })
  await symlink(project, dir, 'junction')
  assert.equal((await send('preferences', { edit })).error, 'error')
  assert.deepEqual(await readdir(project), ['package.json'])
  assert.equal(launches.length, 0)
})

test('workspace lookup and parent browsing do not grant access to undiscovered commands', async t => {
  const { send, launches, cmd, root, second } = await fixture(t)
  const sessionId = second.id
  assert.deepEqual(await send('workspace', { sessionId }), { ok: true, root, runs: [] })
  const { catalog } = await send('catalog', { sessionId, dir: '.' })
  assert.deepEqual(catalog, { dir: '.', children: ['child'], root, commands: [], oversized: false })
  for (const dir of ['unknown', '..', 'child/../child']) {
    assert.equal((await send('catalog', { sessionId, dir })).error, 'missing')
  }
  assert.equal((await send('run', { ...cmd, sessionId })).error, 'changed')
  assert.equal(launches.length, 0)
  assert.deepEqual((await send('catalog', { sessionId, dir: 'child' })).catalog.commands, [cmd])
})

test('search advances on demand with single-use, session-bound cursors and launchable results', async t => {
  const { send, root, second, launches, events, session } = await fixture(t)
  for (let i = 0; i < 63; i++) await mkdir(join(root, `dir${i}`))
  const first = (await send('search')).batch
  assert.ok(first.cursor)
  assert.deepEqual(first.commands.map(cmd => cmd.dir), ['child'])
  assert.equal((await send('search', { cursor: first.cursor, sessionId: second.id })).error, 'changed')
  const { cursor } = (await send('search')).batch
  assert.equal((await send('search', { cursor: first.cursor })).error, 'changed')
  // Sorted last. A snapshot taken during the first batch could not include this command.
  await writeFile(join(root, 'dir9', 'Makefile'), 'lint:\n')
  const last = (await send('search', { cursor })).batch
  assert.ok(!('cursor' in last))
  assert.deepEqual(last.commands.map(cmd => cmd.dir), ['dir9'])
  assert.equal((await send('search', { cursor })).error, 'changed')
  assert.ok((await send('run', last.commands[0])).started)
  assert.equal(launches[0].spec.cwd, join(root, 'dir9'))
  const next = (await send('search')).batch
  events.get('session/event')(session, { type: 'workspace-root/change' })
  assert.equal((await send('search', { cursor: next.cursor })).error, 'changed')
  assert.equal((await send('run', last.commands[0])).error, 'changed')
  assert.equal(launches.length, 1)
})

test('launch binds only the discovered invocation, limits concurrency, captures result and stops on disposal', async t => {
  const { send, launches, cmd, project, events, session } = await fixture(t)
  const first = await send('run', { ...cmd, argv: ['other'], dir: '..' })
  assert.ok(first.started)
  assert.deepEqual(launches[0].spec.argv, ['/bin/npm', 'run', 'check'])
  assert.equal(launches[0].spec.cwd, project)
  assert.equal((await send('run', cmd)).error, 'busy')
  assert.equal(launches.length, 1)
  launches[0].resolve({ exitCode: 2, signal: null })
  const [failed] = (await send('status')).runs
  assert.equal(failed.code, 2)
  assert.equal(failed.status, 'failed')
  assert.equal(failed.output, '…\ntest')
  const { started } = await send('run', cmd)
  await send('stop', { id: started })
  assert.equal((await send('status')).runs[0].status, 'stopped')
  await send('run', cmd)
  events.get('session/disposed')(session)
  assert.equal(launches[2].spec.signal.aborted, true)
  assert.equal((await send('status')).error, 'changed')
})

test('unknown sessions, remote roots, non-JSON, stale projects and changed scripts cannot launch', async t => {
  const { send, launches, cmd, source, ctx } = await fixture(t)
  assert.equal(await send('run', cmd, 'text/plain'), 415)
  assert.equal((await send('run', { ...cmd, sessionId: 'other' })).error, 'unavailable')
  assert.equal((await send('run', { ...cmd, id: 'unknown' })).error, 'changed')
  assert.equal((await send('run', { ...cmd, root: '/other' })).error, 'changed')
  await writeFile(source, JSON.stringify({ scripts: { check: 'echo changed' } }))
  assert.equal((await send('run', cmd)).error, 'changed')
  ctx.workingDirectory.host = () => ({ id: 'remote' })
  assert.equal((await send('catalog')).error, 'remote')
  assert.equal(launches.length, 0)
})

test('directory change during executable lookup cancels a pending launch', async t => {
  const { ctx, events, session, send, launches, cmd } = await fixture(t)
  const lookup = Promise.withResolvers()
  ctx.subprocess.resolveExecutable = () => lookup.promise
  assert.ok((await send('run', cmd)).started)
  events.get('session/event')(session, { type: 'workspace-root/change' })
  lookup.resolve('/bin/npm')
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(launches.length, 0)
})
