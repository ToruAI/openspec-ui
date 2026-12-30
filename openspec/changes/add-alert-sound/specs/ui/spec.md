## ADDED Requirements

### Requirement: Alert sound
The board SHALL offer a short sound, off by default and switched separately from the browser notification, that plays when a change starts to need attention while the page does not have focus. Several changes at once SHALL sound once. The sound SHALL be offered wherever the browser can play audio, including over plain http.

#### Scenario: A change is finished while the person looks elsewhere
- **WHEN** the sound is on and the last task of a change is checked while the page does not have focus
- **THEN** the board plays the sound once, whether or not notifications are on

#### Scenario: The browser holds sound back
- **WHEN** the page was reloaded with the sound on and nobody has clicked it yet
- **THEN** the bell shows that the sound waits for a click, and the first click or key press on the page releases it
