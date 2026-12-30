import * as React from 'react'
import type { PluginContext } from './index.ts'
import { postJson } from '@miorin/dsh-http-bridge/client'
import type { Action, Command, Folder, Page, Reply, Run, ViewProps } from '../lib/protocol.ts'
import { commandRef, isApproved } from './catalog.ts'
import { preferencesFor, updatePreferences } from './preferences.ts'
import { View } from './view.ts'

export interface ShortcutResult { root: string; page?: Page; error?: string }
type Props = Pick<ViewProps, 'compact' | 't' | 'share' | 'openPanel'> & {
  ctx: PluginContext; sessionId: string; initial?: ShortcutResult
}
type State = Pick<ViewProps, 'root' | 'commands' | 'folders' | 'runs' | 'loading' | 'error' | 'oversized' | 'searching'>
const empty: State = { root: '', commands: [], folders: new Map(), runs: [], loading: true, error: '', oversized: false, searching: false }

async function send(sessionId: string, action: Action): Promise<Reply> {
  try {
    return await postJson<Reply>('/api/workspace-commands', { ...action, sessionId }, { signal: AbortSignal.timeout(30000) })
  } catch (error) {
    const forbidden = error instanceof Error && 'status' in error && error.status === 403
    return { ok: false, error: forbidden ? 'unavailable' : 'error' }
  }
}

// Only a click on the named button enters this path. Mounts, preference changes and retries never launch tasks.
export async function runShortcut(sessionId: string, root: string, id: string): Promise<ShortcutResult> {
  const ref = commandRef(id)
  if (!ref) return { root, error: 'changed' }
  const reply = await send(sessionId, { action: 'catalog', root, dir: ref.dir })
  if (!reply.ok) return { root, error: reply.error }
  const command = reply.catalog?.commands.find(c => c.id === id)
  const prefs = await preferencesFor(root, sessionId)
  if (!command || reply.catalog?.root !== root || prefs.shortcut !== id) return { root, error: 'changed' }
  const current = reply.runs.find(r => r.command.id === id && r.status === 'running')
  if (current) return { root, page: { kind: 'output', run: current } }
  if (!isApproved(prefs, command)) return { root, page: { kind: 'review', command } }
  const result = await send(sessionId, { action: 'run', root, id, revision: command.revision, skipConfirmation: true, shortcut: true })
  if (!result.ok) return { root, error: result.error }
  const run = result.runs.find(r => r.id === result.started)
  if (!run) return { root, error: 'error' }
  void updatePreferences(root, sessionId, { kind: 'recent', id })
  return { root, page: { kind: 'output', run } }
}

// A session shares one lazy directory cache and one resumable search across both surfaces.
function createStore(sessionId: string) {
  let state = empty
  let timer: ReturnType<typeof setTimeout> | undefined
  let generation = 0
  let pending = Promise.resolve<Run | undefined>(undefined)
  let cursor: string | undefined
  let complete = false
  let scanning = false
  let searches = 0
  const commands = new Map<string, Command>()
  const subscribers = new Set<() => void>()
  function publish(next: Partial<State>) {
    state = { ...state, ...next }
    for (const update of subscribers) update()
  }
  function reset(error = '', root = '') {
    generation++
    commands.clear()
    cursor = undefined
    scanning = complete = false
    clearTimeout(timer)
    publish({ ...empty, root, loading: !error, error })
  }
  function poll() {
    clearTimeout(timer)
    if (subscribers.size && state.runs.some(r => r.status === 'running')) {
      timer = setTimeout(() => request({ action: 'status', root: state.root }), state.error ? 3000 : 750)
    }
  }
  function request(action: Action) {
    const ticket = generation
    pending = pending.then(async () => {
      if (ticket !== generation || !subscribers.size && action.action !== 'run' && action.action !== 'stop') return
      const reply = await send(sessionId, action)
      if (ticket !== generation) return
      if (!reply.ok) {
        if (reply.error === 'remote' || reply.error === 'unavailable' || reply.error === 'changed') reset(reply.error)
        else if (action.action === 'catalog') {
          const failure = reply.error === 'missing' ? 'missing' : 'error'
          publish({ folders: new Map(state.folders).set(action.dir, failure) })
        } else {
          publish({ error: reply.error, loading: false, searching: false })
          if (action.action === 'status') poll()
        }
        return
      }
      const next: Partial<State> = { runs: reply.runs }
      if (action.action === 'workspace') {
        if (!reply.root) { reset('error'); return }
        next.root = reply.root
        next.loading = false
      }
      const data = reply.catalog ?? reply.batch
      if (data) {
        if (reply.catalog) {
          const { dir } = reply.catalog
          next.folders = new Map(state.folders).set(dir, reply.catalog)
        }
        for (const cmd of data.commands) commands.set(cmd.id, cmd)
        if (data.commands.length || reply.catalog) next.commands = [...commands.values()]
        next.oversized = state.oversized || data.oversized
      }
      if (action.action === 'search') {
        cursor = reply.batch?.cursor
        complete = !cursor
        next.searching = !!cursor && searches > 0
      }
      if (action.action === 'run' || action.action === 'stop' || action.action === 'status') next.error = ''
      publish(next)
      poll()
      return reply.runs.find(run => run.id === reply.started)
    })
    return pending
  }
  async function scan() {
    if (scanning || complete || !state.root || !searches) return
    const ticket = generation
    scanning = true
    publish({ searching: true })
    while (ticket === generation && searches && subscribers.size && !complete && !state.error) {
      await request({ action: 'search', root: state.root, cursor })
    }
    if (ticket === generation) {
      scanning = false
      publish({ searching: false })
    }
  }
  function refresh() {
    reset('', state.root)
    void request({ action: 'workspace' })
  }
  return {
    snapshot: () => state, request, refresh,
    loadFolder(dir: string) {
      if (!state.root || state.folders.has(dir)) return
      publish({ folders: new Map(state.folders).set(dir, 'loading') })
      void request({ action: 'catalog', root: state.root, dir })
    },
    searchWorkspace() {
      searches++
      void scan()
      return () => { searches-- }
    },
    subscribe(update: () => void) {
      subscribers.add(update)
      if (subscribers.size === 1) refresh()
      return () => {
        subscribers.delete(update)
        if (!subscribers.size) reset()
      }
    },
  }
}

const stores = new WeakMap<PluginContext, Map<string, ReturnType<typeof createStore>>>()
function storeFor(ctx: PluginContext, sessionId: string) {
  const sessions = stores.get(ctx) ?? new Map<string, ReturnType<typeof createStore>>()
  stores.set(ctx, sessions)
  const store = sessions.get(sessionId) ?? createStore(sessionId)
  sessions.delete(sessionId)
  sessions.set(sessionId, store)
  if (sessions.size > 6) sessions.delete(sessions.keys().next().value!)
  return store
}

export function Connected({ ctx, sessionId, initial, ...props }: Props) {
  const store = React.useMemo(() => storeFor(ctx, sessionId), [ctx, sessionId])
  const state = React.useSyncExternalStore(store.subscribe, store.snapshot)
  const { root } = state
  React.useEffect(() => {
    // A sidebar already open when the shortcut was clicked may have no poll scheduled.
    if (initial?.page?.kind === 'output' && initial.root === root) void store.request({ action: 'status', root })
  }, [initial, root, store])
  const [notice, setNotice] = React.useState(initial?.error)
  const error = state.error || notice
  return React.createElement(View, {
    key: JSON.stringify([sessionId, root]), sessionId, ...props, ...state,
    initialPage: initial?.root === root ? initial.page : undefined,
    error: error ? props.t(error) : '', loadFolder: store.loadFolder, searchWorkspace: store.searchWorkspace,
    refresh: () => { setNotice(undefined); store.refresh(); void updatePreferences(root, sessionId) },
    run: ({ id, revision }, skipConfirmation) => store.request({ action: 'run', root, id, revision, skipConfirmation }),
    stop: ({ id }) => { void store.request({ action: 'stop', root, id }) },
  })
}
