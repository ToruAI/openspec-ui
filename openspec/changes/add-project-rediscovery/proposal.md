# Refresh discovered projects while the board runs

## Why
A board watching a workspace only sees projects present when it starts. Adding or removing a repo currently requires restarting the server, including when a parent folder is mounted read-only in Docker.

## What Changes
- Repeat the existing bounded search every 60 seconds by default. Allow a different interval or zero to disable it.
- Publish changes through the same watcher and browser updates used by Settings.
- Leave fixed configs and manual source lists alone.

## Impact
- Affected specs include config.
- The backend repeats local filesystem reads. There are no new writes, Git operations or API permissions.
