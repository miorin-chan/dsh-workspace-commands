import * as React from 'react'
import { readPreferences, type Preferences } from './catalog.ts'

const updates = new Set<() => void>()
const keyFor = (root: string) => `dsh-workspace-commands:v1:${root}`

function snapshot(root: string) {
  try { return root ? localStorage.getItem(keyFor(root)) : null } catch { return null }
}

export const preferencesFor = (root: string) => readPreferences(snapshot(root))

export function updatePreferences(root: string, change: (previous: Preferences) => Preferences) {
  if (!root) return
  const key = keyFor(root)
  try {
    localStorage.setItem(key, JSON.stringify(change(preferencesFor(root))))
  } catch { return }
  for (const notify of updates) notify()
}

export function usePreferences(root: string) {
  const subscribe = React.useCallback((notify: () => void) => {
    const key = keyFor(root)
    const sync = (event: StorageEvent) => { if (!event.key || event.key === key) notify() }
    window.addEventListener('storage', sync)
    updates.add(notify)
    return () => {
      window.removeEventListener('storage', sync)
      updates.delete(notify)
    }
  }, [root])
  const raw = React.useSyncExternalStore(subscribe, () => snapshot(root))
  return React.useMemo(() => readPreferences(raw), [raw])
}
