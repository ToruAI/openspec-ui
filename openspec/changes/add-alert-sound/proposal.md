# Sound when a change needs a person

## Why
A browser notification is easy to miss, silent on many systems and not offered over plain http. Users asked for a sound when an item finishes (#5).

## What Changes
- The bell opens two switches, one for the browser notification and one for a short chime. Both follow the same moments.
- While the browser holds sound back after a reload, the bell and the panel say so.

## Impact
- Affected specs: ui
- Affected code: the header, a new sound hook, the notification hook. The sound is synthesized in the browser; no file or request is added.
