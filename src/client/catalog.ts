import type { Command, Run } from '../lib/protocol.ts'

export interface Preferences {
  pinned: string[]
  recent: string[]
  approved: string[]
  shortcut?: string
}

export function commandRef(id: string) {
  try {
    const parts: unknown = JSON.parse(id)
    if (Array.isArray(parts) && parts.length === 3 && parts.every(x => typeof x === 'string' && x)) {
      const [dir, source, name] = parts as string[]
      return { dir, source, name }
    }
  } catch { /* Ignore invalid local preferences. */ }
}

export function readPreferences(raw: string | null): Preferences {
  try {
    const data = JSON.parse(raw ?? '{}')
    const ids = (value: unknown): string[] => Array.isArray(value)
      ? value.filter((id): id is string => typeof id === 'string') : []
    const shortcut = typeof data.shortcut === 'string' && commandRef(data.shortcut) ? data.shortcut : undefined
    return { pinned: ids(data.pinned), recent: ids(data.recent), approved: ids(data.approved), shortcut }
  } catch {
    return { pinned: [], recent: [], approved: [] }
  }
}

export function approvalKey(command: Command): string {
  return JSON.stringify([command.id, command.revision, command.argv])
}

// This filter only adds prompts. Even a benign-looking name may run arbitrary code.
export function requiresReview(command: Command): boolean {
  return !command.revision || /(?:publish|deploy|release|destroy|drop|reset|delete|purge|migrat|push|upload|clean|remove|truncate|uninstall|rollback|wipe|terraform|\brm\b)/i
    .test([command.name, command.detail, ...command.argv].join(' '))
}

export const toggle = (ids: string[], id: string) => ids.includes(id)
  ? ids.filter(item => item !== id) : [id, ...ids]

export function isApproved(prefs: Preferences, command: Command) {
  return !requiresReview(command) && prefs.approved.includes(approvalKey(command))
}

export function setApproval(prefs: Preferences, command: Command, remember: boolean): Preferences {
  const key = approvalKey(command)
  const approved = prefs.approved.filter(item => !item.startsWith(`[${JSON.stringify(command.id)},`))
  if (remember && !requiresReview(command)) approved.unshift(key)
  return { ...prefs, approved }
}

export function afterLaunch(prefs: Preferences, command: Command): Preferences {
  return {
    ...prefs,
    recent: [command.id, ...prefs.recent.filter(id => id !== command.id)].slice(0, 10),
  }
}

// Display a pasteable shell invocation without interpolating the script body.
export function invocation(command: Command): string {
  return command.argv.map(arg => /^[\w.\/:@+-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`).join(' ')
}

export function search(commands: Command[], query: string): Command[] {
  const tokens = query.trim().toLowerCase().split(/\s+/)
  return commands.filter(cmd => {
    const text = `${cmd.dir} ${cmd.name} ${cmd.tool} ${cmd.source}`.toLowerCase()
    return tokens.every(token => text.includes(token))
  }).sort((a, b) => Number(b.name.toLowerCase() === tokens.at(-1)) - Number(a.name.toLowerCase() === tokens.at(-1)))
}

type Group = { key: string; items: Command[]; label: 'running' | 'pinned' | 'recent' | 'results' | 'suggested' }

export function groups(commands: Command[], runs: Run[], prefs: Preferences, compact: boolean, query: string): Group[] {
  if (query.trim()) return [{ key: 'results', label: 'results', items: search(commands, query) }]
  const index = new Map(commands.map(cmd => [cmd.id, cmd]))
  const seen = new Set<string>()
  // The compact view already renders the shortcut above the groups.
  if (compact && prefs.shortcut) seen.add(prefs.shortcut)
  const unique = (commands: Command[]) => commands.filter(cmd => !seen.has(cmd.id) && seen.add(cmd.id))
  const lookup = (ids: string[]) => ids.flatMap(id => index.get(id) ?? [])
  const running = runs.filter(run => run.status === 'running').map(run => run.command)
  const result: Group[] = [
    { key: 'running', label: 'running', items: unique(running) },
    { key: 'pinned', label: 'pinned', items: unique(lookup(prefs.pinned)) },
    { key: 'recent', label: 'recent', items: unique(lookup(prefs.recent)).slice(0, compact ? 3 : 5) },
  ]
  if (compact) {
    const items = unique(commands.filter(cmd => cmd.dir === '.' && !cmd.internal)).slice(0, 7)
    if (items.length) result.push({ key: 'suggested', label: 'suggested', items })
  }
  return result.filter(group => group.items.length)
}
