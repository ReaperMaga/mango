# Asset Browser

Models, textures and sounds in collections, shared with your team on a [Mango Cloud](../../docs/guide/mango-cloud.md) or kept in a
folder on this computer. One click shows a file beside the list; opening it gives it the whole tab.

Open it from **Assets** under **Plugins** in the sidebar, with <kbd>Ctrl/⌘</kbd> <kbd>Shift</kbd> <kbd>L</kbd>, or from the command
palette. The name at the top left switches between collections and makes new ones.

- **Look:** folders first, then files as tiles in three sizes or as a list with sortable columns. Tiles show a picture of what is in
  the file, and its triangles, dimensions or length. The search is always at the top (<kbd>Ctrl/⌘</kbd> <kbd>F</kbd> goes to it) and looks in one folder or everywhere; filter by kind beside it.
- **Open:** <kbd>Enter</kbd> or a double-click. <kbd>Alt</kbd> <kbd>←</kbd> and <kbd>→</kbd> go to the one before and the next,
  <kbd>Escape</kbd> goes back to where the list was. <kbd>Ctrl/⌘</kbd> <kbd>Enter</kbd> or the middle button opens a tab of its own.
- **Add:** drop files and folders anywhere, or on a folder, or use **Add files**. Names that are taken are asked about once: replace,
  keep both or skip. What could not be added stays listed with the reason, to try again.
- **Arrange:** drag files onto a folder or a part of the path to move them, <kbd>F2</kbd> renames, <kbd>Delete</kbd> deletes. Click,
  <kbd>Ctrl/⌘</kbd>, <kbd>Shift</kbd>, the arrow keys, typing a name and dragging over empty ground select as in a file manager.
- **Save:** to this project or any folder, one file, several, or a folder with everything in it.

## Unity packages

Add a `.unitypackage` and you are asked whether to import its files or to keep it as one file. Importing lists what is in the package:
choose files and folders, and where they go. Each file keeps its `.meta`, so references between them still work in Unity, and names that some
system does not allow are changed. A package that is in a collection already has **Import files…** in its preview and its menu. The
package is unpacked piece by piece, so a large one needs no room in memory, and Unity does not have to be installed.

## Unity prefabs and materials

A `.prefab` shows as what it is in Unity, put together from the models, materials and textures it uses, with the prefabs in it and
what was changed on them. A `.mat` shows on a lit ball. Both work in the tiles, the preview and for agents, without Unity.

- Files are found by the ids in Unity's `.meta` files, wherever in the collection they are. Add folders of a project with their
  `.meta` files (Unity hides these, a file manager may too); without them there is nothing to find a texture by. Pictures of prefabs that came before
  their materials are made again once these are there.
- Models (FBX, OBJ, DAE, 3DS) wear the materials that their `.meta` gives them, too.
- Materials of Unity's Standard, URP and HDRP Lit shaders, and of those with the same names for their settings, look close to how they do in Unity. Of
  others, what they have in common with these shows: a shader's own effects do not.
- Not shown: particles, interface, sprites, terrain, scripts that make things when the game runs, and glTF or Blender files in a prefab. A file that Unity
  saved in its binary form says so; **Edit > Project Settings > Editor > Asset Serialization > Force Text** changes that.
- A prefab with nothing to see in 3D can be read as text.

## Agents

Agents in your chats can search your collections, look at pictures, textures, models and prefabs (drawn from four sides), at materials on a ball and at a
sound's length and waveform, and save copies into the project. A prefab or a material brings what it uses, each with its `.meta`. Say what you need, or mention the asset browser. What an agent looks at goes to
its model's provider. **Agents can use your collections** in the plugin's settings turns this off.

## Where files are

- **On a Mango Cloud**, everyone with access sees changes as they happen. A person can view, edit or manage a collection. Without a
  connection, what is loaded can still be looked at. Deleted files can be restored from **⋯ > Recently deleted** for 30 days.
- **On this computer**, a collection is an ordinary folder: its files are the files on the disk, and deleting moves them to the
  system's trash.

Nothing is read or connected before the tab is opened for the first time, or an agent asks for assets.

It speaks the language Mango is set to: English, German or Russian.

## Building

The plugin is built from `src/`. Run `pnpm plugins:check` and `pnpm plugins:build` after a change, and commit the built files
(`main.js`, `viewer.js`, `model.worker.js`, `styles.css`) too. What others made in it is listed in `THIRD-PARTY.txt`.
