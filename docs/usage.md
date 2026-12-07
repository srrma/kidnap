# Using Kidnap

Open the panel from the toolbar icon (in Firefox, from the sidebar). It always
shows the tab you are on, and everything it lists was found on that tab.

## The list

Each row is one thing the page loaded:

- a thumbnail, or a type badge when there is nothing to show;
- the file name, size, dimensions and duration where they are known;
- the author and a permalink when an add-on found them;
- **Copy** and **Save** (or **Assemble** for a stream).

Rows for the same file from different detectors are merged. Rows for the
different renditions of one post are collapsed into one row, and its preview
offers a quality picker instead.

The filter strip narrows the list to one kind: Images, Videos, Audio, Streams,
Files, Fonts, Torrents. The count beside each is the number of rows of that
kind. The **All** filter is the full list.

Sorting follows the `sort` setting and can be changed from Settings: most
recent, largest, highest resolution, or by name.

## Previewing

Click a row to open its sheet. It shows the media itself where the browser can
display it, then the metadata the extension knows: type, size, resolution,
length, format, codecs, bitrate, author, album, track, date, description, alt
text, the page it came from, which detector found it, and the source URL.

A font previews as a type specimen. A torrent previews its metadata only. A
document previews through the site's own viewer, so it can look blank when the
site refuses to be framed.

Links expire. A CDN URL carries a signature with a short life, so a preview
opened much later can fail to load even though saving worked earlier. Reload
the page to capture fresh ones.

## Selecting several

Press the checkbox button in the top bar to enter selection mode. Then:

- tick rows to select them;
- **Select all** selects everything currently visible;
- **Download** saves the selection;
- **Copy URLs** copies them, one per line;
- **Done** leaves selection mode.

The bulk actions act on what is on screen, not on everything in the tab,
because the count beside the title counts the filtered rows. Acting on a
different set than the number describes would download files you cannot see.

## Saving

**A direct file** goes to the browser's download manager unchanged. The file
name comes from your template (see [settings](#settings)) and is made safe on
every filesystem.

**A segmented stream** (HLS or DASH) is fetched piece by piece and joined into
one file without re-encoding. On Chromium it is assembled in an offscreen
document, so it keeps going after you close the panel. On Firefox it runs in the
panel page, so closing the panel stops it. Progress and a cancel button appear
in the queue at the bottom of the panel.

**A font** can be saved as the file the server sent, or converted to TrueType
with the **TTF** button (Chromium only). See
[Troubleshooting](troubleshooting.md#the-ttf-button-is-missing) if the button is
not there.

**A torrent pointer** is saved as the `.torrent` file, or handed to the
operating system for a magnet. Kidnap never joins the swarm.

## Finding a row by pointing

The picker button (the circle in the top bar) arms a mode where hovering media
on the page lights up its row in the panel and scrolls it into view. It is the
fastest way to answer "which of these two hundred rows is that picture".

While the picker is armed, hovering also adds the media under the pointer to
the list, so a row exists even on a part of the page the sweep has not reached
yet.

## Exporting

The `{}` button downloads the current list as JSON. It is meant to be pasted
into an issue or used to write an add-on, so:

- query parameter names are kept and their values are replaced with
  `REDACTED`, at any depth;
- `tabId`, `id` and `foundAt` are left out;
- rows are sorted, so two exports of the same list compare equal.

A URL can still carry a signature in its path, and the rest of the metadata is
real. Treat an export as sensitive anyway.

## Clearing

Media is held per tab for the browser session and is dropped when the tab
navigates or closes. `storage.session` clears when the browser exits.
**Clear** is available over the message bus for a tab that wants to start over.

## Settings

Settings are saved per browser profile and sync when you are signed in.

| Setting                                     | What it does                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **How much to hide**                        | The noise level: `relaxed` shows almost everything, `balanced` hides obvious noise, `strict` keeps only what is worth keeping. It changes what is hidden now and what is recorded from here on. Turning it down cannot bring back something already discarded at detection time: reload the page after loosening it. |
| **Filename pattern**                        | Tokens `{site}`, `{kind}`, `{index}`, `{name}`, `{ext}`. The default is `{site}-{kind}-{index}-{name}.{ext}`.                                                                                                                                                                                                        |
| **Subfolder**                               | Optional folder inside your downloads folder.                                                                                                                                                                                                                                                                        |
| **Parallel segment fetches**                | How many pieces of a stream are fetched at once (1-12). Higher is faster and asks more of the server.                                                                                                                                                                                                                |
| **Ignore images smaller than (bytes)**      | A user minimum on top of the noise level. `0` turns it off.                                                                                                                                                                                                                                                          |
| **Scroll the page to trigger lazy loading** | Off by default, because scrolling a page you are reading is rude. Reload the page after turning it on.                                                                                                                                                                                                               |
| **Stop detecting on**                       | Comma separated hosts where detection is suspended, subdomains included.                                                                                                                                                                                                                                             |
| **Your own add-ons**                        | JSON add-ons pasted in, applied over the built-ins. See [Add-ons](add-ons.md).                                                                                                                                                                                                                                       |

The `theme` setting (system, light, dark) cycles from the sun/moon button in the
bar.

## The badge

On Chromium the toolbar icon shows the number of items found for the tab. On
Firefox the badge is not implemented, so the count is in the panel only.
