/** The header and composer keep only the trigger. DSH's portal supplies the mount document and keyboard routing. */
import * as React from 'react'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots'

const style = `
.dsh-wc-trigger {
  display:inline-flex; align-items:center; justify-content:center; flex:none; width:28px; height:28px;
  padding:0; border:0; border-radius:var(--dsw-radius-sm); cursor:pointer; color:var(--dsw-alias-label-secondary);
  background:transparent; -webkit-app-region:no-drag;
}
@media (hover: hover) {
  .dsh-wc-trigger:hover { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary); }
}
.dsh-wc-trigger[aria-expanded=true] {
  background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary);
}
.dsh-wc-trigger:active { background:var(--dsw-alias-interactive-bg-active); }
.dsh-wc-trigger:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:-2px; }
.dsh-wc-menu {
  position:fixed; z-index:1000; width:min(396px, calc(100vw - 16px)); box-sizing:border-box;
  display:flex; flex-direction:column; min-height:0; overflow:auto; overscroll-behavior:contain;
  background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); border-radius:var(--dsw-radius-panel);
  --dsw-elevation-stroke-color:var(--dsw-alias-border-l2); box-shadow:var(--dsw-elevation-panel);
  -webkit-app-region:no-drag;
}`

export function CommandIcon({ size = 16, className }: { size?: number; className?: string }) {
  return React.createElement('svg', {
    width: size, height: size, viewBox: '0 0 20 20', fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.6, strokeLinejoin: 'round', strokeLinecap: 'round', 'aria-hidden': true,
    className, style: { flexShrink: 0 },
  }, React.createElement('path', { d: 'M4.5 3.8a.8.8 0 0 1 1.2-.69l10.6 6.2a.8.8 0 0 1 0 1.38l-10.6 6.2a.8.8 0 0 1-1.2-.69z' }))
}

interface MenuProps {
  label: string
  Portal: ReturnType<GlobalStandardProps['useDocumentPortal']>
  render: (close: () => void) => React.ReactNode
}

export function QuickMenu({ label, Portal, render }: MenuProps) {
  const [open, setOpen] = React.useState(false)
  const id = React.useId()
  const button = React.useRef<HTMLButtonElement>(null)
  const menu = React.useRef<HTMLDivElement>(null)
  function close() {
    setOpen(false)
    button.current?.focus({ preventScroll: true })
  }
  React.useLayoutEffect(() => {
    const anchor = button.current
    const layer = menu.current
    if (!open || !anchor || !layer) return
    const doc = anchor.ownerDocument
    const page = doc.defaultView
    const align = () => {
      const rect = anchor.getBoundingClientRect()
      const { clientWidth, clientHeight } = doc.documentElement
      const above = rect.top - 14
      const below = clientHeight - rect.bottom - 14
      // Reserve room for the whole list even while the catalog is still loading.
      const upward = below < Math.min(520, clientHeight * 0.68) && above > below
      const origin = rect.left < clientWidth / 2 ? rect.left : rect.right - layer.offsetWidth
      const left = Math.min(origin, clientWidth - layer.offsetWidth - 8)
      Object.assign(layer.style, {
        top: upward ? 'auto' : `${rect.bottom + 6}px`,
        bottom: upward ? `${clientHeight - rect.top + 6}px` : 'auto',
        left: `${Math.max(8, left)}px`, maxHeight: `${Math.max(0, upward ? above : below)}px`,
      })
    }
    const outside = (event: Event) => {
      const path = event.composedPath()
      if (!path.includes(anchor) && !path.includes(layer)) setOpen(false)
    }
    align()
    if (!layer.contains(doc.activeElement)) (layer.querySelector('input') ?? layer).focus({ preventScroll: true })
    doc.addEventListener('pointerdown', outside, true)
    doc.addEventListener('focusin', outside, true)
    page?.addEventListener('resize', align)
    return () => {
      doc.removeEventListener('pointerdown', outside, true)
      doc.removeEventListener('focusin', outside, true)
      page?.removeEventListener('resize', align)
    }
  }, [open])
  return React.createElement(React.Fragment, null,
    React.createElement('style', null, style),
    React.createElement('button', {
      ref: button, type: 'button', className: 'dsh-wc-trigger', title: label,
      'aria-label': label, 'aria-expanded': open, 'aria-haspopup': 'dialog', 'aria-controls': open ? id : undefined,
      onClick: () => setOpen(value => !value),
    }, React.createElement(CommandIcon)),
    open && React.createElement(Portal, {
      onKeyDown(event: KeyboardEvent) {
        if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
        event.preventDefault()
        close()
      },
    }, React.createElement('div', {
      ref: menu, id, className: 'dsh-wc-menu', role: 'dialog', 'aria-label': label, tabIndex: -1,
    }, render(close))))
}
