# Orchestrator mockups

Run `node mockups/orchestrator/build.mjs --serve` from the repository root after installing the project's dependencies. The preview opens at [localhost:4186](http://127.0.0.1:4186/). Omit `--serve` to build only. The generated `dist/index.html` works offline and contains all three designs, including fonts and icons.

Press **1** for the dependency map, **2** for the timeline, or **3** for the decision inbox. Press **Q** to return to the question about expired cards. Press **?** for all shortcuts.

All three views share one simulated run in memory. Selecting an answer changes the preview. Sending it updates the slice, chat and activity. Reset the sample or reload to start over. The mockups have no connection to real projects or agents.
