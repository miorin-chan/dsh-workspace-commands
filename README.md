# dsh-workspace-commands

[简体中文](README.zh.md)

Find project commands in the session header or sidebar, pin favorites and run them on your machine.

Discovery works without build tools.
Running commands requires the tool on DSH's `PATH` and a local session.

Run `pnpm install --frozen-lockfile` in the source checkout to build it.
In **Plugins** > **Add plugin**, choose this directory or use `install_bundle` for it.
The bundle appears as **Workspace commands**.
Disable or remove it in **Plugins**.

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
   Click the row to review or copy the command. The pin icon keeps a favorite in the menu.
   Click **Pin to the run button**. Each workspace has one shortcut.
   Click **Replace run button shortcut** on another command or **Unpin from the run button** on the current one.
   Click the left side to run the command or the arrow on the right to open or close the menu.
4. Pinning and confirmation settings save immediately, even if you leave without running the command.
   The shortcut still asks for confirmation unless you select **Skip confirmation for this command in this workspace**.
   Publishing and destructive operations flagged by name or summary always require confirmation.
5. Stop or rerun a command, or click its status icon to see the last result.
   Click a running command to change the shortcut and future confirmation preferences below the output.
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
- Menu pins, the run button shortcut, recent commands and confirmations are local to this browser and workspace.
  Output stays in memory. Up to four different commands can run per session.
  Closing the panel leaves them running.
  A workspace change, session disposal or disabling the plugin stops them.
- For interactive commands, copy the invocation into a terminal in the indicated directory.
  This version does not manage services across sessions.

For development run `npm test` and `npm run check`.

[Project documentation](docs/README.md)
