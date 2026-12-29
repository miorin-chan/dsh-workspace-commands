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
  dir: string
  children: string[]
  commands: Command[]
  oversized: boolean
}

export interface SearchBatch {
  commands: Command[]
  cursor?: string
  oversized: boolean
}

export type Action =
  | { action: 'workspace' }
  | { action: 'catalog', root: string, dir: string }
  | { action: 'search', root: string, cursor?: string }
  | { action: 'status', root: string }
  | { action: 'run', root: string, id: string, revision: string }
  | { action: 'stop', root: string, id: string }

export type Reply =
  | { ok: true, runs: Run[], root?: string, catalog?: Catalog, batch?: SearchBatch, started?: string }
  | { ok: false, error: 'unavailable' | 'remote' | 'changed' | 'busy' | 'error' | 'missing' }

export type Page = { kind: 'review'; command: Command } | { kind: 'output'; run: Run }
export type Folder = Catalog | 'loading' | 'missing' | 'error'

export interface ViewProps {
  root: string
  commands: Command[]
  folders: ReadonlyMap<string, Folder>
  loadFolder(dir: string): void
  searchWorkspace(): () => void
  searching: boolean
  oversized: boolean
  initialPage?: Page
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
}
