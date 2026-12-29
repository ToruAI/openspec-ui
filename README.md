# OpenSpec UI: the board for your software factory

[![CI](https://github.com/ToruAI/openspec-ui/actions/workflows/ci.yml/badge.svg)](https://github.com/ToruAI/openspec-ui/actions/workflows/ci.yml)
[![OpenSpec conformance](https://github.com/ToruAI/openspec-ui/actions/workflows/conformance.yml/badge.svg)](https://github.com/ToruAI/openspec-ui/actions/workflows/conformance.yml)
[![Release](https://img.shields.io/github/v/release/ToruAI/openspec-ui?sort=semver)](https://github.com/ToruAI/openspec-ui/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Your agents write the code. This board shows where they need you.** One live board over the [OpenSpec](https://github.com/Fission-AI/OpenSpec) changes in every repo and git worktree your agents work in: what is being planned, what is under way, and what is finished and waits for you. Local and read-only, in your browser and on your phone.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
  <img src="docs/images/board-light.png" alt="OpenSpec UI: a Needs you queue beside a kanban board with changes from four repos in Planning, Ready to apply, In progress and Complete, two of them in git worktrees">
</picture>

```sh
npx openspec-web
```

Run it in a repo, or in a folder that holds several. It finds every `openspec/` directory and the git worktrees of those repos, opens the board in your browser (when started from a terminal), and updates as files change. **[Try the live demo](https://toruai.github.io/openspec-ui/)** with sample data, nothing to install.

## Why a factory needs a board

In a software factory you define the problem and set up the evaluation, and agents solve it. Ten agents in ten worktrees produce more than anyone can follow in ten terminals, and most of it does not need you. What needs you is a short list: a plan that is ready and nobody started, a change whose tasks are all checked and nobody reviewed, a change that went off the rails. OpenSpec UI puts that list first and keeps the rest of the factory floor in view behind it.

## What you see

<img src="docs/images/live-update.gif" alt="An agent checks off tasks: one card moves from Ready to apply to In progress, another reaches 9/9 and moves to Complete" width="100%">

- **Needs you.** A queue beside the board lists every change that waits for a person, in every repo, most urgent first: OpenSpec cannot read it, tasks are being checked before a required artifact exists, every task is checked, or it is planned and not started. Each row says where it is and how long ago its files changed. The browser tab title counts them.
- **Every repo and every worktree on one board.** Changes sit in OpenSpec's stages: Planning, Ready to apply, In progress, Complete, plus Archived. A change that an agent works on in a git worktree gets its own card with the branch name. Repo tiles count each repo's changes per stage, and one click filters the board.
- **Live.** When an agent checks a task in `tasks.md`, the card travels to its new column within a second. No refresh, no polling.
- **Review in one screen.** A finished change opens on its goal, what it does to the specs and its tasks, next to each other, with the command to archive it. The board says plainly that a checkmark is a mark in a file and not a passed test.
- **Notifications.** Turn on the bell and the browser tells you when a change starts to need you while you look elsewhere. Browsers allow this on localhost and https only, so not on a phone that opens the board over plain http.
- **What to write next.** While a change is still being planned, its card shows the artifact chain (proposal, specs, design, tasks, or your own schema's), marks the next one, and says what the rest wait for.
- **Ideas rail.** Jot down an idea from the board; it is saved as a Markdown note in `openspec/ideas/` for you or your agent to turn into a change later.

<p>
  <img src="docs/images/change-detail.png" alt="Review of a finished change in OpenSpec UI: 11/11 tasks checked, not verified, the archive command, and goal, spec changes and tasks side by side" width="66%">
  <img src="docs/images/phone.png" alt="OpenSpec UI on a phone: the Needs you tab with the changes that wait for a person" width="19%">
</p>

## Works next to any engine

OpenSpec UI runs no agents. It does not start them, stop them or talk to them. It reads the files they write: the proposal, the spec deltas, `tasks.md`. So it shows the same board whether the work is done by Claude Code, Codex, Cursor, a script that launches twenty agents in worktrees, or a person, and it keeps working when you change the engine.

Two things follow from reading only files, and the board is honest about both:

- **It knows what was checked, not what was tested.** "9/9 checked" means nine marks in `tasks.md`. Whether the tests passed is for your evaluation to say, which is why a finished change waits in the queue as "not verified" until you archive it.
- **It does not know that an agent is stuck.** It shows when a change's files last changed. A change that has been at 3/12 for two days is visible; the reason is not.

The work has to be described as OpenSpec changes. That is the only requirement, and the watched repos do not need the OpenSpec CLI installed.

## Install

`npx openspec-web` needs Node.js 18+ and nothing else: the package is a small launcher that downloads the binary for your platform from the GitHub release, checks its SHA-256, and caches it. Other ways to run it:

| How | Command |
|---|---|
| **npx** (macOS, Linux, Windows) | `npx openspec-web` |
| **Install script** (macOS, Linux) | see below |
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

**On your phone.** The board listens on localhost only. Start it with `--host 0.0.0.0` and press the phone button in the header: it shows the address to open on a phone on the same network. Open it by that IP address; a name such as `my-pc.local` or a reverse proxy's needs `--allowed-host NAME`. Settings are read-only on the phone.

**Worktrees.** For every repo it shows, the board also looks at that repo's linked git worktrees (the ones `git worktree add` creates, wherever they are on disk). A worktree adds a card only for a change that has a newer, different file there than in the main checkout, so twenty worktrees do not show every change twenty times. File times decide what is newer, so a worktree freshly checked out on an old branch can show a stale card until it is updated. Worktrees made while the board runs appear within a few seconds.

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

Supported: the default `spec-driven` workflow and custom schemas, `skip_specs`, changes that have a `.openspec.yaml` but no proposal yet, the pre-1.0 layout, and store checkouts (beta). The board reads files directly, so the watched repos do not need OpenSpec installed.

## What it does not do

- **It does not run or steer agents.** No start, stop, approve or retry: there is nothing on the board to press that changes what an agent does.
- **It does not change your specs or changes.** No creating, editing, applying or archiving; that stays with OpenSpec and your agent. The only files it writes are idea notes in `openspec/ideas/` and `openspec-ui.json` if you use one.
- **No login.** Anyone who can reach the port can read the board and edit ideas. It listens on localhost by default; use `--host 0.0.0.0` only on networks you trust. Other websites cannot reach it through your browser, and it never reads outside the projects it shows, apart from two small files in a repo's `.git` folder that say where its worktrees are. See [SECURITY.md](SECURITY.md).
- **OpenSpec stores are beta.** A store checkout is shown like a repo; a repo that points to a store is reported as such, and its changes are not loaded from the store.

OpenSpec UI is an independent community project. It is not affiliated with or endorsed by Fission-AI or the OpenSpec project.

## Contributing

```sh
npm ci && (cd frontend && npm ci && npm run build)
npm run dev                          # backend on the demo/ workspace + Vite dev server
cd backend && cargo test             # includes the OpenSpec conformance check
npm run e2e                          # the board in Chrome, desktop and phone width
```

Every pull request adds a line under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md). Details in [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
