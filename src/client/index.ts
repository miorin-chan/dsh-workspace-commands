/** Session utilities and a native, single-instance-per-pane right sidebar tab. */
import * as React from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { ConversationSnapshot } from '@deepseek-ai/dsh-client-ui-conversation/client'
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
const COMPOSER = 'conversation.input.left'
const TAB = 'sidebar.right.pane.tab'
const TITLE = 'sidebar.right.pane.tab.title'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'dsh-workspace-commands': string
  }
}

export const inject = ['locale', 'slots', 'sidebarRight', 'sidebarRightTabs', 'sessions', 'conversation']

interface CommandsProps {
  ctx: Context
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

export function apply(ctx: Context) {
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
  function Trigger({ sessionId, t, useDocumentPortal, useSession }: Pick<PropsRuntime<typeof HEADER>, 'sessionId' | 'useDocumentPortal' | 'useSession'> & { t: Translate }) {
    const root = useSession((session: SessionSnapshot) => session.cwd) ?? ''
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
  }, Trigger)))
  // The native ConversationHeader omits its utilities until a first prompt or active view.
  ctx.effect(() => ctx.slots.inject(COMPOSER, () => ctx.slots.register({
    name: COMPOSER, id: NS, order: 20, locale: NS, label: title,
  }, function BlankSession({ useSession, useConversation, sessionId, t, useDocumentPortal }) {
    const blank = useSession((s: SessionSnapshot) => s.blank && !s.running && !s.promptAttempted)
    const idle = useConversation((c: ConversationSnapshot) => c.activeTargets.size === 0)
    return blank && idle ? React.createElement(Trigger, { sessionId, t, useDocumentPortal, useSession }) : null
  })))
}
