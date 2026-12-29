import * as React from 'react'
import { postJson } from '@miorin/dsh-http-bridge/client'
import type { PreferenceEdit, Preferences, Reply } from '../lib/protocol.ts'
import { readPreferences } from './catalog.ts'

const empty = { prefs: readPreferences(null), failed: false }
function createStore(root: string) {
  let snapshot = empty
  let queue = Promise.resolve()
  const listeners = new Set<() => void>()
  const legacy = `dsh-workspace-commands:v1:${root}`
  function update(sessionId: string, edit?: PreferenceEdit) {
    if (!root) return
    queue = queue.then(async () => {
      let old: string | null = null
      if (!edit) {
        try { old = localStorage.getItem(legacy) } catch { /* Browser storage is optional. */ }
        if (old) {
          const { pinned, recent, shortcut } = readPreferences(old)
          if (pinned.length || recent.length || shortcut) edit = { kind: 'import', pinned, recent, shortcut }
        }
      }
      try {
        const reply = await postJson<Reply>('/api/workspace-commands', {
          action: 'preferences', sessionId, root, edit,
        }, { signal: AbortSignal.timeout(10000) })
        if (!reply.ok || !reply.preferences) throw Error('Settings unavailable')
        snapshot = { prefs: reply.preferences, failed: false }
        try { if (old && localStorage.getItem(legacy) === old) localStorage.removeItem(legacy) } catch { /* Already migrated. */ }
      } catch {
        snapshot = { prefs: { ...snapshot.prefs, approved: [] }, failed: true }
      }
      for (const notify of listeners) notify()
    })
    return queue
  }
  const getSnapshot = () => snapshot
  return {
    snapshot: getSnapshot, update,
    subscribe(notify: () => void) {
      listeners.add(notify)
      return () => {
        listeners.delete(notify)
        const last = queue
        void last.then(() => {
          if (!listeners.size && queue === last && stores.get(root)?.snapshot === getSnapshot) stores.delete(root)
        })
      }
    },
  }
}

const stores = new Map<string, ReturnType<typeof createStore>>()
function storeFor(root: string) {
  const store = stores.get(root) ?? createStore(root)
  stores.set(root, store)
  return store
}

export function usePreferences(root: string, sessionId: string) {
  const store = React.useMemo(() => storeFor(root), [root])
  const state = React.useSyncExternalStore(store.subscribe, store.snapshot)
  React.useEffect(() => {
    const refresh = () => { void store.update(sessionId) }
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [store, sessionId])
  return state
}

export function updatePreferences(root: string, sessionId: string, edit?: PreferenceEdit) {
  return storeFor(root).update(sessionId, edit)
}

export async function preferencesFor(root: string, sessionId: string): Promise<Preferences> {
  const store = storeFor(root)
  await store.update(sessionId)
  return store.snapshot().prefs
}
