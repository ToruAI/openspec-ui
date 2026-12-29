## ADDED Requirements

### Requirement: Attention on changes
Every change returned by the API SHALL carry `attention`, which is `null` or an object with `kind` (`unreadable`, `missing_artifacts`, `review` or `ready`) and a one-line `reason`, and `lastActivityAt`, the newest modification time of a file in the change folder as an RFC 3339 timestamp or `null`.

#### Scenario: All tasks checked
- **WHEN** every task of an active change is checked and nothing required is missing
- **THEN** its `attention.kind` is `review`

#### Scenario: Started without a required artifact
- **WHEN** a change has checked tasks and an artifact listed in `applyRequires` is neither done nor skipped
- **THEN** its `attention.kind` is `missing_artifacts` and the reason names the artifact

#### Scenario: Still being planned
- **WHEN** a change has no tasks yet and OpenSpec can read it
- **THEN** its `attention` is `null`

### Requirement: Attention queue endpoint
`GET /api/attention` SHALL return `{"items": [...]}` with every change whose `attention` is not `null`, ordered by kind (`unreadable`, `missing_artifacts`, `review`, `ready`) and then by oldest activity first.

#### Scenario: Nothing waits
- **WHEN** no change needs attention
- **THEN** the endpoint returns an empty `items` list

### Requirement: Linked git worktrees
The server SHALL show linked git worktrees of each source repo as sources with `worktree: {of, branch}`, found from the repo's `.git/worktrees/` entries without running git. A folder SHALL count as a worktree only when its own `.git` file points back at that entry. `--no-worktrees` SHALL turn worktree sources off.

#### Scenario: An entry names a folder that is not a checkout of the repo
- **WHEN** an entry under `.git/worktrees/` names a folder whose `.git` file does not point back at it
- **THEN** the folder is not shown

#### Scenario: A worktree created while the server runs
- **WHEN** a linked worktree with a differing change is added after startup
- **THEN** it appears in `GET /api/sources` without a restart and clients receive an update event

### Requirement: What a worktree lists
A worktree source SHALL list only active changes that have a file which differs from the same file in the main checkout and was modified later, or a file the main checkout lacks, or that do not exist in the main checkout and were not archived there. Specs and ideas SHALL be read and written for main checkouts only.

#### Scenario: An agent works in a worktree
- **WHEN** a task is checked in a change inside a linked worktree and not in the main checkout
- **THEN** `GET /api/changes` returns that change twice: once for the main checkout and once for the worktree source with the worktree's task count

#### Scenario: A worktree with nothing new
- **WHEN** a worktree's changes are identical to the main checkout's
- **THEN** no change is listed for the worktree source

#### Scenario: Writing an idea to a worktree
- **WHEN** an idea is created with a worktree's source id
- **THEN** the request is refused and nothing is written

### Requirement: A change taken up in a worktree does not wait for a start
When a linked worktree lists a change with at least one task checked, the main checkout's copy of that change SHALL NOT carry the `ready` attention, because the work has started elsewhere.

#### Scenario: An agent starts a planned change in its worktree
- **WHEN** a change is planned in the main checkout and a worktree has checked its first task
- **THEN** the main checkout's copy has no attention and the worktree's copy is listed as in progress
