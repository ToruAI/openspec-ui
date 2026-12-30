# OpenSpec UI: the board for your software factory

[![CI](https://github.com/ToruAI/openspec-ui/actions/workflows/ci.yml/badge.svg)](https://github.com/ToruAI/openspec-ui/actions/workflows/ci.yml)
[![OpenSpec conformance](https://github.com/ToruAI/openspec-ui/actions/workflows/conformance.yml/badge.svg)](https://github.com/ToruAI/openspec-ui/actions/workflows/conformance.yml)
[![Release](https://img.shields.io/github/v/release/ToruAI/openspec-ui?sort=semver)](https://github.com/ToruAI/openspec-ui/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Your agents write the code. This board shows where they need you.** A local board over the `openspec/` folders in your repos and their git worktrees. It only reads your specs and changes, runs no agents, and works next to Claude Code, Codex, Cursor or anything else that writes [OpenSpec](https://github.com/Fission-AI/OpenSpec) files.

```sh
npx openspec-web
```

Run it in a repo, or in a folder that holds several. It finds every `openspec/` directory and the git worktrees of those repos, opens the board in your browser (when started from a terminal), and updates as files change. **[Try the live demo](https://toruai.github.io/openspec-ui/)** with sample data, nothing to install.

<img src="docs/images/film.gif" alt="OpenSpec UI in 20 seconds: cards move between columns as agents check off tasks, an agent's worktree has its own card with the branch name, a finished change lands in the Needs you queue and the browser notifies, its review opens with goal, spec changes and tasks side by side, and the same queue on a phone" width="100%">

## Why a software factory needs a board

In a software factory you define the problem and set up the evaluation, and agents solve it. A few agents in a few worktrees already write more than you can follow in their terminals, and most of it does not need you. What needs you is a short list: a plan that is ready and nobody started, a change whose tasks are all checked and nobody reviewed, a change OpenSpec can no longer read. OpenSpec UI puts that list first and shows everything else behind it.

## What you see

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
  <img src="docs/images/board-light.png" alt="OpenSpec UI: a Needs you queue beside a kanban board with changes from four repos in Planning, Ready to apply, In progress and Complete, two of them in git worktrees">
</picture>

- **Needs you.** A queue beside the board lists every change that waits for a person, across all repos, most urgent first: OpenSpec cannot read it, tasks are checked before a required artifact exists, every task is checked, or it is planned and not started. Each row says where the change lives and when its files last changed. The browser tab title shows the count.
- **Repos and worktrees on one board.** Columns follow OpenSpec's stages: Planning, Ready to apply, In progress, Complete, plus Archived. A change that an agent works on in a linked git worktree gets its own card with the branch name. Repo tiles count each repo's changes per stage, and one click filters the board. Cards move as `tasks.md` changes, without a refresh.
- **Review in one screen.** A finished change opens on its goal, its spec changes and its tasks, side by side, with the command to archive it. It is marked "not verified", because a checkmark is a mark in a file and not a passed test.
- **Notifications.** The bell switches on a browser notification, a short sound, or both, for the moment a change starts to need you while you look at another window. Browsers allow notifications on localhost and https only; the sound works over plain http too.
- **What to write next.** While a change is being planned, its card shows the artifact chain (proposal, specs, design, tasks, or your own schema's), marks the next artifact, and says what the rest wait for.
- **Ideas rail.** Jot down an idea from the board. It is saved as a Markdown note in `openspec/ideas/` for you or your agent to turn into a change later.

<p>
  <img src="docs/images/change-detail.png" alt="Review of a finished change in OpenSpec UI: 11/11 tasks checked, not verified, the archive command, and goal, spec changes and tasks side by side" width="66%">
  <img src="docs/images/phone.png" alt="OpenSpec UI on a phone: the Needs you tab with the changes that wait for a person" width="19%">
</p>

## Works next to any engine, and what it does not do

OpenSpec UI runs no agents. It has no start, stop, approve or retry button, and it does not talk to agents. It reads the files they write: the proposal, the spec deltas, `tasks.md`. So it shows the same board whether the work is done by Claude Code, Codex, Cursor, a script that launches agents in worktrees, or a person, and it keeps working when you change the engine. The work has to be described as OpenSpec changes. That is the only requirement.

- **Checked is not tested.** "9/9 checked" means nine marks in `tasks.md`. Whether the tests passed is for your evaluation to say, which is why a finished change waits in the queue as "not verified" until you archive it.
- **It does not know that an agent is stuck.** It shows when a change's files last changed. A change that has been at 3/12 for two days is visible; the reason is not.
- **It does not change your specs or changes.** No creating, editing, applying or archiving; that stays with OpenSpec and your agent. The only files it writes are idea notes in `openspec/ideas/` and `openspec-ui.json` if you use one.
- **No login.** Anyone who can reach the port can read the board and edit ideas. It listens on localhost by default; use `--host 0.0.0.0` only on networks you trust. Other websites cannot reach it through your browser. Outside the projects it shows, it reads only the small files git keeps to say where a repo's worktrees are. See [SECURITY.md](SECURITY.md).
- **OpenSpec stores are beta.** A store checkout is shown like a repo; a repo that points to a store is reported as such, and its changes are not loaded from the store.

OpenSpec UI is an independent community project. It is not affiliated with or endorsed by Fission-AI or the OpenSpec project.

## Install

`npx openspec-web` needs Node.js 18+ and nothing else: the package is a small launcher that downloads the binary for your platform from the GitHub release, checks its SHA-256, and caches it. Other ways to run it:

| How | Command |
|---|---|
| **npx** (macOS, Linux, Windows) | `npx openspec-web` |
| **Install script** (macOS, Linux) | `curl` one-liner below |
| **Docker** | `docker run -p 127.0.0.1:3000:3000 -v ~/code:/repos ghcr.io/toruai/openspec-ui` |
| **Download** | [Releases](https://github.com/ToruAI/openspec-ui/releases/latest): `.zip` for macOS (Apple Silicon, Intel), Linux (x86_64, arm64, static), Windows (x86_64) |

```sh
curl -fsSL https://github.com/ToruAI/openspec-ui/releases/latest/download/install.sh | sh
```

The install script puts `openspec-ui` in `~/.local/bin` (set `OPENSPEC_UI_INSTALL_DIR` to change that), verifies it against `SHA256SUMS`, and needs no sudo; re-run it to update. The Docker image finds repos mounted under `/repos`; see [Docker notes](docs/reference.md#docker).

### Build from source

Needs Rust (stable) and Node.js 20.19+.

```sh
git clone https://github.com/ToruAI/openspec-ui && cd openspec-ui
(cd frontend && npm ci && npm run build)
(cd backend && cargo build --release)
./backend/target/release/openspec-ui ~/code
```

## Usage

```sh
openspec-ui                  # repos with openspec/ in this folder (3 levels deep)
openspec-ui ~/code           # search another folder
openspec-ui ./api ./web      # exactly these repos
openspec-ui --host 0.0.0.0   # reachable from your phone on the same network
openspec-ui --no-worktrees   # main checkouts only
openspec-ui --json           # one JSON line with the URL, for scripts and agents
```

It takes port 3000, or the next free one. Starting it again for the same folders reuses the running server instead of starting a second one. With `--json` it prints that one line and keeps serving, so scripts should start it in the background; `GET /api/info` returns the same JSON, and `GET /api/changes` the board's data. `openspec-ui --help` lists every option.

**New and removed repos.** The board searches the same folders every 60 seconds and updates open tabs automatically. Use `--rescan-interval 15` to check every 15 seconds or `--rescan-interval 0` to search only at startup. Editing the project list in Settings pauses discovery until you restart.

**On your phone.** The board listens on localhost only. Start it with `--host 0.0.0.0` and press the phone button in the header: it shows the address to open on a phone on the same network. Open it by that IP address; a name such as `my-pc.local` or a reverse proxy's needs `--allowed-host NAME`. Settings are read-only on the phone.

**Worktrees.** For every repo it shows, the board also looks at that repo's linked git worktrees (the ones `git worktree add` creates, wherever they are on disk). A worktree adds a card only for a change that has a newer, different file there than in the main checkout, so ten worktrees do not show every change ten times. File times decide what is newer, so a worktree freshly checked out on an old branch can show a stale card until it is updated. Worktrees made while the board runs appear within a few seconds.

**A fixed list of repos.** Optional: put an `openspec-ui.json` in the folder you start from, or pass `--config`:

```json
{ "sources": [{ "name": "api", "path": "/home/you/code/api/openspec" }] }
```

With a config file, project edits in Settings are saved to it. CLI options, environment variables, the HTTP API and Docker details are in **[docs/reference.md](docs/reference.md)**.

## Use it from your coding agent

The repo ships an agent skill that starts the board (or reuses a running one) and answers status questions from its API: "what needs me right now?", "what's in progress across my repos?", "what's left in add-saved-addresses?". An orchestrating agent can ask the same question: `GET /api/attention` returns the changes that wait for a person, most urgent first.

```sh
npx skills add ToruAI/openspec-ui      # Claude Code, Codex, Cursor, Gemini CLI, opencode, ...
```

In Claude Code you can also install it as a plugin:

```text
/plugin marketplace add ToruAI/openspec-ui
/plugin install openspec-ui@toruai
```

## OpenSpec compatibility

Tested against **OpenSpec 1.17**, and kept that way by machine, not by hand:

- `conformance/` holds ten small OpenSpec projects generated by the real OpenSpec CLI, with its recorded `openspec list --json` and `openspec status --json` answers. `cargo test` checks the board's reading of the same files against them field by field: 1028 checks covering change status, the artifact chain, `ready` / `blocked` / `skipped`, and task counts.
- The [conformance workflow](https://github.com/ToruAI/openspec-ui/actions/workflows/conformance.yml) regenerates those projects with the newest OpenSpec release every Monday and on every pull request. If an OpenSpec release changes how changes are read, the badge above turns red.

Supported: the default `spec-driven` workflow and custom schemas, `skip_specs`, changes that have a `.openspec.yaml` but no proposal yet, the pre-1.0 layout, and store checkouts (beta). The board reads the files itself, so the watched repos do not need the OpenSpec CLI installed.

## Contributing

```sh
npm ci && (cd frontend && npm ci && npm run build)
npm run dev                          # backend on the demo/ workspace + Vite dev server
(cd backend && cargo test)           # includes the OpenSpec conformance check
npm run e2e                          # the board in Chrome, desktop and phone width
```

Every pull request adds a line under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md). Details in [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
