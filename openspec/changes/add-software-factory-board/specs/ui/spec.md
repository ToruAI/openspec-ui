## ADDED Requirements

### Requirement: Needs you queue
The board SHALL list, across all shown repos, the changes whose `attention` is set, in the API's order, each with its reason, repo, branch when it comes from a worktree, and how long ago its files last changed. The number of entries SHALL appear in the page title.

#### Scenario: A change is finished
- **WHEN** the last task of a change is checked
- **THEN** the change appears in the queue as waiting for review, with its task count marked as checked and not verified

#### Scenario: Phone
- **WHEN** the board is opened on a phone and the queue is not empty
- **THEN** "Needs you" is the first tab and the one shown

### Requirement: Review tab
The change detail SHALL open on a Review tab when the change waits for review or is ready to start. The tab SHALL show the change's goal, its spec deltas and its tasks, and SHALL state that checked tasks are marks made in `tasks.md` and that the board does not know whether tests passed.

#### Scenario: Reviewing a finished change
- **WHEN** a change in Complete is opened
- **THEN** the Review tab is selected and shows the command to archive it

### Requirement: Notifications
The board SHALL offer browser notifications where the browser supports them in the current context, ask for permission only after a click, and notify when a change starts to need attention after the first successful load, while the page does not have focus. More than three at once SHALL be told in one notification.

#### Scenario: Opened over plain http on a phone
- **WHEN** the Notification API is not available
- **THEN** the notification control is not shown

### Requirement: Worktree label
A card from a linked worktree SHALL show the branch name next to the repo name, and repo tiles and filters SHALL count worktree changes under their repo.

#### Scenario: Two checkouts of one change
- **WHEN** a change differs between the main checkout and a worktree
- **THEN** the board shows two cards, and the worktree's card carries the branch

### Requirement: Cards move between columns
When a live update puts a card in another column, the card SHALL travel there from its old position. Users who prefer reduced motion SHALL see no travel.

#### Scenario: A task is checked
- **WHEN** the first task of a Ready to apply change is checked
- **THEN** its card moves into In progress
