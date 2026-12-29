import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import type { Context } from '@deepseek-ai/cordis'
import type { SubprocessHandle } from '@deepseek-ai/dsh-subprocess'
import type { Command, Run } from '../lib/protocol.ts'

interface Task {
  run: Run
  abort: AbortController
  handle?: SubprocessHandle
  settled?: Promise<void>
}

function output(handle?: SubprocessHandle): string {
  if (!handle) return ''
  const { stdout, stderr } = handle.collected
  return [stdout, stderr].map(reader => {
    const part = reader?.readFrom(0)
    return part ? (part.lossy ? '…\n' : '') + stripVTControlCharacters(part.text) : ''
  }).filter(Boolean).join('\n')
}

/** Own only the executions initiated by this user interface in one session directory. */
export class Runner {
  private tasks: Task[] = []
  private closed = false

  list(): Run[] {
    return this.tasks.map(({ run, handle }) => handle ? { ...run, output: output(handle) } : run)
  }

  start(runtime: Context['subprocess'], root: string, command: Command, current: () => boolean): string | undefined {
    const live = this.tasks.filter(t => t.run.status === 'running')
    if (this.closed || live.length >= 4 || live.some(t => t.run.command.id === command.id)) return
    const run: Run = { id: randomUUID(), command, started: Date.now(), status: 'running', output: '' }
    const task: Task = { run, abort: new AbortController() }
    this.tasks = [task, ...this.tasks.filter((t, i) => i < 7 || t.run.status === 'running')]
    task.settled = this.execute(task, runtime, root, current)
    return run.id
  }

  private async execute(task: Task, runtime: Context['subprocess'], root: string, current: () => boolean) {
    const { run, abort: { signal } } = task
    const { argv, dir } = run.command
    try {
      const executable = await runtime.resolveExecutable(argv[0], undefined, signal)
      if (signal.aborted || !current()) { run.status = 'stopped'; return }
      const handle = task.handle = runtime.spawn({
        argv: [executable, ...argv.slice(1)], cwd: resolve(root, dir), signal, graceMs: 1500,
        stdio: { stdin: 'ignore', stdout: { maxBytes: 32768 }, stderr: { maxBytes: 32768 } },
      })
      const outcome = await handle.done
      // A launcher may exit before its children. Keep the stop control until they finish.
      await handle.waitForExit()
      run.code = outcome.exitCode ?? undefined
      run.status = signal.aborted ? 'stopped' : run.code === 0 ? 'success' : 'failed'
      run.output = [output(handle), outcome.signal].filter(Boolean).join('\n')
    } catch (error) {
      task.handle?.terminate()
      run.status = signal.aborted ? 'stopped' : 'failed'
      run.output = [output(task.handle), String(error)].filter(Boolean).join('\n')
    } finally {
      run.ended = Date.now()
      task.handle = undefined
    }
  }

  stop(id: string) {
    const task = this.tasks.find(t => t.run.id === id)
    if (task?.run.status === 'running') task.abort.abort()
  }

  async dispose() {
    this.closed = true
    for (const task of this.tasks) this.stop(task.run.id)
    await Promise.allSettled(this.tasks.map(t => t.settled))
  }
}
