import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-working-directory'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import { registerFetchRoute, jsonResponse, readJsonObjectBody } from '@miorin/dsh-http-bridge/host'
import type { Catalog, Reply } from '../lib/protocol.ts'
import { discover, revalidate } from './discovery.ts'
import { Runner } from './runner.ts'

export const inject = ['connection', 'sessions', 'workingDirectory', 'subprocess']

interface State {
  root: string
  runner: Runner
  catalog?: Catalog
  scanning?: Promise<Catalog>
}

export function apply(ctx: Context) {
  const states = new Map<Session, State>()
  function release(session: Session) {
    const state = states.get(session)
    states.delete(session)
    return state?.runner.dispose()
  }
  ctx.on('session/disposed', session => { void release(session) })
  ctx.on('session/event', (session, event) => {
    if (event.type === 'workspace-root/change') void release(session)
  })
  ctx.effect(() => async () => { await Promise.all([...states.keys()].map(release)) })

  async function dispatch(input: Record<string, unknown>): Promise<Reply> {
    const { sessionId, action, id, revision } = input
    const session = typeof sessionId === 'string' && ctx.sessions.get(sessionId as SessionId)
    if (!session) return { ok: false, error: 'unavailable' }
    if (ctx.workingDirectory.host(session)) return { ok: false, error: 'remote' }
    const root = ctx.workingDirectory.get(session)
    if (states.get(session)?.root !== root) void release(session)
    const state: State = states.get(session) ?? { root, runner: new Runner() }
    const current = () => states.get(session) === state && !ctx.workingDirectory.host(session)
      && ctx.workingDirectory.get(session) === root && ctx.sessions.get(session.id) === session
    const changed = { ok: false, error: 'changed' } as const
    if (action === 'catalog') {
      states.set(session, state)
      state.scanning ??= discover(root).then(data => ({ root, ...data })).finally(() => { state.scanning = undefined })
      const catalog = await state.scanning
      if (!current()) return changed
      state.catalog = catalog
      return { ok: true, catalog, runs: state.runner.list() }
    }
    if (!state.catalog || root !== input.root || !current()) return changed
    if (action === 'run' && typeof id === 'string' && typeof revision === 'string') {
      // Never accept a command line or a directory from the browser. Re-read the selected definition.
      const command = state.catalog.commands.find(c => c.id === id && c.revision === revision)
      const checked = command && await revalidate(root, command)
      if (!checked || !current()) return changed
      const started = state.runner.start(ctx.subprocess, root, checked, current)
      return started ? { ok: true, started, runs: state.runner.list() } : { ok: false, error: 'busy' }
    }
    if (action === 'stop' && typeof id === 'string') state.runner.stop(id)
    else if (action !== 'status') return { ok: false, error: 'error' }
    return { ok: true, runs: state.runner.list() }
  }

  registerFetchRoute(ctx, {
    path: '/api/workspace-commands', methods: ['POST'],
    async handle(request) {
      const body = await readJsonObjectBody(request, { maxBytes: 16384, allowMissingContentType: false })
      if (!body.ok) return body.response
      try { return jsonResponse(await dispatch(body.value)) }
      catch { return jsonResponse({ ok: false, error: 'error' }) }
    },
  })
}
