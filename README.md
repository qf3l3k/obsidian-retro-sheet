# Retro Sheet

Retro Sheet adds a retro spreadsheet document type to Obsidian with a DOS-inspired interface, keyboard-first editing, and lightweight formulas.

It is designed for people who want quick tabular notes inside the vault without leaving Obsidian, while keeping the look and feel of classic Lotus 1-2-3 and Quattro Pro interfaces.

## Features

- Open `.rsheet` files in a custom spreadsheet view
- Create new sheets from the command palette or ribbon
- Use keyboard-first navigation and data entry
- Store sheet data locally in the vault as JSON
- Evaluate simple formulas such as `=A1`, `=A1+B2`, `=1+2`, and `=A1+2`
- Adjust sheet-wide column width from the **Worksheet** menu
- Choose from multiple retro themes: Green, Amber, VGA Blue, Quattro Pro, and Mono
- Use a clickable DOS-style menu bar for common sheet actions

## How it works

Retro Sheet uses a custom file extension: `.rsheet`.

Each sheet is stored as plain JSON in your vault. The plugin does not use any external service and does not send your sheet data anywhere.

## Install

### From the community plugins browser

1. Open **Settings → Community plugins**.
2. Disable **Restricted mode** if needed.
3. Select **Browse** and search for **Retro Sheet**.
4. Install the plugin and enable it.

### Manual install

1. Download `manifest.json`, `main.js`, and `styles.css` from the release.
2. Create this folder in your vault: `.obsidian/plugins/retro-sheet/`
3. Copy the three files into that folder.
4. Reload Obsidian and enable **Retro Sheet** in **Settings → Community plugins**.

## Usage

### Create a sheet

Use one of these entry points:

- Command palette: **Retro Sheet: New sheet**
- Ribbon icon: table icon in the left sidebar

Then open the created `.rsheet` file to work in the spreadsheet view.

### Edit data

- Arrow keys move the active cell
- Typing starts editing immediately
- `Enter` commits and moves down
- `Tab` commits and moves right
- `Shift+Tab` commits and moves left
- `Esc` cancels editing
- `Ctrl+S` or `Cmd+S` saves immediately

### Use menus

The top menu bar is clickable and currently includes actions for:

- Creating a new sheet
- Saving now
- Resetting a sheet to blank
- Inserting and deleting rows
- Inserting and deleting columns
- Adjusting column width
- Clearing the active cell

## Formulas

Retro Sheet currently supports a small formula set:

- `=A1`
- `=A1+B2`
- `=1+2`
- `=A1+2`

Invalid formulas display `#ERR`.
Circular references display `#CYCLE`.

## Settings

Plugin settings currently include:

- Default rows for new sheets
- Default columns for new sheets
- Default column width for new sheets
- Theme
- Monospace font override

Sheet-specific layout such as column width is stored inside the `.rsheet` file.

## Privacy and security

- All sheet data stays local in your vault
- No network access is required for core functionality
- No telemetry or analytics are included
- No external code is downloaded or executed

## Compatibility

- Minimum Obsidian version: `1.8.3`
- Desktop and mobile compatible in manifest

## Development

```bash
npm install
npm run dev
```

Production build:

```bash
npm run build
```

## Release notes

See [CHANGELOG.md](./CHANGELOG.md).
