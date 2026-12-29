import * as React from 'react'
import type { Command, Run, ViewProps } from '../lib/protocol.ts'
import { afterLaunch, approvalKey, groups, invocation, readPreferences, requiresReview, search, toggle, type Preferences } from './catalog.ts'
import { styles } from './view-style.ts'

const h = React.createElement
const paths = {
  search: 'M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0 M12.5 12.5 18 18',
  refresh: 'M17 8a7 7 0 1 0 0 4 M17 3v5h-5',
  pin: 'm6 3 8 0-1 6 3 3v1H4v-1l3-3Z M10 13v5',
  run: 'M5 3 16 10 5 17Z', stop: 'M4 4h12v12H4z', review: 'M4 10h.3M10 10h.3M16 10h.3',
  running: 'M17 10a7 7 0 1 1-7-7 M10 6v4l3 2', success: 'm3 10 5 5 9-10',
  failed: 'm5 5 10 10m0-10L5 15', stopped: 'M5 5h10v10H5z',
  right: 'm8 5 5 5-5 5', down: 'm5 8 5 5 5-5', back: 'm12 4-6 6 6 6',
  copy: 'M7 7h10v10H7zM3 13V3h10', panel: 'M2 3h16v14H2ZM12 3v14',
}
type Glyph = keyof typeof paths
function glyph(name: Glyph, filled = false) {
  return h('svg', { viewBox: '0 0 20 20', width: 15, height: 15, fill: filled ? 'currentColor' : 'none',
    stroke: 'currentColor', strokeWidth: name === 'review' ? 3 : 1.65, strokeLinecap: 'round',
    strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: paths[name] }))
}
function icon(name: Glyph, label: string, onClick: () => void, style = '') {
  return h('button', { type: 'button', className: `dwc-icon ${style}`, title: label, 'aria-label': label, onClick }, glyph(name, style === 'dwc-pinned'))
}

const preferenceUpdates = new EventTarget()

function usePreferences(root: string) {
  const key = `dsh-workspace-commands:v1:${root}`
  const load = () => {
    try { return readPreferences(localStorage.getItem(key)) } catch { return readPreferences(null) }
  }
  const [prefs, setPrefs] = React.useState(load)
  React.useEffect(() => {
    const sync = (event: StorageEvent) => { if (event.key === key) setPrefs(readPreferences(event.newValue)) }
    const syncHere = () => setPrefs(load())
    window.addEventListener('storage', sync)
    preferenceUpdates.addEventListener(key, syncHere)
    return () => {
      window.removeEventListener('storage', sync)
      preferenceUpdates.removeEventListener(key, syncHere)
    }
  }, [key])
  const update = (change: (previous: Preferences) => Preferences) => {
    let value: Preferences
    try { value = change(readPreferences(localStorage.getItem(key))) } catch { value = change(prefs) }
    setPrefs(value)
    try {
      const newValue = JSON.stringify(value)
      localStorage.setItem(key, newValue)
      // Native storage events only reach other windows, not the other view in this one.
      preferenceUpdates.dispatchEvent(new Event(key))
    } catch { /* Private browsing may disable storage. */ }
  }
  return { prefs, update }
}

type Page = { kind: 'review'; command: Command } | { kind: 'output'; run: Run }
type T = ViewProps['t']

function outputText(run: Run, directory: string, t: T) {
  return [invocation(run.command), `${t('directory')}: ${directory}`, `${t('source')}: ${run.command.source}`,
    [t(run.status), run.code == null ? '' : `${t('exit')} ${run.code}`].filter(Boolean).join(' · '),
    '', run.output.slice(-8000)].join('\n')
}

function Output({ run, t }: { run: Run; t: T }) {
  const node = React.useRef<HTMLPreElement>(null)
  const follow = React.useRef(true)
  React.useLayoutEffect(() => {
    if (node.current && follow.current) node.current.scrollTop = node.current.scrollHeight
  }, [run.output])
  const elapsed = Math.max(0, (run.ended ?? Date.now()) - run.started)
  return h(React.Fragment, null,
    h('div', { className: `dwc-head dwc-${run.status}`, role: 'status' }, glyph(run.status),
      h('span', { className: 'dwc-grow' }, [t(run.status), run.code == null ? '' : `${t('exit')} ${run.code}`].filter(Boolean).join(' · ')),
      h('small', null, `${(elapsed / 1000).toFixed(1)} s`)),
    run.status === 'running' && h('progress', { 'aria-label': t('running') }),
    h('pre', { className: 'dwc-output', ref: node, tabIndex: 0, 'aria-label': t('output'),
      onScroll: (event: React.UIEvent<HTMLPreElement>) => {
        const el = event.currentTarget
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 20
      } }, run.output || t('noOutput')))
}

function Detail({ page, props, approved, pending, launch, back }: {
  page: Page; props: ViewProps; approved: boolean; pending: boolean
  launch(command: Command, remember: boolean): void; back(): void
}) {
  const { t, runs, stop, share, root } = props
  const run = page.kind === 'output' ? runs.find(item => item.id === page.run.id) ?? page.run : undefined
  const cmd = page.kind === 'review' ? page.command : page.run.command
  const directory = cmd.dir === '.' ? root : `${root.replace(/\/$/, '')}/${cmd.dir}`
  const [remember, setRemember] = React.useState(approved)
  const [copyState, setCopyState] = React.useState('')
  const line = invocation(cmd)
  const copy = async () => {
    try { await navigator.clipboard.writeText(line); setCopyState('copied') } catch { setCopyState('error') }
  }
  return h(React.Fragment, null,
    h('div', { className: 'dwc-head' }, icon('back', t('back'), back),
      h('strong', { className: 'dwc-short dwc-grow', title: cmd.name }, cmd.name),
      h('span', { className: 'dwc-caption' }, cmd.tool)),
    h('div', { className: 'dwc-card' },
      h('div', { className: 'dwc-head' }, h('code', { className: 'dwc-grow' }, line),
        copyState && h('small', { role: 'status' }, t(copyState)), icon('copy', t('copy'), copy)),
      h('div', { className: 'dwc-caption' }, `${t('directory')} · ${directory}`, h('br'), `${t('source')} · ${cmd.source}`),
      run ? h(Output, { run, t }) : h(React.Fragment, null,
        cmd.detail && h('code', null, cmd.detail),
        h('div', null, t('warning')),
        !requiresReview(cmd) && h('label', { className: 'dwc-check' },
          h('input', { type: 'checkbox', checked: remember, onChange: () => setRemember(!remember) }), t('remember'))),
      h('div', { className: 'dwc-actions' },
        run && h('button', { className: 'dwc-action', onClick: () => share(outputText(run, directory, t)) }, t('share')),
        run?.status === 'running'
          ? h('button', { className: 'dwc-action dwc-failed', onClick: () => stop(run) }, glyph('stop'), t('stop'))
          : h('button', { className: 'dwc-action dwc-primary', disabled: pending,
              onClick: () => launch(cmd, remember) }, glyph('run'), t(run ? 'rerun' : 'run')))))
}

function Workspace(props: ViewProps) {
  const { root, commands, runs, compact, t, loading, error } = props
  const { prefs, update } = usePreferences(root)
  const [query, setQuery] = React.useState('')
  const [limit, setLimit] = React.useState(80)
  const [expanded, setExpanded] = React.useState<string[]>([])
  const [pending, setPending] = React.useState(false)
  const [page, setPage] = React.useState<Page>()
  const [active, setActive] = React.useState<string>()
  const node = React.useRef<HTMLDivElement>(null)
  const input = React.useRef<HTMLInputElement>(null)
  const list = React.useRef<HTMLDivElement>(null)
  const focusOnReturn = React.useRef(compact)
  const catalog = React.useMemo(() => groups(commands, runs, prefs, compact, query), [commands, runs, prefs, compact, query])
  const visible: { key: string, command: Command }[] = []
  function back() { focusOnReturn.current = true; setPage(undefined) }
  React.useLayoutEffect(() => {
    if (page) node.current?.querySelector<HTMLButtonElement>('.dwc-head button')?.focus()
    else if (focusOnReturn.current) input.current?.focus()
  }, [page])
  React.useLayoutEffect(() => {
    list.current?.querySelector('[data-active=true]')?.scrollIntoView?.({ block: 'nearest' })
  }, [active, page])
  function approved(cmd: Command) { return !requiresReview(cmd) && prefs.approved.includes(approvalKey(cmd)) }
  async function launch(cmd: Command, remember: boolean) {
    if (pending) return
    const current = runs.find(run => run.command.id === cmd.id && run.status === 'running')
    if (current) { setPage({ kind: 'output', run: current }); return }
    if (page?.kind !== 'review' && !approved(cmd)) { setPage({ kind: 'review', command: cmd }); return }
    setPending(true)
    try {
      const run = await props.run(cmd)
      if (run) {
        update(old => afterLaunch(old, cmd, remember))
        setPage({ kind: 'output', run })
      }
    } finally { setPending(false) }
  }
  function keyDown(e: React.KeyboardEvent) {
    if (e.nativeEvent.isComposing || e.metaKey || e.altKey || e.ctrlKey) return
    if (e.key === 'Escape' && page) back()
    else if (e.key === 'Escape' && query) { setQuery(''); setActive(undefined) }
    else if (e.target === input.current && visible.length && !loading) {
      const index = visible.findIndex(row => row.key === active)
      if (e.key === 'ArrowDown') setActive(visible[(index + 1) % visible.length].key)
      else if (e.key === 'ArrowUp') setActive(visible[index <= 0 ? visible.length - 1 : index - 1].key)
      else if (e.key === 'Enter' && !e.repeat) {
        const cmd = visible[index]?.command
        if (cmd) void launch(cmd, approved(cmd))
      } else return
    } else return
    e.preventDefault(); e.stopPropagation()
  }
  function row(cmd: Command, group: typeof catalog[number]) {
    const key = JSON.stringify([group.key, cmd.id, cmd.revision])
    visible.push({ key, command: cmd })
    const pinned = prefs.pinned.includes(cmd.id)
    const latest = runs.find(run => run.command.id === cmd.id)
    const running = latest?.status === 'running'
    const review = () => setPage({ kind: 'review', command: cmd })
    const label = `${cmd.dir} · ${invocation(cmd)}`
    return h('div', { key: cmd.id, className: 'dwc-row', 'data-active': key === active,
      onContextMenu: (event: React.MouseEvent) => { event.preventDefault(); review() } },
      h('button', { className: 'dwc-launch', title: label, disabled: pending || loading,
        'aria-label': `${t(running ? 'output' : 'run')} ${label}`, onClick: () => launch(cmd, approved(cmd)) },
        glyph(running ? 'running' : 'run'), h('span', { className: 'dwc-short dwc-grow' }, cmd.name),
        h('small', { className: 'dwc-short', dir: 'rtl' }, h('bdi', { dir: 'ltr' },
          group.label === 'project' || cmd.dir === '.' ? cmd.tool : `${cmd.dir} · ${cmd.tool}`))),
      latest && icon(latest.status, `${t('output')} · ${t(latest.status)}`, () => setPage({ kind: 'output', run: latest }), `dwc-${latest.status}`),
      running ? icon('stop', t('stop'), () => props.stop(latest), 'dwc-failed') : icon('review', t('review'), review, 'dwc-quiet'),
      icon('pin', t(pinned ? 'unpin' : 'pin'), () => update(old => ({ ...old, pinned: toggle(old.pinned, cmd.id) })), pinned ? 'dwc-pinned' : 'dwc-quiet'))
  }
  function header(label: string, count: number, key: string, open: boolean) {
    return h('button', { className: 'dwc-group', 'aria-expanded': open, onClick: () => {
      setExpanded(ids => toggle(ids, key)); setActive(undefined)
    } }, glyph(open ? 'down' : 'right'), h('span', { className: 'dwc-short dwc-grow', title: label }, label), h('small', null, count))
  }
  const firstProject = catalog.find(item => item.label === 'project')
  function section(group: typeof catalog[number]) {
    const project = group.label === 'project'
    const label = project ? group.dir === '.' ? root.split(/[\\/]/).at(-1) || root : group.dir : t(group.label)
    const open = expanded.includes(group.key) !== (!project || firstProject === group)
    const internal = project ? group.internal : []
    const internalKey = `internal:${group.key}`
    const showInternal = expanded.includes(internalKey)
    const result = group.label === 'results'
    return h('section', { key: group.key }, header(label, group.items.length + internal.length, group.key, open),
      open && h('div', { className: project ? 'dwc-indent' : '' },
        group.items.slice(0, result ? limit : undefined).map(cmd => row(cmd, group)),
        result && group.items.length > limit && h('button', { className: 'dwc-group', onClick: () => setLimit(limit + 80) }, t('more')),
        internal.length > 0 && header(t('internal'), internal.length, internalKey, showInternal),
        showInternal && internal.map(cmd => row(cmd, group))))
  }
  const sections = !page && catalog.map(section)
  const selected = visible.find(row => row.key === active)?.command
  return h('div', { ref: node, className: 'dwc-view', 'data-compact': compact, onKeyDown: keyDown },
    h('style', null, styles),
    error && h('div', { role: 'alert', className: 'dwc-info dwc-failed' }, error),
    page ? h(Detail, { key: page.kind === 'review' ? page.kind : page.run.id, page, props, pending, launch, back,
      approved: approved(page.kind === 'review' ? page.command : page.run.command) }) : h(React.Fragment, null,
      h('div', { className: 'dwc-head' },
        h('label', { className: 'dwc-search' }, glyph('search'),
          h('input', { ref: input, type: 'search', value: query, placeholder: t('search'), 'aria-label': t('search'),
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
              const value = e.target.value
              const first = value.trim() ? search(commands, value)[0] : undefined
              setQuery(value); setLimit(80)
              setActive(first && JSON.stringify(['results', first.id, first.revision]))
              if (list.current) list.current.scrollTop = 0
            } })), icon('refresh', t('refresh'), props.refresh), compact && icon('failed', t('close'), props.close)),
      loading && h('progress', { 'aria-label': t('loading') }),
      h('div', { ref: list, className: 'dwc-scroll' },
        !loading && !error && !commands.length && h('div', { className: 'dwc-info' }, t('empty')),
        query.trim() && !catalog[0]?.items.length ? h('div', { className: 'dwc-info' }, t('noMatch')) : sections,
        h('span', { className: 'dwc-sr', role: 'status' }, selected && `${selected.dir} · ${invocation(selected)}`),
        props.truncated && h('div', { className: 'dwc-info' }, t('limited'))),
      compact && h('button', { className: 'dwc-all', onClick: props.openPanel }, glyph('panel'),
        h('span', { className: 'dwc-grow' }, t('openPanel')), commands.length, glyph('right'))))
}

export function View(props: ViewProps) {
  return h(Workspace, { ...props, key: props.root })
}
