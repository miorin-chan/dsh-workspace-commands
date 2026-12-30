import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, realpath, rename, unlink } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod'
import type { Command, PreferenceEdit, Preferences } from '../lib/protocol.ts'
import { approvalKey, editPreferences, requiresReview } from '../lib/preferences.ts'
import { allowedDirectory, safeName } from './discovery.ts'

const maxBytes = 256 * 1024
const ref = z.tuple([
  z.string().refine(dir => dir === '.' || dir.split('/').every(allowedDirectory)),
  z.string().regex(/^[.\w-]+$/), z.string().regex(safeName),
])
const fileSchema = z.strictObject({
  version: z.literal(1), pinned: z.array(ref), recent: z.array(ref).max(10), shortcut: ref.optional(),
  approved: z.array(z.tuple([ref, z.string(), z.array(z.string())])),
})
const id = z.string()
const editSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('pin'), id, active: z.boolean() }),
  z.strictObject({ kind: z.literal('shortcut'), id: id.optional() }),
  z.strictObject({ kind: z.literal('recent'), id }),
  z.strictObject({ kind: z.literal('approval'), id, key: z.string().optional() }),
  z.strictObject({ kind: z.literal('import'), pinned: z.array(id), recent: z.array(id), shortcut: id.optional() }),
])

function serialize(prefs: Preferences) {
  const parse = (s: string) => JSON.parse(s) as unknown
  const data = fileSchema.parse({
    version: 1, pinned: prefs.pinned.map(parse), recent: prefs.recent.map(parse),
    shortcut: prefs.shortcut === undefined ? undefined : parse(prefs.shortcut),
    approved: prefs.approved.map(key => {
      const [id, revision, argv] = JSON.parse(key)
      return [parse(id), revision, argv]
    }),
  })
  const text = JSON.stringify(data, null, 2) + '\n'
  if (Buffer.byteLength(text) > maxBytes) throw Error('Settings too large')
  return text
}

const missing = (e: unknown) => (e as NodeJS.ErrnoException).code === 'ENOENT'
async function read(dir: string, path: string): Promise<Preferences | undefined> {
  try {
    if (!(await lstat(dir)).isDirectory()) throw Error('Unsafe settings directory')
    const stat = await lstat(path)
    if (!stat.isFile() || stat.nlink !== 1) throw Error('Unsafe settings file')
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const opened = await handle.stat()
      if (!opened.isFile() || opened.ino !== stat.ino || opened.dev !== stat.dev || opened.size > maxBytes) throw Error('Invalid settings')
      const buffer = Buffer.alloc(opened.size + 1)
      const { bytesRead } = await handle.read(buffer)
      if (bytesRead !== opened.size) throw Error('Settings changed')
      const data = fileSchema.parse(JSON.parse(buffer.toString('utf8', 0, bytesRead)))
      const encode = (value: unknown) => JSON.stringify(value)
      return {
        pinned: data.pinned.map(encode), recent: data.recent.map(encode), shortcut: data.shortcut && encode(data.shortcut),
        approved: data.approved.map(([ref, revision, argv]) => encode([encode(ref), revision, argv])),
      }
    } finally { await handle.close() }
  } catch (e) { if (!missing(e)) throw e }
}

async function save(dir: string, path: string, text: string, current: () => boolean) {
  if (!current()) throw Error('Workspace changed')
  await mkdir(dir, { mode: 0o700 }).catch(e => { if (e.code !== 'EEXIST') throw e })
  if (await realpath(dir) !== dir || !(await lstat(dir)).isDirectory()) throw Error('Unsafe settings directory')
  const temp = join(dir, `.workspace-commands-${randomUUID()}.tmp`)
  const handle = await open(temp, 'wx', 0o600)
  try {
    try { await handle.writeFile(text) } finally { await handle.close() }
    if (await realpath(dir) !== dir || !current()) throw Error('Workspace changed')
    await rename(temp, path)
  } catch (e) {
    await unlink(temp).catch(() => {})
    throw e
  }
}

const digest = (value: string) => createHash('sha256').update(value).digest('hex')

export function workspacePreferences(ctx: Pick<Context, 'storageDomain' | 'effect'>) {
  // Workspace files are untrusted. Only the digest of the locally accepted approvals lives outside them.
  const domain = ctx.storageDomain.open({
    name: 'workspace_commands', version: 1, tables: { trust: { valueSchema: z.string() } },
  }).catch(() => undefined)
  const pending = new Map<string, Promise<unknown>>()
  ctx.effect(() => async () => {
    await Promise.allSettled(pending.values())
    await (await domain)?.close()
  })
  return async (root: string, current: () => boolean, input?: unknown, commands?: Map<string, Command>) => {
    if (!isAbsolute(root)) throw Error('Missing workspace')
    const base = await realpath(root)
    const dir = join(base, '.dsh'), path = join(dir, 'workspace-commands.json')
    const edit: PreferenceEdit | undefined = editSchema.optional().parse(input)
    async function transact(): Promise<Preferences> {
      if (!current()) throw Error('Workspace changed')
      const stored = await read(dir, path)
      const prefs = stored ?? { pinned: [], recent: [], approved: [] }
      const trust = (await domain)?.table('trust'), key = digest(base)
      if (prefs.approved.length && trust?.get(key) !== digest(JSON.stringify(prefs.approved))) prefs.approved = []
      if (!edit || edit.kind === 'import' && stored) return prefs
      if (edit.kind === 'approval') {
        if (!trust) throw Error('Local trust storage unavailable')
        const cmd = commands?.get(edit.id)
        if (edit.key !== undefined && (!cmd || requiresReview(cmd) || approvalKey(cmd) !== edit.key)) throw Error('Invalid approval')
      }
      const next = editPreferences(prefs, edit)
      await save(dir, path, serialize(next), current)
      if (edit.kind === 'approval') await trust!.put(key, digest(JSON.stringify(next.approved)))
      return next
    }
    const result = (pending.get(base) ?? Promise.resolve()).then(transact, transact)
    pending.set(base, result)
    try { return await result } finally { if (pending.get(base) === result) pending.delete(base) }
  }
}
