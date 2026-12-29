export const styles = `
.dwc-view {
  --fg:var(--dsw-alias-label-primary); --muted:var(--dsw-alias-label-secondary);
  --line:var(--dsw-alias-border-l1); --accent:var(--dsw-alias-brand-primary);
  --soft:color-mix(in srgb,var(--fg) 5%,transparent);
  display:flex; flex-direction:column; min-height:0; height:100%; min-width:0; overflow:hidden;
  color:var(--fg); font-size:13px; font-weight:400; text-align:start; line-height:1.45;
  white-space:normal; overflow-wrap:anywhere; container-type:inline-size; -webkit-app-region:no-drag;
}
.dwc-view[data-compact=true] { height:auto; max-height:min(520px,68dvh) }
.dwc-view *, .dwc-view { box-sizing:border-box }
.dwc-view .dwc-sr { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%) }
.dwc-view button, .dwc-view input { font:inherit; background:transparent; color:inherit; padding:0; min-width:0; border:0; margin:0 }
.dwc-view button { display:flex; gap:7px; align-items:center; justify-content:center; cursor:pointer; border-radius:7px; min-height:28px; text-align:inherit }
.dwc-view button:disabled { opacity:.5; cursor:default }
.dwc-view button:focus-visible { outline:2px solid var(--accent); outline-offset:-2px }
.dwc-row[data-active=true] { background:var(--soft) }
.dwc-view .dwc-icon { width:28px; flex:none; color:var(--muted) }
.dwc-view svg { flex:none; display:block }
.dwc-view .dwc-short { text-overflow:ellipsis; overflow:hidden; white-space:nowrap; min-width:0 }
.dwc-view .dwc-grow { flex:1; min-width:0; text-align:start }
.dwc-view .dwc-head, .dwc-view .dwc-row, .dwc-view .dwc-actions { display:flex; align-items:center; min-width:0 }
.dwc-head { padding:5px 8px; gap:5px; border-bottom:1px solid var(--line); flex:none }
.dwc-head strong { font-weight:550 }
.dwc-view .dwc-search { display:flex; align-items:center; flex:1; min-width:0; gap:8px; padding:0 7px; color:var(--muted); height:30px; border-radius:7px }
.dwc-view .dwc-search:focus-within { background:var(--soft) }
.dwc-view .dwc-search input { outline:none; box-shadow:none; flex:1; color:var(--fg) }
.dwc-view .dwc-search input::placeholder { color:var(--muted) }
.dwc-scroll { padding:6px; overflow:auto; overscroll-behavior:contain; min-height:0; scrollbar-width:thin }
.dwc-view .dwc-group { justify-content:flex-start; width:100%; font-size:12px; min-height:29px; font-weight:550; color:var(--muted); padding:0 8px }
.dwc-view .dwc-group small { font-size:11px; font-weight:400; font-variant-numeric:tabular-nums }
.dwc-indent { padding-left:14px }
.dwc-row { min-height:32px; border-radius:8px; padding-inline:4px 3px; position:relative }
.dwc-view .dwc-shortcut-row { border-bottom:1px solid var(--line); border-radius:0; margin-bottom:4px; padding-bottom:4px }
.dwc-view .dwc-launch, .dwc-view .dwc-row .dwc-running { flex:none; width:24px; height:24px; min-height:24px; border-radius:6px }
.dwc-view .dwc-launch { color:var(--muted) }
.dwc-launch svg { width:13px; height:13px }
.dwc-view .dwc-detail { justify-content:flex-start; padding:0 5px; flex:1; min-height:32px }
.dwc-detail::after { content:''; position:absolute; inset:0; border-radius:8px }
.dwc-row > .dwc-icon, .dwc-row > .dwc-launch { position:relative; z-index:1 }
.dwc-detail span { font-weight:500 }
.dwc-detail small { flex:0 3 auto; max-width:55%; color:var(--muted); font-size:12px; text-align:right }
.dwc-view .dwc-pinned, .dwc-view .dwc-running { color:var(--accent) }
.dwc-view .dwc-success { color:var(--dsw-alias-state-success-primary) }
.dwc-view .dwc-failed { color:var(--dsw-alias-state-error-primary) }
.dwc-info { padding:10px; font-size:12px; color:var(--muted) }
.dwc-view .dwc-all { margin:0 6px; padding:8px; border-radius:0; border-top:1px solid var(--line); flex:none }
.dwc-view .dwc-card { padding:12px; display:flex; flex-direction:column; gap:10px; overflow:auto; min-height:0; scrollbar-width:thin }
.dwc-view .dwc-card > * { flex-shrink:0 }
.dwc-card .dwc-head { border:0; padding:0 }
.dwc-view pre, .dwc-view code { white-space:pre-wrap; font:12px/1.55 ui-monospace,monospace; margin:0; user-select:text; overflow-wrap:anywhere; tab-size:2 }
.dwc-view .dwc-output { padding:10px; background:var(--soft); border-radius:8px; min-height:86px; flex:1 1 auto; overflow:auto; scrollbar-width:thin }
.dwc-card .dwc-caption { font-size:12px; color:var(--muted); user-select:text }
.dwc-view .dwc-actions { gap:6px; flex-wrap:wrap; justify-content:flex-end }
.dwc-view .dwc-action { padding:4px 10px; border:1px solid var(--line); font-weight:500 }
.dwc-view .dwc-shortcut { align-self:flex-start; max-width:100%; font-size:12px }
.dwc-view .dwc-primary { background:var(--fg); color:var(--dsw-alias-bg-base) }
@media (hover: hover) {
  .dwc-view button:not(:disabled):hover, .dwc-row:hover { background:var(--soft) }
  .dwc-view .dwc-detail:not(:disabled):hover { background:transparent }
  .dwc-view .dwc-launch:not(:disabled):hover { color:var(--accent); background:color-mix(in srgb,var(--accent) 12%,transparent) }
  .dwc-row:not(:hover,:focus-within) .dwc-quiet { opacity:0 }
  .dwc-view .dwc-primary:not(:disabled):hover { background:var(--fg); opacity:.85 }
}
.dwc-view .dwc-check { display:flex; gap:7px; font-size:12px; align-items:center; cursor:pointer }
.dwc-view input[type=checkbox] { accent-color:var(--accent); flex:none; appearance:auto }
.dwc-view progress { width:100%; height:3px; accent-color:var(--accent); flex:none }
@container (width < 300px) { .dwc-view .dwc-icon { width:24px } .dwc-view .dwc-detail { gap:5px } .dwc-indent { padding-left:6px } }
`
