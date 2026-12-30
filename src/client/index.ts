/** Session utilities and a native, single-instance-per-pane right sidebar tab. */
import * as React from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { PropsRuntime, Translate } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import en from '../../locale/en.json' with { type: 'json' }
import zh from '../../locale/zh.json' with { type: 'json' }
import ja from '../../locale/ja.json' with { type: 'json' }
import de from '../../locale/de.json' with { type: 'json' }
import es from '../../locale/es.json' with { type: 'json' }
import fr from '../../locale/fr.json' with { type: 'json' }
import pt from '../../locale/pt.json' with { type: 'json' }
import ru from '../../locale/ru.json' with { type: 'json' }
import { Connected, runShortcut, type ShortcutResult } from './connected.ts'
import { commandRef } from './catalog.ts'
import { usePreferences } from './preferences.ts'
import { CommandIcon, QuickMenu } from './entry-menu.ts'

const NS = 'dsh-workspace-commands'
const HEADER = 'conversation.session.header.utilities'
const FRAME = 'conversation.hero.frame'
const HOME = 'dsh-workspace-commands.home'
const TAB = 'sidebar.right.pane.tab'
const TITLE = 'sidebar.right.pane.tab.title'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'dsh-workspace-commands': string
  }
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface SlotMap {
    [HOME]: { kind: 'single'; scope: 'session-maybe' }
  }
}

export const inject = [
  'locale', 'slots', 'sidebarRight', 'sidebarRightTabs', 'sessions', 'conversation',
] satisfies (keyof Context)[]

export type PluginContext = Pick<Context, (typeof inject)[number] | 'effect'>

interface CommandsProps {
  ctx: PluginContext
  sessionId: SessionId
  t: Translate
  compact: boolean
  initial?: ShortcutResult
  close: () => void
}

/** Borrow the live binding only for this gesture. The editor owns text, chips, attachments and submission locks. */
function Commands({ ctx, sessionId, t, compact, close, initial }: CommandsProps) {
  const [blocked, setBlocked] = React.useState(false)
  function openPanel() {
    if (ctx.sidebarRight.mounted.getSnapshot() !== sessionId) return
    if (compact) close()
    ctx.sidebarRight.openTab(NS)
  }
  function share(text: string) {
    const binding = ctx.sessions.binding(sessionId)
    if (!binding || ctx.sidebarRight.mounted.getSnapshot() !== sessionId) return setBlocked(true)
    const input = ctx.conversation.input.for(binding.ctx)
    if (!input.canInsertReferences() || ctx.conversation.input.requestDraftInitialization(binding, {
      prompt: text, whenDraftExists: 'append',
    }) !== 'applied') return setBlocked(true)
    setBlocked(false)
    if (compact) close()
    if (ctx.sidebarRight.isFullscreen()) ctx.sidebarRight.toggleExpanded()
    input.focus()
  }
  return React.createElement(React.Fragment, null,
    blocked && React.createElement('div', {
      role: 'alert', style: { padding: '8px 12px', fontSize: 13, color: 'var(--dsw-alias-label-primary)' },
    }, t('draftBlocked')),
    React.createElement(Connected, { ctx, sessionId, compact, openPanel, initial, share, t }))
}

export function apply(ctx: PluginContext) {
  ctx.effect(() => ctx.locale.register(NS, {
    en: en.ui, zh: zh.ui, ja: ja.ui, de: de.ui, es: es.ui, fr: fr.ui, pt: pt.ui, ru: ru.ui,
  }))
  const t = ctx.locale.bind(NS)
  const title = () => t('title')
  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: NS, kind: NS, title,
    guide: [{ id: NS, title, description: () => t('guide'), order: 18, icon: CommandIcon }],
  }))
  ctx.effect(() => ctx.slots.inject(TAB, () => ctx.slots.register({ name: TAB, key: NS, locale: NS },
    function Sidebar({ sessionId, useTabInfo, useSession, t }) {
      const { tab } = useTabInfo()
      const cwd = useSession((session: SessionSnapshot) => session.cwd)
      return tab.visible ? React.createElement(Commands, {
        key: JSON.stringify([sessionId, cwd]), ctx, sessionId, compact: false, t, close: () => tab.actions.close(),
      }) : null
    })))
  ctx.effect(() => ctx.slots.inject(TITLE, () => ctx.slots.register({ name: TITLE, key: NS, locale: NS },
    function Title({ t }) {
      return React.createElement('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 } },
        React.createElement(CommandIcon), React.createElement('span', {
          style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        }, t('title')))
    })))
  function Trigger({ sessionId, t, useDocumentPortal, root }:
    Pick<PropsRuntime<typeof HEADER>, 'sessionId' | 'useDocumentPortal'> & { t: Translate; root: string }) {
    const { prefs: { shortcut } } = usePreferences(root, sessionId)
    const ref = shortcut && commandRef(shortcut)
    return React.createElement(QuickMenu, {
      key: JSON.stringify([sessionId, root]), label: t('title'), Portal: useDocumentPortal(),
      shortcut: shortcut && ref ? {
        name: ref.name, label: `${t('run')} ${ref.name} · ${ref.dir} · ${ref.source}`,
        launch: () => runShortcut(sessionId, root, shortcut),
      } : undefined,
      render: (close, initial) => React.createElement(Commands, { ctx, sessionId, compact: true, close, initial, t }),
    })
  }
  ctx.effect(() => ctx.slots.inject(HEADER, () => ctx.slots.register({
    name: HEADER, id: NS, order: -20, locale: NS, label: title,
  }, function Header({ useSession, sessionId, t, useDocumentPortal }) {
    const root = useSession((s: SessionSnapshot) => s.cwd) ?? ''
    return React.createElement(Trigger, { sessionId, t, useDocumentPortal, root })
  })))
  // The home hides header utilities. Keep its scroll body mounted and leave the corner slot to the sidebar.
  ctx.effect(() => ctx.slots.inject(FRAME, () => ctx.slots.register({
    name: FRAME, id: NS, order: -20, children: { [HOME]: { kind: 'single', scope: 'session-maybe' } },
  }, function HomeFrame({ hero, children, renderSlot }) {
    return React.createElement(React.Fragment, null, hero && renderSlot(HOME, {}), children)
  })))
  ctx.effect(() => ctx.slots.inject(HOME, () => ctx.slots.register({
    name: HOME, locale: NS,
  }, function Home({ useSession, sessionId, t, useDocumentPortal }) {
    const root = useSession((s: SessionSnapshot | undefined) => s?.blank ? s.cwd : undefined)
    return sessionId && root ? React.createElement('div', { className: 'dsh-wc-home' },
      React.createElement(Trigger, { sessionId, t, useDocumentPortal, root })) : null
  })))
}
