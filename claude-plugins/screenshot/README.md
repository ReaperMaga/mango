# screenshot

A Claude Code plugin for Linux machines with an X display:

- a **Screenshot** tool: one window (by part of its title or class, such as `Unity`) or the whole screen,
  saved as a PNG under `/tmp/screenshots/` (scaled down past 1.5 MB) and handed to Claude as a picture;
- the picture drawn on the tool call's row, and so are the PNG and JPEG files Claude reads: an `Image`
  in a terminal that shows pictures, a card elsewhere (Claude Code's desktop and mobile apps). Mango's chat
  shows them from the tool's result.

The capture is `bin/mango-screenshot` (Python 3 with Pillow, `xwd` and `xwininfo`). It finds the display
itself (Mango's GPU desktop helper, `$DISPLAY`, then `/tmp/.X11-unix`, with GDM's
`/run/user/<uid>/gdm/Xauthority` where it needs one). Single windows go through `xwd -id`; the whole screen
under GNOME through `gnome-screenshot` or `ffmpeg`, since GNOME's compositor garbles `xwd -root`.

## Install

For Claude Code outside Mango. In a remote environment with the Desktop or GPU desktop component, Mango gives every
agent it runs the same tool instead, over MCP (`bin/mango-screenshot --mcp`), and the plugin is not needed there.

```sh
sudo apt install x11-apps x11-utils python3-pil   # and gnome-screenshot under GNOME
claude plugin install screenshot --marketplace ReaperMaga/mango
```

## Develop

```sh
claude plugin validate claude-plugins/screenshot
claude plugin test claude-plugins/screenshot
```

The environment installer embeds `bin/mango-screenshot` (`crates/mango-envs/src/recipes.rs`, `SCREENSHOT`), so a change
to it reaches new installs with the next Mango build. Its MCP mode is covered by `tests/screen.test.ts`.
