import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-working-directory'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import { registerFetchRoute, jsonResponse, readJsonObjectBody } from '@miorin/dsh-http-bridge/host'
import type { Command, Reply } from '../lib/protocol.ts'
import { discover, revalidate, search } from './discovery.ts'
import { Runner } from './runner.ts'
import { workspacePreferences } from './preferences.ts'
import { approvalKey, requiresReview } from '../lib/preferences.ts'

export const inject = [
  'connection', 'sessions', 'workingDirectory', 'subprocess', 'storageDomain',
] satisfies (keyof Context)[]

type PluginContext = Pick<Context, (typeof inject)[number] | 'effect' | 'on'>

interface State {
  root: string
  runner: Runner
  commands: Map<string, Command>
  search?: { batches: ReturnType<typeof search>; cursor?: string }
}

export function apply(ctx: PluginContext) {
  const preferences = workspacePreferences(ctx)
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
    if (action === 'workspace') return { ok: true, root, runs: states.get(session)?.runner.list() ?? [] }
    const changed = { ok: false, error: 'changed' } as const
    if (root !== input.root) return changed
    const sameWorkspace = () => !ctx.workingDirectory.host(session) && ctx.workingDirectory.get(session) === root
      && ctx.sessions.get(session.id) === session
    if (action === 'preferences') {
      const prefs = await preferences(root, sameWorkspace, input.edit, states.get(session)?.commands)
      return sameWorkspace() ? { ok: true, preferences: prefs, runs: [] } : changed
    }
    if (action === 'catalog' || action === 'search') {
      if (!states.has(session)) states.set(session, { root, runner: new Runner(), commands: new Map() })
    }
    const state = states.get(session)
    if (!state) return changed
    const current = () => states.get(session) === state && sameWorkspace()
    if (action === 'catalog' && typeof input.dir === 'string') {
      const catalog = await discover(root, input.dir).catch(() => undefined)
      if (!current()) return changed
      if (!catalog) return { ok: false, error: 'missing' }
      for (const cmd of catalog.commands) state.commands.set(cmd.id, cmd)
      return { ok: true, catalog, runs: state.runner.list() }
    }
    if (action === 'search') {
      const batches = input.cursor === undefined ? search(root)
        : typeof input.cursor === 'string' && input.cursor === state.search?.cursor ? state.search.batches : undefined
      if (!batches) return changed
      // Consume the token before awaiting I/O. A second search supersedes any pending response.
      state.search = { batches }
      const result = await batches.next().catch(() => undefined)
      if (!current() || state.search?.batches !== batches) return changed
      state.search = undefined
      if (!result || result.done) return { ok: false, error: 'missing' }
      const { commands, oversized, more } = result.value
      for (const cmd of commands) state.commands.set(cmd.id, cmd)
      const batch = { commands, oversized, ...(more ? { cursor: randomUUID() } : {}) }
      if (batch.cursor) state.search = { batches, cursor: batch.cursor }
      return { ok: true, batch, runs: state.runner.list() }
    }
    if (action === 'run' && typeof id === 'string' && typeof revision === 'string') {
      // Never accept a command line or a directory from the browser. Re-read the selected definition.
      const command = state.commands.get(id)
      if (input.skipConfirmation === true) {
        const prefs = await preferences(root, current)
        if (!command || requiresReview(command) || !prefs.approved.includes(approvalKey(command))
          || input.shortcut === true && prefs.shortcut !== id) return changed
      }
      const checked = command?.revision === revision && await revalidate(root, command)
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
      const body = await readJsonObjectBody(request, { maxBytes: 256 * 1024, allowMissingContentType: false })
      if (!body.ok) return body.response
      try { return jsonResponse(await dispatch(body.value)) }
      catch { return jsonResponse({ ok: false, error: 'error' }) }
    },
  })
}
