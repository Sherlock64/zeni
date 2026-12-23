# Text size, layout and colour

Change how large text is, how the app is laid out and its primary colour. Each choice applies to the whole app. Zeni saves them on this computer. This page also covers navigation and the command palette.

## Text size

In **Settings > Appearance > Text size**, pick 90%, 100% (default), 115%, 130% or 150%.

A window 1200 pixels wide or less, or 720 pixels high or less, shows text at 100% at most.

- 115%, 130% and 150% are greyed out, and a hint says to make the window bigger.
- A saved size above 100% stays saved. It returns when the window grows.
- If you pick a size in that window, it replaces the saved one.

Shortcuts:

- Ctrl+= or Ctrl++: bigger
- Ctrl+-: smaller
- Ctrl+0: back to 100%

Ctrl+= and Ctrl+- move one step along the list above. A shortcut that changes the size saves it.

In a small window, Ctrl+= stops at 100%. Ctrl+- and Ctrl+0 replace a saved larger size.

## Navigation

The rail of icons at the side of the window opens each page. Point at a page icon, or move to it with Tab, to see its name. The Zeni logo opens Transactions. To pick a different page, use **Settings > System > Logo opens**.

To see the names beside the icons, press **Expand navigation** or Ctrl+B. The navigation pane opens over the page. It closes when you:

- pick a page
- press **Collapse navigation**, Ctrl+B or Escape
- click outside the pane

To open the pane with the pointer, turn on **Settings > Appearance > Layout > Expand on hover**. It is off by default.

- Rest the pointer on the rail for 200 milliseconds to open the pane.
- With the setting on, the pane also closes when the pointer leaves it.
  - It stays open while the grip has keyboard focus.
- A pane opened by resting the pointer leaves focus where it was.
  - A key press outside the pane closes it. Ctrl, Shift, Alt or Meta alone do not.
- The pane stays open while you drag its edge, even when the pointer leaves it.
- If the pane closes with the pointer on the rail, it stays closed until the pointer leaves the rail.

### Pane width

Drag the grip on the pane's edge to change its width. The pane is never narrower than its longest name, and never wider than its first width. Zeni keeps the width after a restart.

To use the keyboard, move to the grip with Tab.

- Left and Right arrow move the edge.
- Home sets the narrowest width, and End sets the widest.

The width grows and shrinks with the text size.

## Command palette

The command palette is a list of pages and actions that you search by typing. Open it in one of these ways:

- press Ctrl K
- press the `>_` button below **Settings** in the rail, or at the right end of the bar
- press **Command palette** in the navigation pane

Type to filter the list. Move with the up and down arrow keys, and press Enter or click to run an entry. Escape closes the palette.

The list holds:

- each page
- each Settings tab, for example **Settings: Data**
- **Import a file**, **Categorize now** and **Recategorize all**
- **Back up now**
- **Add a category** and **Add a nickname**

An action opens its page, then does what the button there does. For example, **Recategorize all** asks you to confirm first. With no transactions, the two categorize actions only open **Transactions**.

Ctrl K does nothing while a dialog is open. The navigation pane is the exception.

To turn the palette off, use **Settings > Appearance > Layout > Command palette**. It is on by default. Off, both buttons are hidden and Ctrl K does nothing.

## Sidebar position

In **Settings > Appearance > Layout > Position**, pick Left (default), Right, Top or Bottom.

- **Left** and **Right** put the rail and the navigation pane on that side.
- **Top** and **Bottom** replace the rail with one bar across the window. It stays in view while the page scrolls.
  - The bar shows each page's icon and name. When the names don't fit, it shows only the icons. Point at an icon to see its name.
  - **Settings** and the `>_` button are at the right end.
  - The bar has no navigation pane, so **Expand on hover** is greyed out and Ctrl+B does nothing. Zeni keeps your Expand on hover choice for when you go back to Left or Right.

## Inset page

**Settings > Appearance > Layout > Inset page** shows the page as a rounded pane beside the rail or the bar. It is on by default. Turn it off to let the page fill the window.

## Primary colour

In **Settings > Appearance > Primary colour**, pick Emerald (default), Teal, Sky, Blue, Violet, Pink or Lime. The change shows at once.

To use any other colour:

1. Pick **Custom**.
2. Pick a colour in the square and the strip below it, or type its hex code, for example `#1a2b3c`. Only the preview changes.
3. Press **Use this colour**. **Cancel** keeps the colour you had.

Zeni accepts every colour and does not check that text stays readable on it. To go back, pick one of the named colours.

The colour applies to:

- primary buttons
- the active page icon and name
- focus rings
- the glow at the top of each page
- the Zeni logo in the app

The window and taskbar icon stay emerald.
