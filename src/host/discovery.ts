import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, opendir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import stripJsonComments from 'strip-json-comments'
import { parse as parseYaml } from 'yaml'
import type { Catalog, Command } from '../lib/protocol.ts'

const batchSize = 64
const maxBytes = 256 * 1024
const skipped = new Set([
  'node_modules', 'vendor', 'target', 'build', 'dist', 'out', 'coverage', 'archive',
  'venv', '__pycache__', 'bower_components', 'DerivedData', 'Pods',
])
const makefiles = ['GNUmakefile', 'makefile', 'Makefile']
const justfiles = ['justfile', 'Justfile', '.justfile', '.Justfile']
const taskfiles = ['Taskfile.yml', 'taskfile.yml', 'Taskfile.yaml', 'taskfile.yaml',
  'Taskfile.dist.yml', 'taskfile.dist.yml', 'Taskfile.dist.yaml', 'taskfile.dist.yaml']
const managers = ['npm', 'pnpm', 'yarn', 'bun'] as const
type Manager = typeof managers[number]
const markers: [string, Manager][] = [
  ['pnpm-lock.yaml', 'pnpm'], ['pnpm-workspace.yaml', 'pnpm'], ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'], ['bun.lockb', 'bun'], ['package-lock.json', 'npm'], ['npm-shrinkwrap.json', 'npm'],
]
const manifests = new Set([
  'package.json', 'deno.json', 'deno.jsonc', 'Cargo.toml', ...makefiles, ...justfiles, ...taskfiles,
  ...markers.map(([name]) => name),
])
const lifecycle = /^(?:prepare|prepublishOnly|(?:pre|post)?(?:install|uninstall|publish|prepare|pack|version|restart|stop)|dependencies)$/
export const safeName = /^[\p{L}\p{N}_][\p{L}\p{N}_.:-]{0,127}$/u

export function allowedDirectory(part: string) {
  return part.length > 0 && !part.startsWith('.') && !skipped.has(part)
    && !/[\\/:\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(part)
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function json(text: string, comments = false) {
  const source = text.replace(/^\uFEFF/, '')
  return record(JSON.parse(comments ? stripJsonComments(source, { trailingCommas: true }) : source))
}

interface Definition { name: string; detail: string; internal?: boolean }

function* scripts(pkg: Record<string, unknown>): Generator<Definition> {
  const entries = record(pkg.scripts)
  for (const [name, detail] of Object.entries(entries)) {
    if (typeof detail !== 'string' || !detail.trim()) continue
    const linked = /^(?:pre|post)(.+)$/.exec(name)?.[1]
    yield { name, detail, internal: lifecycle.test(name) || !!linked && Object.hasOwn(entries, linked) }
  }
}

function* deno(text: string, comments: boolean): Generator<Definition> {
  const tasks = record(json(text, comments).tasks)
  for (const [name, task] of Object.entries(tasks)) {
    const detail = typeof task === 'string' ? task : record(task).command
    if (typeof detail === 'string' && detail.trim()) yield { name, detail }
  }
}

function* taskfile(text: string): Generator<Definition> {
  // No includes, templates, shell expansion or custom YAML tags.
  const doc = record(parseYaml(text, { maxAliasCount: 20, logLevel: 'error' }))
  for (const [name, task] of Object.entries(record(doc.tasks))) {
    const fields = record(task)
    if (!task || !['object', 'string'].includes(typeof task)) continue
    const description = [fields.desc, fields.summary, fields.cmd, task].find(v => typeof v === 'string')
    yield { name, detail: typeof description === 'string' ? description : '', internal: fields.internal === true }
  }
}

function* make(text: string): Generator<Definition> {
  let define = 0
  for (const line of text.replace(/\\\r?\n/g, ' ').split(/\r?\n/)) {
    if (line.startsWith('\t')) continue
    if (/^\s*(?:override\s+)?define\s/.test(line)) define++
    if (define) {
      if (/^\s*endef\b/.test(line)) define--
      continue
    }
    // Only literal rules. Skip variable assignments, pattern rules and dynamic names.
    const colon = line.indexOf(':')
    if (colon < 1 || /^:+=/.test(line.slice(colon))) continue
    const names = line.slice(0, colon).trim().split(/\s+/)
    if (!names.every(name => safeName.test(name))) continue
    const detail = line.split('##', 2)[1]?.trim() ?? ''
    for (const name of names) yield { name, detail }
  }
}

function* just(text: string): Generator<Definition> {
  let comment = ''
  let privateRecipe = false
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('#')) { comment = line.slice(1).trim(); continue }
    if (line.startsWith('[')) { privateRecipe ||= line.includes('private'); continue }
    // Required arguments need an input form. Advertise only parameterless recipes here.
    const name = /^@?([\w-]+)\s*:(?!=)/.exec(line)?.[1]
    if (name) yield { name, detail: comment, internal: privateRecipe || name.startsWith('_') }
    comment = ''
    privateRecipe = false
  }
}

function* cargo(text: string): Generator<Definition> {
  const pkg = /^[ \t]*\[package\][ \t]*(?:#.*)?$/m.test(text)
  if (!pkg && !/^[ \t]*\[workspace\][ \t]*(?:#.*)?$/m.test(text)) return
  for (const name of ['build', 'check', 'test', 'clippy', 'fmt']) yield { name, detail: '' }
  if (pkg) yield { name: 'run', detail: '' }
}

interface Project {
  dir: string
  inherited?: Manager
}

async function readSource(path: string) {
  // O_NOFOLLOW also covers a regular file replaced by a symlink after enumeration.
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const stat = await file.stat()
    if (!stat.isFile()) return
    if (stat.size > maxBytes) return { oversized: true } as const
    const bytes = Buffer.alloc(stat.size + 1)
    const { bytesRead } = await file.read(bytes)
    if (bytesRead === stat.size) return { oversized: false, text: bytes.toString('utf8', 0, bytesRead) } as const
  } finally {
    await file.close()
  }
}

async function inspect(root: string, project: Project, ancestorsOnly = false) {
  const { dir, inherited } = project
  const path = join(root, dir)
  if (await realpath(path) !== path) throw new Error('Directory is not a physical workspace path')
  const files = new Set<string>()
  const children: string[] = []
  let nestedRepo = false
  let oversized = false
  for await (const entry of await opendir(path)) {
    if (entry.name === '.git') nestedRepo = true
    if (entry.isFile() && manifests.has(entry.name)) files.add(entry.name)
    if (!ancestorsOnly && entry.isDirectory() && allowedDirectory(entry.name)) {
      children.push(dir === '.' ? entry.name : `${dir}/${entry.name}`)
    }
  }

  const commands: Command[] = []
  const ids = new Set<string>()
  const marker = markers.find(([name]) => files.has(name))?.[1]
  let manager = marker ?? (nestedRepo ? undefined : inherited)
  async function add(sources: string[], parse: (text: string, name: string) => [string[], Generator<Definition>]) {
    const source = sources.find(name => files.has(name))
    if (!source) return
    try {
      const file = await readSource(join(path, source))
      if (!file) return
      if (file.oversized) { oversized = true; return }
      const { text } = file
      const [prefix, definitions] = parse(text, source)
      if (ancestorsOnly) return
      const revision = createHash('sha256').update(JSON.stringify(prefix)).update('\0').update(text).digest('hex')
      for (const { name, detail, internal = false } of definitions) {
        if (!safeName.test(name)) continue
        const id = JSON.stringify([dir, source, name])
        if (ids.has(id)) continue
        ids.add(id)
        commands.push({ id, dir, name, source, tool: prefix[0], argv: [...prefix, name],
          detail: detail.slice(0, 320), internal, revision })
      }
    } catch {
      // A malformed or concurrently removed manifest does not invalidate sibling providers.
    }
  }
  await add(['package.json'], text => {
    const pkg = json(text)
    const declared = typeof pkg.packageManager === 'string' ? pkg.packageManager.split('@')[0] : undefined
    manager = managers.find(item => item === declared) ?? manager
    return [[manager ?? 'npm', 'run'], scripts(pkg)]
  })
  if (!ancestorsOnly) {
    await add(['deno.json', 'deno.jsonc'], (text, file) => [['deno', 'task', '--config', file], deno(text, file.endsWith('c'))])
    await add(['Cargo.toml'], text => [['cargo'], cargo(text)])
    await add(makefiles, (text, file) => [['make', '-f', file], make(text)])
    await add(justfiles, (text, file) => [['just', '--justfile', file], just(text)])
    await add(taskfiles, (text, file) => [['task', '--taskfile', file], taskfile(text)])
  }
  return { manager, commands, children: children.sort(), oversized }
}

/** Read a single directory, consulting ancestors only for package manager inheritance. */
export async function discover(root: string, dir = '.'): Promise<Catalog> {
  const parts = dir === '.' ? [] : dir.split('/')
  if (!parts.every(allowedDirectory)) throw new Error('Invalid workspace directory')
  const base = await realpath(root)
  let project: Project = { dir: '.' }
  let oversized = false
  for (const part of parts) {
    const parent = await inspect(base, project, true)
    oversized ||= parent.oversized
    project = { dir: project.dir === '.' ? part : `${project.dir}/${part}`, inherited: parent.manager }
  }
  const result = await inspect(base, project)
  return { root, dir, commands: result.commands, children: result.children, oversized: oversized || result.oversized }
}

/** Explicit search advances breadth-first only while the client requests another batch. */
export async function* search(root: string) {
  const base = await realpath(root)
  let level: Project[] = [{ dir: '.' }]
  let next: Project[] = []
  let index = 0
  while (level.length) {
    const commands: Command[] = []
    let oversized = false
    for (let count = 0; count < batchSize && level.length; count++) {
      const project = level[index++]
      const result = await inspect(base, project).catch(error => {
        if (project.dir === '.') throw error
        // A folder that disappeared or became inaccessible must not hide its siblings.
        return undefined
      })
      if (result) {
        oversized ||= result.oversized
        for (const cmd of result.commands) commands.push(cmd)
        for (const dir of result.children) next.push({ dir, inherited: result.manager })
      }
      if (index === level.length) { level = next; next = []; index = 0 }
    }
    yield { commands, oversized, more: level.length > 0 }
  }
}

export async function revalidate(root: string, command: Command): Promise<Command | undefined> {
  try {
    const result = await discover(root, command.dir)
    return result.commands.find(current => current.id === command.id && current.revision === command.revision
      && current.tool === command.tool && current.name === command.name && current.source === command.source
      && current.argv.length === command.argv.length && current.argv.every((arg, i) => arg === command.argv[i]))
  } catch {
    return undefined
  }
}
