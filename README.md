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
   Choose **All commands** to browse by directory in the right sidebar.
2. Search by project, tool or command, for example `web build`.
   Use arrows and Enter to choose a highlighted item.
   Escape goes back. Pin favorites and right-click or choose the ellipsis to review or copy a command.
   Refresh after edits.
3. Run only trusted projects. Scripts run with your local permissions **outside the agent sandbox**.
   You can remember a confirmation for a particular definition and invocation.
   Names and summaries suggesting publishing or destructive operations require confirmation each time.
   These checks cannot detect every side effect.
   Referenced code, configuration and dependencies can change independently.
4. Stop or rerun a command, or click its status icon to see the last result.
   **Add output to draft** appends the invocation, path, status and up to the last 8,000 characters.
   Review sensitive information before sending.

## Scope

- Discovers npm, pnpm, Yarn and Bun scripts, Deno tasks, common Cargo operations,
  literal Make targets, parameterless Just recipes and top-level Taskfile tasks.
  Large scans are capped. Includes and dynamic definitions are not evaluated.
- Pins, recent commands and confirmations are local to this browser and workspace.
  Output stays in memory. Up to four different commands can run per session.
  Closing the panel leaves them running.
  A workspace change, session disposal or disabling the plugin stops them.
- For interactive commands, copy the invocation into a terminal in the indicated directory.
  This version does not manage services across sessions.

For development run `npm test` and `npm run check`.

[Project documentation](docs/README.md)
