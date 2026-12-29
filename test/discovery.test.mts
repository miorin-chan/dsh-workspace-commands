import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { discover, revalidate, search } from '../src/host/discovery.ts'
import { createFileSymlink } from '../test-support/file-symlink.mts'

async function fixture(t: TestContext, files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-discovery-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const [name, text] of Object.entries(files)) {
    const path = join(root, name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, text)
  }
  return root
}

const pkg = JSON.stringify({ scripts: { check: 'tsc' } })

test('packageManager wins over local markers, which win over inherited tools, with independent nested repos', async t => {
  const root = await fixture(t, {
    'package.json': JSON.stringify({ packageManager: 'pnpm@11', scripts: { check: 'tsc' } }),
    'yarn.lock': '',
    'apps/web/package.json': pkg,
    'apps/ui/package.json': pkg,
    'apps/ui/bun.lock': '',
    'apps/other/.git/HEAD': '',
    'apps/other/package.json': pkg,
    'apps/site/yarn.lock': '',
    'apps/site/package.json': pkg,
  })
  const commands = []
  for await (const batch of search(root)) commands.push(...batch.commands)
  assert.deepEqual(Object.fromEntries(commands.map(c => [c.dir, c.tool])), {
    '.': 'pnpm', 'apps/web': 'pnpm', 'apps/ui': 'bun', 'apps/other': 'npm', 'apps/site': 'yarn',
  })
  assert.equal(new Set(commands.map(c => c.id)).size, 5)
  for (const cmd of commands) assert.deepEqual((await discover(root, cmd.dir)).commands, [cmd])
  const web = commands.find(c => c.dir === 'apps/web')!
  assert.deepEqual(await revalidate(root, web), web)
  await writeFile(join(root, 'package.json'), pkg)
  const [changed] = (await discover(root, web.dir)).commands
  assert.equal(changed.tool, 'yarn')
  assert.notEqual(changed.revision, web.revision)
  assert.equal(await revalidate(root, web), undefined)
})

test('same-directory providers preserve distinct ids, identify lifecycle hooks and exclude option-like or unsafe names', async t => {
  const root = await fixture(t, {
    'package.json': JSON.stringify({ scripts: {
      check: 'node test', 'check:types': 'tsc', prepare: 'echo preparing', postcheck: 'echo post',
      '--help': 'invalid', 'x\ny': 'invalid', 'a;b': 'invalid', 'a && b': 'invalid', unused: false,
    } }),
    'deno.jsonc': '{ // comment\n "tasks": {"check": {"command":"deno check"}, "--bad":"echo",},}',
    'Taskfile.yml': 'version: 3\ntasks:\n  check:\n    desc: Verify\n    cmds: [echo ok]\n  helper:\n    internal: true\n    cmds: [echo private]\n',
    'Cargo.toml': '[workspace]\nmembers = []\n',
  })
  const { commands } = await discover(root)
  const named = commands.filter(c => c.name === 'check')
  assert.equal(new Set(named.map(c => c.id)).size, 4)
  assert.deepEqual(named.map(c => c.argv), [
    ['npm', 'run', 'check'], ['deno', 'task', '--config', 'deno.jsonc', 'check'],
    ['cargo', 'check'], ['task', '--taskfile', 'Taskfile.yml', 'check'],
  ])
  assert.equal(named.at(-1)?.detail, 'Verify')
  assert.deepEqual(commands.filter(c => c.internal).map(c => c.name), ['prepare', 'postcheck', 'helper'])
  assert.deepEqual(commands.filter(c => c.tool === 'npm').map(c => c.name), ['check', 'check:types', 'prepare', 'postcheck'])
  assert.equal(commands.some(c => c.name === 'run' || c.name === '--bad'), false)
})

test('literal Make rules and argument-free Just recipes are read without evaluating shell expressions', async t => {
  const root = await fixture(t, {
    'Makefile': ' '.repeat(250000) + '\nPROBE := $(shell touch EVALUATED)\n.PHONY: build\nbuild test: dep ## Run\n\techo: text\n%.o: %.c\n$(PROBE):\nbuild: test\n',
    'justfile': '# Check\n@check: test\n  echo check\nargs x:\nname := "hello"\n[private]\nhelper:\n',
    'package.json': '{broken',
    'Taskfile.yml': '[',
  })
  const { commands } = await discover(root)
  assert.deepEqual(commands.map(({ name, detail, internal }) => [name, detail, internal]), [
    ['build', 'Run', false], ['test', 'Run', false], ['check', 'Check', false], ['helper', '', true],
  ])
  await assert.rejects(access(join(root, 'EVALUATED')), { code: 'ENOENT' })
})

test('stable pins survive edits, but launch rejects changed definitions even beyond the preview, plus forged arguments', async t => {
  const manifest = (suffix: string) => JSON.stringify({ scripts: { start: 'echo '.repeat(100) + suffix } })
  const root = await fixture(t, { 'package.json': manifest('first') })
  const [before] = (await discover(root)).commands
  assert.equal(await revalidate(root, { ...before, argv: ['npm', 'run', 'else'] }), undefined)
  await writeFile(join(root, 'package.json'), manifest('second'))
  const [after] = (await discover(root)).commands
  assert.equal(before.id, after.id)
  assert.equal(before.detail, after.detail)
  assert.equal(await revalidate(root, before), undefined)
  assert.deepEqual(await revalidate(root, after), after)
})

test('discovery ignores a manifest symlink to another package', async t => {
  const temp = await fixture(t, { 'outside/package.json': pkg })
  const root = join(temp, 'repo')
  await mkdir(root)
  if (!await createFileSymlink(t, join(temp, 'outside/package.json'), join(root, 'package.json'))) return
  assert.deepEqual((await discover(root)).commands, [])
})

test('ignored trees, linked directories and an ancestor replaced after scanning are rejected', async t => {
  const temp = await fixture(t, {
    'outside/pkg/package.json': pkg, 'repo/sub/pkg/package.json': pkg,
    'repo/node_modules/lib/package.json': pkg, 'repo/dist/package.json': pkg,
    'repo/.hidden/package.json': pkg, 'repo/archive/package.json': pkg,
  })
  const root = join(temp, 'repo')
  await symlink(join(temp, 'outside'), join(root, 'linked'), 'junction')
  const { commands, children } = await discover(root)
  assert.deepEqual(commands, [])
  assert.deepEqual(children, ['sub'])
  const [item] = (await discover(root, 'sub/pkg')).commands
  for (const dir of ['../outside/pkg', '/absolute', 'sub/../sub/pkg', 'linked/pkg', 'sub\\pkg', 'node_modules/lib', 'dist', '.hidden', 'archive']) {
    await assert.rejects(discover(root, dir), /Invalid workspace directory|physical workspace path/)
    assert.equal(await revalidate(root, { ...item, dir, id: JSON.stringify([dir, item.source, item.name]) }), undefined)
  }
  await rename(join(root, 'sub'), join(root, 'old'))
  await symlink(join(temp, 'outside'), join(root, 'sub'), 'junction')
  assert.equal(await revalidate(root, item), undefined)
})

test('each folder loads one level, including deep paths, and reports oversized sources only when read', async t => {
  const root = await fixture(t, {
    'package.json': pkg, 'big/package.json': pkg + ' '.repeat(256 * 1024),
    'a/b/c/d/e/f/package.json': pkg, 'big/Makefile': 'check:\n',
  })
  const catalog = await discover(root)
  assert.equal(catalog.oversized, false)
  assert.deepEqual(catalog.children, ['a', 'big'])
  assert.deepEqual(catalog.commands.map(c => c.dir), ['.'])
  assert.deepEqual(await discover(root, 'a/b'), {
    root, dir: 'a/b', children: ['a/b/c'], commands: [], oversized: false,
  })
  const big = await discover(root, 'big')
  assert.equal(big.oversized, true)
  assert.deepEqual(big.commands.map(cmd => cmd.name), ['check'])
  const [deep] = (await discover(root, 'a/b/c/d/e/f')).commands
  assert.equal(deep.dir, 'a/b/c/d/e/f')
  assert.deepEqual(await revalidate(root, deep), deep)
})

test('folder and search include all commands of a large manifest', async t => {
  const scripts = Object.fromEntries(Array.from({ length: 1800 }, (_, i) => [`cmd${i}`, 'echo']))
  const root = await fixture(t, { 'package.json': JSON.stringify({ scripts }) })
  const { commands } = await discover(root)
  assert.equal(commands.length, 1800)
  for await (const batch of search(root)) assert.deepEqual(batch.commands, commands)
})
