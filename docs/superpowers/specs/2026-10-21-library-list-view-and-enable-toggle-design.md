# Library list view and one-click enable/disable (v0.1.3)

Date: 2026-10-21 · Status: approved by the user in conversation · Scope: App UI only

## Goal

1. See the Library as a compact list as well as the current grid.
2. Enable or disable a clip in one click, without deleting it, from the grid, the list
   and the custom order list.
3. In the custom order list, show or hide disabled clips, and number only the clips that
   will actually play.

No backend or integration change. `enabled` already exists end to end: the App stores it
(`PATCH api/ui/clips/{id}` accepts `{ enabled }`), the catalog publishes it, and selection
skips disabled clips (`custom_components/cinema_studio/manager.py`, `clip.enabled`).

## 1. Grid / list switch

- Two icon buttons (grid, list) at the end of the filter row in `LibraryView`, with
  `aria-pressed` and labels. Default: grid.
- The choice is remembered per browser in `localStorage` key `cinema-studio.library.view`
  (`"grid" | "list"`). Every read and write is wrapped in `try/catch`; any failure or unknown
  value means grid.
- The list replaces the grid in the same place; filters, selection, the bulk bar and the
  empty state work unchanged.

## 2. List row — new `components/ClipRow.vue`

One row per clip, no thumbnail (every poster currently shows the same intro frame).

Columns, left to right:

| Column | Content | Below `sm` |
|---|---|---|
| Select | circle checkbox, same behaviour as the card's | shown |
| Play | ▶; disabled when the clip has no render | shown |
| Title | truncated with ellipsis | shown; duration and LUFS move under it |
| Collection | colour dot + name | hidden |
| Duration | total render duration | under title |
| Content | content duration | hidden |
| LUFS | integrated loudness | under title |
| Badges | status pill when not ready, "Render pending", "Source missing" | shown |
| Enabled | switch (section 4) | shown |

- Clicking the row (outside the controls) opens the editor, like the card's info area.
- A disabled clip's row is dimmed (`opacity-60`), like the card.
- Props/events mirror `ClipCard`: `clip`, `selected`, `selecting`, `playing`, plus
  `collection` (for the dot and name); emits `open`, `play`, `select`, `toggle-enabled`.

### Preview in the list

▶ loads the clip in the shared `usePlayer` video with a host element that is a 16:9 panel
rendered directly under that row, with native controls and a ✕ close button. Only one clip
plays at a time (the shared player already guarantees it). Closing or playing another clip
removes the panel.

## 3. Grid card

`ClipCard` gets an eye / eye-off icon button in the poster's top-left area, next to the
select circle, labelled "Disable {title}" / "Enable {title}". It emits `toggle-enabled`.
Nothing else in the card changes.

## 4. One-click enable/disable — shared rule

A single composable, `composables/useClipEnabled.ts`, used by the Library (grid and list)
and the custom order list:

- `toggle(clip)` calls `ui.clips.update(clip.id, { enabled: !clip.enabled })`.
- The new state appears only after the App accepts it: on success the returned `Clip`
  replaces the one in the shared `useStudio().clips`; on failure an error toast is shown
  and nothing changes. A second click on the same clip while its request is pending is
  ignored.
- **Last playable clip guard:** before disabling, if no other enabled clip remains in the
  clip's collection, ask for confirmation through `useConfirm` (danger style):
  "{collection} will have no clips left to play. Playback in this collection will fail and
  the bar will fall back to the old system." Cancel leaves everything as it was.
- The bulk bar's "Disable" action uses the same guard: it confirms when the selection would
  leave any affected collection with no enabled clip.

## 5. "Disabled" status filter

The status select gains a "Disabled" option (`?status=disabled`). It shows clips with
`enabled === false` regardless of their render status. `filterClips` handles the new value;
existing status values keep their meaning.

## 6. Custom order list (`CustomOrderList.vue`)

- **Switch per row**, next to ↑ ↓, using `useClipEnabled` (section 4).
- **"Show disabled" checkbox** above the list. Default: on. Remembered in `localStorage`
  key `cinema-studio.order.showDisabled` with the same `try/catch` rule (failure = on).
- **Numbering = playback order:** only enabled clips are numbered 1, 2, 3…; a disabled
  clip shows "—", dimmed, with its title.
- **Reordering while disabled clips are hidden** keeps every hidden clip in its absolute
  slot of the full order: the visible clips' new sequence is written back into the slots
  the visible clips occupied, and the full list is sent to `ui.collections.order`.
  Re-enabling a clip therefore puts it back where it was.
- ↑ / ↓ and drag-and-drop move among the visible rows only.

## 7. Texts (ES / EN)

New keys under `library.*` and `order.*` for: view switch labels, enable/disable button
labels, the switch label, the "Disabled" filter option, "Show disabled", the guard dialog
title and message. Existing "Disabled" badge text is reused.

## 8. Tests

- `ClipRow.spec.ts`: renders columns and badges; row click opens; select and play emit;
  disabled row dimmed; switch emits `toggle-enabled`.
- `useClipEnabled.spec.ts`: success replaces the clip; failure toasts and keeps state;
  double click ignored while pending; guard asks only for the last enabled clip; cancel
  sends nothing.
- `LibraryView.spec.ts`: switching grid/list; choice remembered; broken `localStorage`
  falls back to grid; "Disabled" filter; bulk disable guard.
- `CustomOrderList.spec.ts`: numbering skips disabled; hide/show disabled; reorder with
  hidden clips keeps their slots (exact `order` payload); per-row switch.
- `lib/filters.spec.ts`: the `disabled` status value.

## 9. Release

Version 0.1.3 in the four version files and the CHANGELOG; build; same rollout as 0.1.2
(push, store refresh, add-on update with backup, verify served bundle hash and
`app_version`).

## Out of scope

- Posters taken from the content start instead of the render's first frame.
- Sorting the list by column.
