# Browser

Real web pages in tabs beside the chats, so a dev server's page can sit next to the chat working on it. Agents can drive the same browser.

## Open a page

Open a browser tab with the globe button at the right of the tab strip, <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>B</kbd>, or **New browser tab** in the command palette. From there you can split it to the right, reload, go back and forward, open the page in your system browser, or open its developer tools.

Addresses:

- `localhost:3000`, `127.0.0.1:8080` or `[::1]:3000` get `http://`.
- An address with a dot gets `https://`.
- Anything else is not searched for.

Links to local dev servers (`localhost`, `127.0.0.1`, `0.0.0.0`, `[::1]`, `*.localhost`) in chats and in the terminal open in a browser tab beside the chat; chat links to local files the browser can display (a relative or absolute path, or a `file:` URL) open there too. Project Markdown files open in the editor unless you chose another app in **Settings > Editor > File types**. Other project files, including [Blender models](./files-editor#opening-files), open in a file tab beside the chat. Other web links open in your system browser. Mango's own addresses (`tauri.localhost`, `ipc.localhost`, `asset.localhost`) never open.

An HTML file, picture, PDF, text or media file on your computer opens in Mango's browser from **Open in browser** in its right-click menu in Files or Changes, in the changed-files list under a chat reply, or with the globe button above an open file that has one of those types. Mango serves the project folder (or the file's folder for a file outside the project) read-only over a loopback HTTP server with a secret path while the tab is open, so styles, scripts, pictures and links between its files work as they do on a web server. The server stops when the tab closes. Files in remote projects are not supported yet.

## Agents in the browser

Claude Code and Codex get browser tools for each chat: they open a page, read it (a snapshot of the page), click, type, press keys, scroll, run JavaScript, read the console and take screenshots.

The first time an agent uses them in a chat, a browser tab opens beside that chat; its tooltip says which chat opened it. With Claude Code, reading the page, its console and screenshots runs without asking; everything else follows the chat's [permission mode](./chats#permission-modes).

## Safety

- Pages load only over http(s), and never get access to Mango itself.
- A local file's project (or its own folder outside a project) is served read-only on `127.0.0.1` only, under a secret token in the address, confined to that folder, and only while its browser tab is open.
- The tools reach agents through a server that listens on `127.0.0.1` only, with a secret address per chat.
- Pages close with their tab and are not restored after a restart.

## Remote projects

In a [remote project](./environments), `localhost` addresses are the environment's own, tunnelled over SSH (on the same port number here when it is free). Agents running in the environment reach the browser tools through a reverse SSH forward: an Incus proxy device `mango-browser` on the instance while Mango runs. Joined environments use the SSH forward alone.

## Limits

- Screenshots work on Linux only for now.
- Local `https` addresses in a remote project are not supported yet.
- The page is a native view drawn over the app, so it hides while a menu, a dialog, the command palette or Settings is open, and while you drag a divider.
