import * as React from 'react'
import type { Command, Page, Preferences, Run, ViewProps } from '../lib/protocol.ts'
import { approvalEdit, requiresReview } from '../lib/preferences.ts'
import { commandRef, groups, invocation, isApproved, search, toggle } from './catalog.ts'
import { updatePreferences, usePreferences } from './preferences.ts'
import { styles } from './view-style.ts'

const h = React.createElement
const paths = {
  search: 'M14 8a6 6 0 1 1-12 0 6 6 0 1 1 12 0 M12.5 12.5 18 18',
  refresh: 'M17 8a7 7 0 1 0 0 4 M17 3v5h-5',
  pin: 'm6 3 8 0-1 6 3 3v1H4v-1l3-3Z M10 13v5',
  bookmark: 'M5 4a1.5 1.5 0 0 1 1.5-1.5h7A1.5 1.5 0 0 1 15 4v13.5L10 14l-5 3.5Z',
  bell: 'M5 8a5 5 0 0 1 10 0c0 3 1 4.5 2 6H3c1-1.5 2-3 2-6Z M8 17q2 2 4 0',
  muted: 'M2.5 2.5l15 15 M8 3.4A5 5 0 0 1 15 8q0 1.8.6 3 M5 6.5Q5 11 3 14h11 M8 17q2 2 4 0',
  run: 'M5 3 16 10 5 17Z', stop: 'M4 4h12v12H4z',
  running: 'M17 10a7 7 0 1 1-7-7 M10 6v4l3 2', success: 'm3 10 5 5 9-10',
  failed: 'm5 5 10 10m0-10L5 15', stopped: 'M5 5h10v10H5z',
  right: 'm8 5 5 5-5 5', down: 'm5 8 5 5 5-5', back: 'm12 4-6 6 6 6',
  copy: 'M7 7h10v10H7zM3 13V3h10', panel: 'M2 3h16v14H2ZM12 3v14',
}
type Glyph = keyof typeof paths
function glyph(name: Glyph, filled = false) {
  return h('svg', { viewBox: '0 0 20 20', width: 15, height: 15, fill: filled ? 'currentColor' : 'none',
    stroke: 'currentColor', strokeWidth: 1.65, strokeLinecap: 'round',
    strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: paths[name] }))
}
function icon(name: Glyph, label: string, onClick: () => void, style = '') {
  return h('button', { type: 'button', className: `dwc-icon ${style}`, title: label, 'aria-label': label, onClick }, glyph(name, style === 'dwc-pinned'))
}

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

function Detail({ page, props, prefs, pending, launch, back }: {
  page: Page; props: ViewProps; prefs: Preferences; pending: boolean
  launch(command: Command): void; back(): void
}) {
  const { t, runs, stop, share, root } = props
  const run = page.kind === 'output' ? runs.find(item => item.id === page.run.id) ?? page.run : undefined
  const cmd = page.kind === 'review' ? page.command : page.run.command
  const directory = cmd.dir === '.' ? root : `${root.replace(/\/$/, '')}/${cmd.dir}`
  const approved = isApproved(prefs, cmd)
  const shortcut = prefs.shortcut === cmd.id
  const shortcutTitle = t(shortcut ? 'removeShortcut' : prefs.shortcut ? 'replaceShortcut' : 'shortcut')
  const [copyState, setCopyState] = React.useState('')
  const line = invocation(cmd)
  const copy = async () => {
    try { await navigator.clipboard.writeText(line); setCopyState('copied') } catch { setCopyState('error') }
  }
  return h(React.Fragment, null,
    h('div', { className: 'dwc-head dwc-title' }, icon('back', t('back'), back),
      h('div', { className: 'dwc-name dwc-grow' },
        h('strong', { className: 'dwc-short', title: cmd.name }, cmd.name),
        h('small', null, cmd.tool)),
      !requiresReview(cmd) && h('button', { type: 'button', className: 'dwc-icon dwc-remember',
        title: t(approved ? 'restoreConfirmation' : 'remember'), 'aria-label': t('remember'), 'aria-pressed': approved,
        onClick: () => updatePreferences(root, props.sessionId, approvalEdit(cmd, !approved)) }, glyph(approved ? 'muted' : 'bell')),
      h('button', { type: 'button', className: 'dwc-icon dwc-shortcut', title: shortcutTitle,
        'aria-label': t('shortcut'), 'aria-pressed': shortcut,
        onClick: () => updatePreferences(root, props.sessionId, { kind: 'shortcut', id: shortcut ? undefined : cmd.id }) },
        glyph('bookmark', shortcut))),
    h('div', { className: 'dwc-card' },
      h('div', { className: 'dwc-head' }, h('code', { className: 'dwc-grow' }, line),
        copyState && h('small', { role: 'status' }, t(copyState)), icon('copy', t('copy'), copy)),
      h('div', { className: 'dwc-caption' }, `${t('directory')} · ${directory}`, h('br'), `${t('source')} · ${cmd.source}`),
      run ? h(Output, { run, t }) : h(React.Fragment, null,
        cmd.detail && h('code', null, cmd.detail),
        h('div', null, t('warning'))),
      h('div', { className: 'dwc-actions' },
        run && h('button', { className: 'dwc-action dwc-share', onClick: () => share(outputText(run, directory, t)) }, t('share')),
        run?.status === 'running'
          ? h('button', { className: 'dwc-action dwc-failed', onClick: () => stop(run) }, glyph('stop'), t('stop'))
          : h('button', { className: 'dwc-action dwc-primary', disabled: pending,
              onClick: () => launch(cmd) }, glyph('run'), t(run ? 'rerun' : 'run')))))
}

function Workspace(props: ViewProps) {
  const { root, commands, runs, compact, t, loading, error } = props
  const { prefs, failed } = usePreferences(root, props.sessionId)
  const [query, setQuery] = React.useState('')
  const [limit, setLimit] = React.useState(80)
  const [expanded, setExpanded] = React.useState<string[]>([])
  const [pending, setPending] = React.useState(false)
  const [page, setPage] = React.useState<Page | undefined>(props.initialPage)
  const [active, setActive] = React.useState<string>()
  const node = React.useRef<HTMLDivElement>(null)
  const input = React.useRef<HTMLInputElement>(null)
  const list = React.useRef<HTMLDivElement>(null)
  const focusOnReturn = React.useRef(compact)
  const catalog = React.useMemo(() => groups(commands, runs, prefs, compact, query), [commands, runs, prefs, compact, query])
  const { folders, loadFolder, searchWorkspace, searching } = props
  const searchingFor = !!query.trim() && !page
  React.useEffect(() => {
    if (!root || page || loading) return
    loadFolder('.')
    for (const id of [prefs.shortcut, ...prefs.pinned, ...prefs.recent.slice(0, compact ? 3 : 5)]) {
      if (!id) continue
      const ref = commandRef(id)
      if (ref) loadFolder(ref.dir)
    }
    if (!compact) for (const key of expanded) if (key.startsWith('dir:') && key !== 'dir:.') loadFolder(key.slice(4))
  }, [root, prefs, compact, expanded, page, loading, loadFolder])
  React.useEffect(() => {
    if (root && searchingFor && !loading) return searchWorkspace()
  }, [root, searchingFor, loading, searchWorkspace])
  const visible: { key: string, command: Command }[] = []
  function back() { focusOnReturn.current = true; setPage(undefined) }
  React.useLayoutEffect(() => {
    if (page) node.current?.querySelector<HTMLButtonElement>('.dwc-head button')?.focus()
    else if (focusOnReturn.current) input.current?.focus()
  }, [page])
  React.useLayoutEffect(() => {
    list.current?.querySelector('[data-active=true]')?.scrollIntoView?.({ block: 'nearest' })
  }, [active, page])
  async function launch(cmd: Command) {
    if (pending) return
    const current = runs.find(run => run.command.id === cmd.id && run.status === 'running')
    if (current) { setPage({ kind: 'output', run: current }); return }
    if (page?.kind !== 'review' && !isApproved(prefs, cmd)) { setPage({ kind: 'review', command: cmd }); return }
    setPending(true)
    try {
      const run = await props.run(cmd, page?.kind !== 'review')
      if (run) {
        void updatePreferences(root, props.sessionId, { kind: 'recent', id: cmd.id })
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
        if (cmd) review(cmd)
      } else return
    } else return
    e.preventDefault(); e.stopPropagation()
  }
  function review(cmd: Command) {
    const run = runs.find(item => item.status === 'running' && item.command.id === cmd.id)
    setPage(run ? { kind: 'output', run } : { kind: 'review', command: cmd })
  }
  function row(cmd: Command, section: string) {
    const key = JSON.stringify([section, cmd.id, cmd.revision])
    visible.push({ key, command: cmd })
    const shortcut = section === 'shortcut'
    const pinned = prefs.pinned.includes(cmd.id)
    const latest = runs.find(run => run.command.id === cmd.id)
    const running = latest?.status === 'running'
    const label = `${cmd.dir} · ${invocation(cmd)}`
    const action = `${t(running ? 'output' : 'run')} · ${label}`
    return h('div', { key: cmd.id, className: shortcut ? 'dwc-row dwc-shortcut-row' : 'dwc-row', 'data-active': key === active,
      onContextMenu: (event: React.MouseEvent) => { event.preventDefault(); review(cmd) } },
      running ? icon('running', action, () => review(cmd), 'dwc-running')
        : h('button', { type: 'button', className: 'dwc-launch', title: action, disabled: pending || loading,
            'aria-label': action, onClick: () => launch(cmd) }, glyph('run')),
      h('button', { type: 'button', className: 'dwc-detail', title: label,
        'aria-label': `${t('review')} · ${label}`, onClick: () => review(cmd) },
        h('span', { className: 'dwc-short dwc-grow' }, cmd.name),
        h('small', { className: 'dwc-short', dir: 'rtl' }, h('bdi', { dir: 'ltr' },
          section.startsWith('dir:') || cmd.dir === '.' ? cmd.tool : `${cmd.dir} · ${cmd.tool}`))),
      latest && !running && icon(latest.status, `${t('output')} · ${t(latest.status)}`, () => setPage({ kind: 'output', run: latest }), `dwc-${latest.status}`),
      running && icon('stop', t('stop'), () => props.stop(latest), 'dwc-failed'),
      shortcut ? removeShortcut()
        : icon('pin', t(pinned ? 'unpin' : 'pin'), () => updatePreferences(root, props.sessionId,
          { kind: 'pin', id: cmd.id, active: !pinned }), pinned ? 'dwc-pinned' : 'dwc-quiet'))
  }
  function removeShortcut() {
    return icon('bookmark', t('removeShortcut'), () => updatePreferences(root, props.sessionId, { kind: 'shortcut' }), 'dwc-pinned')
  }
  function header(label: string, count: number | undefined, key: string, open: boolean) {
    return h('button', { className: 'dwc-group', 'aria-expanded': open, onClick: () => {
      setExpanded(ids => toggle(ids, key)); setActive(undefined)
    } }, glyph(open ? 'down' : 'right'), h('span', { className: 'dwc-short dwc-grow', title: label }, label),
    count !== undefined && h('small', null, count))
  }
  function section(group: typeof catalog[number]) {
    const open = !expanded.includes(group.key)
    const result = group.label === 'results'
    return h('section', { key: group.key }, header(t(group.label), group.items.length, group.key, open),
      open && h('div', null,
        group.items.slice(0, result ? limit : undefined).map(cmd => row(cmd, group.key)),
        result && group.items.length > limit && h('button', { className: 'dwc-group', onClick: () => setLimit(limit + 80) }, t('more'))))
  }
  function info(key: string) { return h('div', { className: 'dwc-info' }, t(key)) }
  function folder(dir: string, depth: number): React.ReactNode {
    const key = `dir:${dir}`
    const label = dir === '.' ? root.split(/[\\/]/).at(-1) || root : dir.split('/').at(-1)!
    const open = expanded.includes(key) !== (dir === '.')
    const data = folders.get(dir)
    const internalKey = `internal:${dir}`
    const showInternal = expanded.includes(internalKey)
    function content() {
      if (typeof data !== 'object') return info(data ?? 'loading')
      if (!data.commands.length && !data.children.length) return info('emptyFolder')
      const internal = data.commands.filter(cmd => cmd.internal)
      return h(React.Fragment, null,
        data.commands.filter(cmd => !cmd.internal).map(cmd => row(cmd, key)),
        internal.length > 0 && header(t('internal'), internal.length, internalKey, showInternal),
        showInternal && internal.map(cmd => row(cmd, key)),
        data.children.map(child => folder(child, depth + 1)))
    }
    return h('section', { key, 'data-folder': dir }, header(label, undefined, key, open),
      open && h('div', { className: depth < 5 ? 'dwc-indent' : undefined }, content()))
  }
  const shortcut = compact && !page && !query.trim() && prefs.shortcut && commandRef(prefs.shortcut)
  const shortcutCommand = shortcut && (commands.find(cmd => cmd.id === prefs.shortcut)
    ?? runs.find(run => run.status === 'running' && run.command.id === prefs.shortcut)?.command)
  const shortcutRow = shortcut && (shortcutCommand ? row(shortcutCommand, 'shortcut')
    : h('div', { className: 'dwc-row dwc-shortcut-row' },
        h('span', { className: 'dwc-short dwc-grow', title: shortcut.dir }, shortcut.name), removeShortcut()))
  const sections = !page && catalog.map(section)
  const tree = !page && !compact && !query.trim() && !!root && folder('.', 0)
  const rootFolder = folders.get('.')
  const fetching = loading || [...folders.values()].includes('loading')
  const selected = visible.find(row => row.key === active)?.command
  return h('div', { ref: node, className: 'dwc-view', 'data-compact': compact, onKeyDown: keyDown },
    h('style', null, styles),
    error && h('div', { role: 'alert', className: 'dwc-info dwc-failed' }, error),
    failed && h('div', { role: 'alert', className: 'dwc-info dwc-failed' }, t('settingsError')),
    page ? h(Detail, { key: page.kind === 'review' ? page.kind : page.run.id, page, props, prefs, pending, launch, back }) : h(React.Fragment, null,
      h('div', { className: 'dwc-head' },
        h('label', { className: 'dwc-search' }, glyph('search'),
          h('input', { ref: input, type: 'search', value: query, placeholder: t('search'), 'aria-label': t('search'),
            onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
              const value = e.target.value
              const first = value.trim() ? search(commands, value)[0] : undefined
              setQuery(value); setLimit(80)
              setActive(first && JSON.stringify(['results', first.id, first.revision]))
              if (list.current) list.current.scrollTop = 0
            } })), icon('refresh', t('refresh'), props.refresh)),
      (fetching || searching) && h('progress', { 'aria-label': t(searching ? 'searchAll' : 'loading') }),
      h('div', { ref: list, className: 'dwc-scroll' },
        shortcutRow,
        compact && !shortcut && !fetching && !error && !query.trim() && !catalog.length && info(typeof rootFolder === 'string' ? rootFolder : 'quickEmpty'),
        query.trim() && !catalog[0]?.items.length ? info(searching || fetching ? 'searchAll' : 'noMatch') : sections,
        tree,
        h('span', { className: 'dwc-sr', role: 'status' }, selected && `${selected.dir} · ${invocation(selected)}`),
        props.oversized && info('oversized')),
      compact && h('button', { className: 'dwc-all', onClick: props.openPanel }, glyph('panel'),
        h('span', { className: 'dwc-grow' }, t('openPanel')), glyph('right'))))
}

export function View(props: ViewProps) {
  return h(Workspace, { ...props, key: props.root })
}
