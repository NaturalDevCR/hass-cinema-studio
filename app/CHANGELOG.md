## 0.1.6

- HassCast: play clips on Google TV screens. **System > Test devices** and **Test on device** list the HassCast screens of Home Assistant, so you do not need to type their entity ID. Needs the HassCast app 0.7.0, its integration 0.6.0 and the TV app 1.1.0.
- Tests on a HassCast screen can loop, mute the sound and set a duration, and they send the clip title. The dialog shows when HassCast is preparing the file and when the screen plays it.
- Preview copies sent to a HassCast screen are kept until playback is confirmed, and for one hour after that.
- Documentation: a script example that plays the next clip on one or more HassCast screens. Other players work as before.

## 0.1.5

- Seasons: each season can keep the background music and the lights on during its clips. Two new options in **Organize > Seasons**, "Lower the music" and "Dim the lights", are on by default, so existing seasons keep today's behavior.
- Integration: `cinema_studio.select_next_clip` returns `lower_music` and `dim_lights` for the season that was requested (also after a Regular fallback), so playback automations can skip the music fade or the light dimming. Catalogs from App 0.1.4 and older are read as both on.

## 0.1.4

- Integration: find the Cinema Studio device through its config entry instead of the deprecated `device_registry.async_get_device`, which stops working in Home Assistant 2027.8.

## 0.1.3

- Library: switch between the grid and a compact list (title, collection, duration, content, loudness, status). The choice is remembered in this browser. Playing a clip in the list opens the video under its row.
- Enable or disable a clip in one click from the card, the list row or the custom order list, without deleting it. A new "Disabled" status filter lists them. Turning off a collection's last playable clip asks first.
- Custom order list: positions count only the clips that will play, and disabled clips can be shown or hidden; hidden clips keep their place in the order.
- A preview stops when its clip leaves the current list.

## 0.1.2

- Library: a custom collection now lists its clips in the saved playback order (the same order the integration plays, with clips not yet placed after them by name). Before, the list showed the catalog order after every reload or clip refresh, so a saved order looked lost.

## 0.1.1

- Fix 4K renders with intro/outro running out of memory: each segment now uses separate video and audio inputs, the encoder thread count is configurable (`encoder_threads`, default 4) and the runtime moves to FFmpeg 8.1 (Alpine 3.24). Media processes are the preferred victims of the kernel's out-of-memory killer.
- Failed jobs show their real cause (exit code or signal, invalid output details, true-peak values) instead of the previous FFmpeg log.
- Renders that were pending when the App stopped are queued again on start; thumbnails jump ahead of queued renders and are created for imported clips.
- Library: the inline preview covers the card with native playback controls and a close button; clicking the poster opens the editor.
- Editor: pressed state for source tabs and loop, icon transport controls, trim handles that stay inside the timeline.

## 0.1.0

- Initial release of Cinema Studio as a Home Assistant Supervisor App.
- Import, trim, render and organize cinema clips into collections and seasons.
- Publish renders under `/media/cinema-studio` for the Cinema Studio integration.
