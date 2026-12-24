## ADDED Requirements

### Requirement: Refresh discovered projects
The server SHALL repeat folder discovery with the original roots and depth every 60 seconds by default. The interval in seconds SHALL be configurable with `--rescan-interval` or `OPENSPEC_UI_RESCAN_INTERVAL`. Zero SHALL disable periodic discovery.

#### Scenario: Projects appear or disappear
- **WHEN** a scan finds a different project list under a readable workspace, including a read-only mount
- **THEN** the server replaces the active list, refreshes file watches and sends an update to open boards without writing to the workspace

#### Scenario: Unchanged or unavailable workspace
- **WHEN** the project list is unchanged or a search root cannot be read
- **THEN** the server keeps the current list and retries on the next interval without restarting watches or sending a discovery update

#### Scenario: Fixed or manually edited sources
- **WHEN** a config file supplies the list or the user saves sources through Settings
- **THEN** discovery does not replace that list during the session
