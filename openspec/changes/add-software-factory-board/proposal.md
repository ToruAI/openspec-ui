# Change: Show where a software factory needs its human

## Why
People now run many coding agents across several repos and git worktrees. The board shows stages, but it does not say which changes are waiting for a person, it cannot see work that happens in a linked git worktree, and nothing calls the operator back when a change finishes or breaks.

## What Changes
- Each change carries `attention`: why it waits for a person (cannot be read, started without a required artifact, all tasks checked and waiting for review, ready to start), and `lastActivityAt` (newest file change in the change folder). `GET /api/attention` lists those changes in order.
- The board shows a "Needs you" queue across all repos, counts it in the page title, and can send a browser notification when a change starts to need attention.
- Linked git worktrees of every shown repo are found through the repo's `.git/worktrees/` entries and shown as checkouts of that repo, with the branch on the card. A worktree shows only the changes whose files differ from the main checkout. `--no-worktrees` turns this off.
- The change detail opens on a Review tab for changes waiting for a person: goal, spec deltas and tasks side by side, with the note that checked tasks are the agent's own marks and the board does not know test results.
- Cards that change column move there instead of jumping.

## Impact
- Affected specs: api, ui
- Affected code: `backend/src/{parser,discovery,main,config,cli}.rs`, `frontend/src/{lib,components,hooks}`, `skills/openspec-ui/SKILL.md`, docs
- The server now reads two files outside `openspec/`: `.git/worktrees/<name>/gitdir` and `.git/worktrees/<name>/HEAD` of each shown repo. It runs no git command and still writes nothing there.
- Not in scope: approving, holding or starting work from the board; "agent is stuck" alarms; other spec formats.
