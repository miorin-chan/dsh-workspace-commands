import type { Command, PreferenceEdit, Preferences } from './protocol.ts'

export function approvalKey(command: Command): string {
  return JSON.stringify([command.id, command.revision, command.argv])
}

// This filter only adds prompts. Even a benign-looking name may run arbitrary code.
export function requiresReview(command: Command): boolean {
  return !command.revision || /(?:publish|deploy|release|destroy|drop|reset|delete|purge|migrat|push|upload|clean|remove|truncate|uninstall|rollback|wipe|terraform|\brm\b)/i
    .test([command.name, command.detail, ...command.argv].join(' '))
}

export function approvalEdit(command: Command, remember: boolean): PreferenceEdit {
  return { kind: 'approval', id: command.id, key: remember && !requiresReview(command) ? approvalKey(command) : undefined }
}

export function editPreferences(prefs: Preferences, edit: PreferenceEdit): Preferences {
  switch (edit.kind) {
    case 'import': return { pinned: edit.pinned, recent: edit.recent.slice(0, 10), shortcut: edit.shortcut, approved: [] }
    case 'shortcut': return { ...prefs, shortcut: edit.id }
    case 'pin': {
      const pinned = prefs.pinned.filter(id => id !== edit.id)
      if (edit.active) pinned.unshift(edit.id)
      return { ...prefs, pinned }
    }
    case 'recent': return { ...prefs, recent: [edit.id, ...prefs.recent.filter(id => id !== edit.id)].slice(0, 10) }
    case 'approval': {
      const approved = prefs.approved.filter(item => !item.startsWith(`[${JSON.stringify(edit.id)},`))
      if (edit.key) approved.unshift(edit.key)
      return { ...prefs, approved }
    }
  }
}
