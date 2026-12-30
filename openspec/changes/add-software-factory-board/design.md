# Design

## Attention is derived, never stored
`attention` is computed on every scan from what is already on disk, with a fixed order of kinds:

1. `unreadable`: OpenSpec cannot read the change (`error` is set).
2. `missing_artifacts`: tasks are being checked or all checked while an artifact in `applyRequires` is neither done nor skipped.
3. `review`: every task is checked and the change is not archived.
4. `ready`: tasks exist, none is checked, nothing required is missing.

Archived changes and changes still being planned never need attention. The board has no way to know whether a person or an agent is expected to act; it names the state and lets the reader decide.

## Worktrees
- Found from the main checkout: for each source whose repo folder has a `.git` directory, read `.git/worktrees/*/gitdir` (path of the worktree's `.git` file) and `.git/worktrees/*/HEAD` (`ref: refs/heads/<branch>` or a commit id). The worktree's `openspec/` folder becomes a source with `worktree: { of, branch }`. This reaches worktrees anywhere on disk, including hidden folders such as `.claude/worktrees/`, which folder scanning never reaches.
- A worktree is a full copy of the repo, so every change would appear once per worktree. A worktree source therefore lists only active changes whose files differ from the same change in the main checkout, or that do not exist there. Archived changes of a worktree are not listed.
- Specs and ideas are listed for main checkouts only.
- The list is rebuilt every few seconds; when it changes, the file watcher restarts and clients get an update event.
- Source ids of worktrees are `<repo>@<branch>` with `/` replaced by `-`, made unique like other names.

## Notifications
Browser notifications need a secure context, so they work on localhost and not on a phone that opens the board over plain http. The button is hidden where the API is unavailable. The first load is the baseline; only later transitions notify.
