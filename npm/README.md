# OpenSpec UI: the board for your software factory

**Your agents write the code. This board shows where they need you.**

    npx openspec-web

In a software factory you define the problem and set up the evaluation, and coding agents solve it. OpenSpec UI is the board for that: a live, read-only board over the [OpenSpec](https://github.com/Fission-AI/OpenSpec) changes in every repo and git worktree your agents work in, with a queue of what needs you first. It runs no agents and works next to Claude Code, Codex, Cursor or anything else that writes OpenSpec files.

![OpenSpec UI: cards move as agents check off tasks, an agent's worktree has its own card, a finished change lands in the Needs you queue and opens in a one-screen review](https://raw.githubusercontent.com/ToruAI/openspec-ui/main/docs/images/film.gif)

- **Needs you:** one queue across all repos of changes to review, to start, or to repair.
- **One card per agent worktree,** with its branch name; cards move as agents check off tasks.
- **Review in one screen:** the goal, what changes in the specs, and the tasks side by side.
- **Notifications** when a change starts to need you; works on a phone.

[Live demo](https://toruai.github.io/openspec-ui/) with sample data. [Source and docs](https://github.com/ToruAI/openspec-ui).

## About this package

`openspec-web` is the npm launcher for OpenSpec UI; the installed command is `openspec-ui`.

This package is a small launcher. On first run it downloads the matching binary
from the GitHub Release for this exact version, verifies its SHA-256 against
checksums bundled in this package, caches it, and runs it. All arguments are
passed through.

Environment variables:

- `OPENSPEC_UI_BIN` - run this local binary instead of downloading.
- `OPENSPEC_UI_DOWNLOAD_BASE` - mirror of `https://github.com/ToruAI/openspec-ui/releases/download` (layout `<base>/v<version>/openspec-ui-<platform>.gz`). A base ending in `/releases` works too, so the same value serves `install.sh`.
- `OPENSPEC_UI_CACHE_DIR` - where binaries are cached.
- `HTTPS_PROXY` / `NO_PROXY` - respected for downloads.

Source and docs: https://github.com/ToruAI/openspec-ui
