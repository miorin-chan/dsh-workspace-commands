export interface Command {
  id: string
  revision: string
  dir: string
  name: string
  source: string
  tool: string
  argv: string[]
  detail: string
  internal: boolean
}

export interface Run {
  id: string
  command: Command
  status: 'running' | 'success' | 'failed' | 'stopped'
  started: number
  ended?: number
  code?: number
  output: string
}

export interface Catalog {
  root: string
  commands: Command[]
  truncated: boolean
}

export type Action =
  | { action: 'catalog' }
  | { action: 'status', root: string }
  | { action: 'run', root: string, id: string, revision: string }
  | { action: 'stop', root: string, id: string }

export type Reply =
  | { ok: true, runs: Run[], catalog?: Catalog, started?: string }
  | { ok: false, error: 'unavailable' | 'remote' | 'changed' | 'busy' | 'error' }

export interface ViewProps extends Catalog {
  compact: boolean
  runs: Run[]
  loading: boolean
  error: string
  t(key: string): string
  refresh(): void
  run(command: Command): Promise<Run | undefined>
  stop(run: Run): void
  share(text: string): void
  openPanel(): void
  close(): void
}
