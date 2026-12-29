# dsh-workspace-commands

[简体中文](README.zh.md)

Find project commands in the session header or sidebar, pin favorites and run them on your machine.

Discovery works without build tools.
Running commands requires the tool on DSH's `PATH` and a local session.

Run `pnpm install --frozen-lockfile` in the source checkout to build it.
In **Plugins** > **Add plugin**, choose this directory or use `install_bundle` for it.
The bundle appears as **Workspace commands**.
Disable or remove it in **Plugins**.

Atlas is optional. In Atlas Profile, look under **Read before turning on** for the individual switch.
Atlas Universe lists the plugin under **Workspaces and files** and shows the notice before installation.

## Find and run a command

1. Click the play icon in the session header or, before the first message, in the composer toolbar.
   Click again to close the menu.
   It shows commands from the workspace root, pins and recent commands.
2. Choose **All commands** to browse the right sidebar.
   Each folder loads when you expand it. Search by project, tool or command, such as `web build`.
   Matches appear as the search reaches more folders.
   Use the arrow keys to select a command and Enter to view its details.
   Escape goes back. Refresh after edits.
3. Click the small play button at the start of a row to run the command.
   Click the row to review or copy the command.
   The pin icon keeps a favorite in the menu.
4. Review the directory and source, then use the icons on the right of the title bar.
   Changes save immediately.
   - The **bell** controls confirmation.
     A slashed bell means this command skips confirmation in this workspace.
     Click again to restore it. Commands flagged as sensitive always require confirmation and have no bell.
   - The **bookmark** sets the workspace’s single run button shortcut.
     Click another command’s bookmark to replace it, or click the filled bookmark to remove it.
     The left side of the run button runs the command.
     The arrow on the right opens or closes the menu.
5. Stop or rerun a command, or click its status icon to see the last result.
   Click a running command to adjust both settings in the title bar above the output.
   The current process keeps running.
   **Add output to draft** appends the invocation, path, status and up to the last 8,000 characters.
   Review sensitive information before sending.

Run only trusted projects. Scripts run with your local permissions **outside the agent sandbox**.
Changing a definition or invocation invalidates its saved confirmation.
Referenced code, configuration and dependencies can change independently.
The plugin cannot detect every side effect.

## Scope

- Discovers npm, pnpm, Yarn and Bun scripts, Deno tasks, common Cargo operations,
  literal Make targets, parameterless Just recipes and top-level Taskfile tasks.
  Discovery has no fixed limit on folder depth or the number of folders and commands.
  It skips definition files over 256 KiB, symlinks, hidden folders, archives and common dependency and build folders.
  Includes and dynamic definitions are not evaluated.
- Each workspace saves menu pins, the run button shortcut, recent commands
  and confirmation preferences in `.dsh/workspace-commands.json`.
  Keep this file out of version control if you want these choices to stay private.
  On first use, existing pins, shortcuts and recent commands migrate from this browser if the file is absent.
  Use the bell again to skip confirmation.
  This requires local approval in the current DSH profile and workspace.
  Copying the file alone cannot grant approval.
  Refresh the menu to reload changes from another window.
  Output stays in memory. Up to four different commands can run per session.
  Closing the panel leaves them running.
  A workspace change, session disposal or disabling the plugin stops them.
- For interactive commands, copy the invocation into a terminal in the indicated directory.
  This version does not manage services across sessions.

For development run `npm test` and `npm run check`.

[Project documentation](docs/README.md)
