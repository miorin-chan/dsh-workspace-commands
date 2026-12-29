import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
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
  const disposers = []
  const events = new Map()
  const launches = []
  let route
  const ctx = {
    sessions: { get: id => id === session.id ? session : undefined },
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
  const { catalog: { commands: [cmd] } } = await send('catalog')
  return { ctx, send, launches, cmd, project, source, events, session }
}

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
