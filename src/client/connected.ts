import * as React from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { postJson } from '@miorin/dsh-http-bridge/client'
import type { Action, Catalog, Reply, Run, ViewProps } from '../lib/protocol.ts'
import { View } from './view.ts'

type Props = Pick<ViewProps, 'compact' | 't' | 'share' | 'openPanel' | 'close'> & { ctx: Context, sessionId: string }
type State = Catalog & { runs: Run[], loading: boolean, error: string }
const empty: State = { root: '', commands: [], truncated: false, runs: [], loading: true, error: '' }

// One request queue per visible session, even when the menu and sidebar are open together.
function createStore(sessionId: string) {
  let state = empty
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending = Promise.resolve<Run | undefined>(undefined)
  const subscribers = new Set<() => void>()
  function publish(next: State) {
    state = next
    for (const update of subscribers) update()
  }
  function request(action: Action) {
    clearTimeout(timer)
    pending = pending.then(async () => {
      if (action.action === 'catalog') publish({ ...state, loading: true, error: '' })
      try {
        const reply = await postJson<Reply>('/api/workspace-commands', { ...action, sessionId }, {
          signal: AbortSignal.timeout(30000),
        })
        if (!reply.ok) {
          const reset = reply.error === 'remote' || reply.error === 'unavailable' || reply.error === 'changed'
          publish({ ...(reset ? empty : state), loading: false, error: reply.error })
          return
        }
        publish({ ...state, ...reply.catalog, runs: reply.runs, loading: false, error: '' })
        return reply.runs.find(run => run.id === reply.started)
      } catch (error) {
        const forbidden = error instanceof Error && 'status' in error && error.status === 403
        publish({ ...(forbidden ? empty : state), loading: false, error: forbidden ? 'unavailable' : 'error' })
      } finally {
        clearTimeout(timer)
        if (subscribers.size && state.runs.some(r => r.status === 'running')) {
          timer = setTimeout(() => request({ action: 'status', root: state.root }), state.error ? 3000 : 750)
        }
      }
    })
    return pending
  }
  return {
    snapshot: () => state,
    request,
    subscribe(update: () => void) {
      subscribers.add(update)
      if (subscribers.size === 1) void request({ action: 'catalog' })
      return () => {
        subscribers.delete(update)
        if (!subscribers.size) clearTimeout(timer)
      }
    },
  }
}

const stores = new WeakMap<Context, Map<string, ReturnType<typeof createStore>>>()
function storeFor(ctx: Context, sessionId: string) {
  const sessions = stores.get(ctx) ?? new Map<string, ReturnType<typeof createStore>>()
  stores.set(ctx, sessions)
  const store = sessions.get(sessionId) ?? createStore(sessionId)
  sessions.delete(sessionId)
  sessions.set(sessionId, store)
  if (sessions.size > 6) sessions.delete(sessions.keys().next().value!)
  return store
}

export function Connected({ ctx, sessionId, ...props }: Props) {
  const store = React.useMemo(() => storeFor(ctx, sessionId), [ctx, sessionId])
  const state = React.useSyncExternalStore(store.subscribe, store.snapshot)
  const { root } = state
  return React.createElement(View, {
    key: JSON.stringify([sessionId, root]), ...props, ...state,
    error: state.error && props.t(state.error),
    refresh: () => { void store.request({ action: 'catalog' }) },
    run: ({ id, revision }) => store.request({ action: 'run', root, id, revision }),
    stop: ({ id }) => { void store.request({ action: 'stop', root, id }) },
  })
}
