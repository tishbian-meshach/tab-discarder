# Tab Discarder

Chrome extension (Manifest V3) that frees memory by discarding tabs. A discarded
tab stays in the tab strip and reloads when you open it.

## Features

- **Discard current tab**: switches to the tab you used before it, then discards it.
- **Discard other tabs**: discards every tab in the window except the current one.
- **Choose tabs**: search, select and discard any set of tabs across all windows.
- **Auto-discard**: on a schedule (1 to 1440 minutes), discard every tab except
  the visible one in each window. Optionally only tabs unused for N minutes.
- **Protection rules**: keep pinned tabs, tabs playing audio and protected sites
  (subdomains included). Protect a site in one click from the popup. Rules
  apply to bulk and automatic discards; tabs you pick by hand are always
  discarded.
- **Keyboard shortcuts**: `Alt+Shift+D` (current), `Alt+Shift+O` (others).
  Change them at `chrome://extensions/shortcuts`.

## Install

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select this folder.
3. Pin the extension from the puzzle-piece menu.

## Structure

```
background.js     service worker: alarms, shortcuts, message handlers
lib/discard.js    discard logic and protection rules
lib/settings.js   settings, stats, site matching
lib/ui.js         shared UI helpers (toast, formatting)
lib/icons.js      Lucide icons (ISC, see lib/LUCIDE_LICENSE)
popup/            toolbar popup
options/          settings page
styles/ui.css     shared design tokens and components (light and dark)
```

No build step and no dependencies.
