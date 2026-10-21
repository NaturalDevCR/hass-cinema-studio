# Library list view and one-click enable/disable — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a compact list view to the Library and one-click enable/disable of clips (grid, list and custom order list), released as App v0.1.3.

**Architecture:** UI-only change in `app/ui`. Pure helpers in `src/lib` (filters, order merge, per-browser prefs), one composable (`useClipEnabled`) owning the enable/disable rule, one shared `EnabledSwitch` control, a new `ClipRow` component, and wiring in `ClipCard`, `LibraryView` and `CustomOrderList`. Backend already supports `PATCH api/ui/clips/{id}` with `{ enabled }`.

**Tech Stack:** Vue 3 `<script setup>`, TypeScript, Tailwind v4 tokens (`bg-accent`, `bg-hover`, `border-line`, `text-muted`), Vitest + @vue/test-utils (happy-dom), `@mdi/js` icons.

Spec: `docs/superpowers/specs/2026-10-21-library-list-view-and-enable-toggle-design.md`

## Global Constraints

- No backend or integration changes.
- `localStorage` keys: `cinema-studio.library.view` (`"grid" | "list"`, default `grid`) and `cinema-studio.order.showDisabled` (`"1" | "0"`, default `"1"`). Every read/write in `try/catch`; failure = default.
- A new enabled state is shown only after the App accepts it; failure = error toast, nothing changes; a second toggle on the same clip while pending is ignored.
- Disabling the last enabled clip of a collection (single or bulk) asks for confirmation (danger); cancel sends nothing.
- In the custom order list only enabled clips are numbered; disabled show `—`. Reordering with disabled hidden keeps hidden clips in their absolute slots.
- Every new user-facing string exists in both `src/i18n/en.ts` and `src/i18n/es.ts` (es is typed against en; `vue-tsc` fails otherwise).
- Commands run from `app/ui`: tests `npx vitest run <path>`, types `npx vue-tsc --noEmit`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

---

### Task 1: Pure helpers — disabled filter, order merge, prefs

**Files:**
- Modify: `app/ui/src/lib/filters.ts`
- Modify: `app/ui/src/lib/order.ts`
- Create: `app/ui/src/lib/prefs.ts`
- Test: `app/ui/src/lib/filters.spec.ts`, `app/ui/src/lib/order.spec.ts` (new), `app/ui/src/lib/prefs.spec.ts` (new)

**Interfaces:**
- Produces: `type StatusFilter = ClipStatus | "disabled"`; `ClipFilter.status: StatusFilter | null`; `mergeVisibleOrder(full: string[], visible: string[]): string[]`; `readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T`; `writePref(key: string, value: string): void`.

- [ ] **Step 1: Write the failing tests**

Append to `app/ui/src/lib/filters.spec.ts` (inside the existing file, new `describe`):

```ts
describe("filterClips disabled status", () => {
  const base = { collectionId: null, seasonId: null, seasonCollectionId: null, query: "" };
  it("keeps only disabled clips for status 'disabled', whatever their render status", () => {
    const clips = [makeClip({ id: "on" }), makeClip({ id: "off", enabled: false }), makeClip({ id: "off-failed", enabled: false, status: "failed" })];
    expect(filterClips(clips, { ...base, status: "disabled" }).map((c) => c.id)).toEqual(["off", "off-failed"]);
    expect(filterClips(clips, { ...base, status: "failed" }).map((c) => c.id)).toEqual(["off-failed"]);
  });
});
```

(If `makeClip` is not yet imported in that file, add `import { makeClip } from "@/test/factories";`.)

Create `app/ui/src/lib/order.spec.ts`:

```ts
import { describe, expect, it } from "vitest";
import { mergeVisibleOrder } from "./order";

describe("mergeVisibleOrder", () => {
  it("writes the visible sequence into the visible slots and leaves hidden ids in place", () => {
    expect(mergeVisibleOrder(["a", "b", "c", "d"], ["a", "d", "c"])).toEqual(["a", "b", "d", "c"]);
    expect(mergeVisibleOrder(["x", "a", "y", "b"], ["b", "a"])).toEqual(["x", "b", "y", "a"]);
  });
  it("returns the visible order when nothing is hidden", () => {
    expect(mergeVisibleOrder(["a", "b"], ["b", "a"])).toEqual(["b", "a"]);
  });
});
```

Create `app/ui/src/lib/prefs.spec.ts`:

```ts
import { afterEach, describe, expect, it, vi } from "vitest";
import { readPref, writePref } from "./prefs";

describe("prefs", () => {
  afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });
  it("round-trips an allowed value and ignores unknown ones", () => {
    writePref("k", "list");
    expect(readPref("k", ["grid", "list"] as const, "grid")).toBe("list");
    writePref("k", "weird");
    expect(readPref("k", ["grid", "list"] as const, "grid")).toBe("grid");
  });
  it("falls back when storage throws and never throws itself", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(() => writePref("k", "list")).not.toThrow();
    expect(readPref("k", ["grid", "list"] as const, "grid")).toBe("grid");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/filters.spec.ts src/lib/order.spec.ts src/lib/prefs.spec.ts`
Expected: FAIL (`mergeVisibleOrder` / `./prefs` missing; disabled filter returns `[]`).

- [ ] **Step 3: Implement**

In `app/ui/src/lib/filters.ts` replace the type and the status line:

```ts
/** Render status, or "disabled" for clips switched off regardless of their render status. */
export type StatusFilter = ClipStatus | "disabled";
```

Change `status: ClipStatus | null;` in `ClipFilter` to `status: StatusFilter | null;`, and the status check in `filterClips` to:

```ts
    if (f.status === "disabled" ? c.enabled : f.status !== null && c.status !== f.status) return false;
```

Append to `app/ui/src/lib/order.ts`:

```ts
/**
 * Writes `visible` (a reordering of the ids currently shown) back into the slots those ids
 * occupy in `full`; ids that are hidden keep their absolute slot.
 */
export function mergeVisibleOrder(full: string[], visible: string[]): string[] {
  const shown = new Set(visible);
  const next = [...full];
  let i = 0;
  full.forEach((id, slot) => {
    if (shown.has(id)) next[slot] = visible[i++]!;
  });
  return next;
}
```

Create `app/ui/src/lib/prefs.ts`:

```ts
/** Per-browser UI preference. Storage can be blocked or empty; that always means `fallback`. */
export function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return allowed.includes(value as T) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A convenience only: the UI keeps working with the default next time.
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/lib && npx vue-tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add app/ui/src/lib/filters.ts app/ui/src/lib/filters.spec.ts app/ui/src/lib/order.ts app/ui/src/lib/order.spec.ts app/ui/src/lib/prefs.ts app/ui/src/lib/prefs.spec.ts
git commit -m "feat(ui): disabled filter, visible-order merge and per-browser prefs helpers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: `useClipEnabled` composable, `EnabledSwitch`, texts

**Files:**
- Create: `app/ui/src/composables/useClipEnabled.ts`
- Create: `app/ui/src/components/EnabledSwitch.vue`
- Modify: `app/ui/src/i18n/en.ts`, `app/ui/src/i18n/es.ts`
- Test: `app/ui/src/composables/useClipEnabled.spec.ts`, `app/ui/src/components/EnabledSwitch.spec.ts`

**Interfaces:**
- Produces: `useClipEnabled(): { toggle(clip: Clip): Promise<void>; confirmDisable(ids: string[]): Promise<boolean>; isPending(id: string): boolean }`; `emptiedCollections(clips: Clip[], ids: string[]): string[]`; component `EnabledSwitch` props `{ enabled: boolean; label: string; busy?: boolean }`, emits `toggle`, root `data-test="enabled-switch"`, `role="switch"`.
- i18n keys (both files): `library.view.grid`, `library.view.list`, `library.enable`, `library.disable`, `library.enabledFor`, `library.lastEnabled.title`, `library.lastEnabled.message`, `order.showDisabled`.

- [ ] **Step 1: Add texts**

In `app/ui/src/i18n/en.ts`, right after `"library.mode.custom": "Custom",` add:

```ts
  "library.view.grid": "Grid view",
  "library.view.list": "List view",
  "library.enable": "Enable {title}",
  "library.disable": "Disable {title}",
  "library.enabledFor": "{title} enabled",
  "library.lastEnabled.title": "Disable the last active clip?",
  "library.lastEnabled.message": "{collection} will have no clips left to play. Playback in this collection will fail and the bar will fall back to the old system.",
  "order.showDisabled": "Show disabled",
```

In `app/ui/src/i18n/es.ts`, right after `"library.mode.custom": "Personalizado",` add:

```ts
  "library.view.grid": "Vista de cuadrícula",
  "library.view.list": "Vista de lista",
  "library.enable": "Activar {title}",
  "library.disable": "Desactivar {title}",
  "library.enabledFor": "{title} activo",
  "library.lastEnabled.title": "¿Desactivar el último clip activo?",
  "library.lastEnabled.message": "{collection} se quedará sin clips para reproducir. La reproducción de esta colección fallará y el bar usará el sistema anterior.",
  "order.showDisabled": "Mostrar desactivados",
```

- [ ] **Step 2: Write the failing tests**

Create `app/ui/src/composables/useClipEnabled.spec.ts`:

```ts
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptiedCollections, useClipEnabled } from "./useClipEnabled";
import { useConfirm } from "./useConfirm";
import { useStudio } from "./useStudio";
import { useToast } from "./useToast";
import { useI18n } from "@/i18n";
import { makeClip, makeCollection } from "@/test/factories";

const { update } = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock("@/api/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/client")>()), ui: { clips: { update } } }));

describe("emptiedCollections", () => {
  it("lists collections left with no enabled clip", () => {
    const clips = [makeClip({ id: "a" }), makeClip({ id: "b" }), makeClip({ id: "c", collection_id: "x" }), makeClip({ id: "d", collection_id: "x", enabled: false })];
    expect(emptiedCollections(clips, ["a"])).toEqual([]);
    expect(emptiedCollections(clips, ["a", "b"])).toEqual(["regular"]);
    expect(emptiedCollections(clips, ["c"])).toEqual(["x"]);
    expect(emptiedCollections(clips, ["d"])).toEqual([]);
  });
});

describe("useClipEnabled", () => {
  beforeEach(() => {
    update.mockReset();
    useI18n().setLocale("en");
    useToast().toasts.value = [];
    useStudio().collections.value = [makeCollection({ id: "regular", name: "Regular" })];
    useStudio().clips.value = [makeClip({ id: "a" }), makeClip({ id: "b" })];
  });

  it("replaces the clip in the store once the App accepts", async () => {
    update.mockResolvedValue(makeClip({ id: "a", enabled: false }));
    await useClipEnabled().toggle(useStudio().clips.value[0]!);
    expect(update).toHaveBeenCalledWith("a", { enabled: false });
    expect(useStudio().clips.value.map((c) => c.enabled)).toEqual([false, true]);
  });

  it("toasts and keeps state when the App rejects", async () => {
    update.mockRejectedValue(new Error("nope"));
    await useClipEnabled().toggle(useStudio().clips.value[0]!);
    expect(useStudio().clips.value[0]!.enabled).toBe(true);
    expect(useToast().toasts.value.map((t) => t.kind)).toEqual(["error"]);
  });

  it("ignores a second toggle while the first is pending", async () => {
    let resolve!: (clip: unknown) => void;
    update.mockReturnValue(new Promise((r) => { resolve = r; }));
    const { toggle, isPending } = useClipEnabled();
    const clip = useStudio().clips.value[0]!;
    const first = toggle(clip);
    await flushPromises();
    expect(isPending("a")).toBe(true);
    await toggle(clip);
    expect(update).toHaveBeenCalledTimes(1);
    resolve(makeClip({ id: "a", enabled: false }));
    await first;
    expect(isPending("a")).toBe(false);
  });

  it("asks before disabling the last enabled clip and sends nothing on cancel", async () => {
    useStudio().clips.value = [makeClip({ id: "a" }), makeClip({ id: "b", enabled: false })];
    const pending = useClipEnabled().toggle(useStudio().clips.value[0]!);
    await flushPromises();
    expect(useConfirm().request.value?.danger).toBe(true);
    expect(useConfirm().request.value?.message).toContain("Regular");
    useConfirm().answer(false);
    await pending;
    expect(update).not.toHaveBeenCalled();
  });

  it("enables without asking", async () => {
    useStudio().clips.value = [makeClip({ id: "a", enabled: false })];
    update.mockResolvedValue(makeClip({ id: "a" }));
    await useClipEnabled().toggle(useStudio().clips.value[0]!);
    expect(useConfirm().request.value).toBeNull();
    expect(update).toHaveBeenCalledWith("a", { enabled: true });
  });
});
```

Create `app/ui/src/components/EnabledSwitch.spec.ts`:

```ts
import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import EnabledSwitch from "./EnabledSwitch.vue";

describe("EnabledSwitch", () => {
  it("reflects state, labels itself and emits toggle", async () => {
    const wrapper = mount(EnabledSwitch, { props: { enabled: true, label: "Alpha enabled" } });
    const button = wrapper.get('[data-test="enabled-switch"]');
    expect(button.attributes("aria-checked")).toBe("true");
    expect(button.attributes("aria-label")).toBe("Alpha enabled");
    await button.trigger("click");
    expect(wrapper.emitted("toggle")).toHaveLength(1);
  });
  it("is disabled while busy", () => {
    const wrapper = mount(EnabledSwitch, { props: { enabled: false, label: "x", busy: true } });
    expect(wrapper.get('[data-test="enabled-switch"]').attributes("disabled")).toBeDefined();
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run src/composables/useClipEnabled.spec.ts src/components/EnabledSwitch.spec.ts`
Expected: FAIL (modules missing).

- [ ] **Step 4: Implement**

Create `app/ui/src/composables/useClipEnabled.ts`:

```ts
import { ref } from "vue";
import type { Clip } from "@/api/types";
import { messageOf, ui } from "@/api/client";
import { useI18n } from "@/i18n";
import { useConfirm } from "./useConfirm";
import { useStudio } from "./useStudio";
import { useToast } from "./useToast";

// Shared across every list, so a pending toggle blocks the same clip everywhere.
const pending = ref<Set<string>>(new Set());

/** Collections that would be left with no enabled clip if `ids` were disabled. */
export function emptiedCollections(clips: Clip[], ids: string[]): string[] {
  const off = new Set(ids);
  const affected = new Set(clips.filter((c) => off.has(c.id) && c.enabled).map((c) => c.collection_id));
  return [...affected].filter((id) => !clips.some((c) => c.collection_id === id && c.enabled && !off.has(c.id)));
}

function setPending(id: string, on: boolean): void {
  const next = new Set(pending.value);
  if (on) next.add(id);
  else next.delete(id);
  pending.value = next;
}

/**
 * One-click enable/disable. The new state is shown only once the App accepted it, and turning
 * off a collection's last enabled clip asks first: selection would fail and fall back.
 */
export function useClipEnabled() {
  const { clips, collectionById } = useStudio();
  const { confirm } = useConfirm();
  const toast = useToast();
  const { t } = useI18n();

  async function confirmDisable(ids: string[]): Promise<boolean> {
    const emptied = emptiedCollections(clips.value, ids);
    if (!emptied.length) return true;
    const names = emptied.map((id) => collectionById(id)?.name ?? id).join(", ");
    return confirm({
      title: t("library.lastEnabled.title"),
      message: t("library.lastEnabled.message", { collection: names }),
      confirmLabel: t("library.action.disable"),
      danger: true,
    });
  }

  async function toggle(clip: Clip): Promise<void> {
    if (pending.value.has(clip.id)) return;
    setPending(clip.id, true);
    try {
      if (clip.enabled && !(await confirmDisable([clip.id]))) return;
      const updated = await ui.clips.update(clip.id, { enabled: !clip.enabled });
      clips.value = clips.value.map((c) => (c.id === updated.id ? updated : c));
    } catch (cause) {
      toast.push(messageOf(cause), "error");
    } finally {
      setPending(clip.id, false);
    }
  }

  return { toggle, confirmDisable, isPending: (id: string) => pending.value.has(id) };
}
```

Create `app/ui/src/components/EnabledSwitch.vue`:

```vue
<script setup lang="ts">
defineProps<{ enabled: boolean; label: string; busy?: boolean }>();
const emit = defineEmits<{ toggle: [] }>();
</script>
<template><button type="button" role="switch" data-test="enabled-switch" :aria-checked="enabled" :aria-label="label" :disabled="busy" class="relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50" :class="enabled ? 'bg-accent' : 'bg-hover'" @click.stop="emit('toggle')"><span class="absolute top-0.5 size-5 rounded-full bg-white transition-all" :class="enabled ? 'left-[22px]' : 'left-0.5'" /></button></template>
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run src/composables/useClipEnabled.spec.ts src/components/EnabledSwitch.spec.ts src/i18n && npx vue-tsc --noEmit`
Expected: PASS, no type errors.

- [ ] **Step 6: Commit**

```bash
git add app/ui/src/composables/useClipEnabled.ts app/ui/src/composables/useClipEnabled.spec.ts app/ui/src/components/EnabledSwitch.vue app/ui/src/components/EnabledSwitch.spec.ts app/ui/src/i18n/en.ts app/ui/src/i18n/es.ts
git commit -m "feat(ui): one-click clip enable/disable rule with last-active-clip guard

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Eye toggle on `ClipCard`

**Files:**
- Modify: `app/ui/src/components/ClipCard.vue`
- Test: `app/ui/src/components/ClipCard.spec.ts`

**Interfaces:**
- Consumes: i18n `library.enable`, `library.disable`.
- Produces: `ClipCard` new prop `busy?: boolean`, new emit `"toggle-enabled": [id: string]`, button `data-test="toggle-enabled"`.

- [ ] **Step 1: Write the failing test**

Append inside `describe("ClipCard", ...)` in `ClipCard.spec.ts`:

```ts
  it("offers enable/disable on the poster and emits toggle-enabled", async () => {
    const wrapper = mount(ClipCard, { props: { clip: makeClip({ id: "film", title: "Film" }) } });
    const button = wrapper.get('[data-test="toggle-enabled"]');
    expect(button.attributes("aria-label")).toBe("Disable Film");
    await button.trigger("click");
    expect(wrapper.emitted("toggle-enabled")?.[0]).toEqual(["film"]);
    expect(wrapper.emitted("open")).toBeUndefined();
    await wrapper.setProps({ clip: makeClip({ id: "film", title: "Film", enabled: false }), busy: true });
    expect(wrapper.get('[data-test="toggle-enabled"]').attributes("aria-label")).toBe("Enable Film");
    expect(wrapper.get('[data-test="toggle-enabled"]').attributes("disabled")).toBeDefined();
  });
```

If the spec file does not set the locale, add `import { useI18n } from "@/i18n";` and a `beforeEach(() => useI18n().setLocale("en"));` at the top of the describe.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/ClipCard.spec.ts`
Expected: FAIL (no `toggle-enabled` button).

- [ ] **Step 3: Implement**

In `ClipCard.vue`:
- Add `mdiEyeOffOutline, mdiEyeOutline` to the `@mdi/js` import.
- Props: `defineProps<{ clip: Clip; selected?: boolean; selecting?: boolean; playing?: boolean; busy?: boolean }>()`.
- Emits: `defineEmits<{ open: [id: string]; play: [id: string]; select: [id: string]; "toggle-enabled": [id: string] }>()`.
- In the template, directly after the existing `data-test="select"` button, insert:

```html
<button data-test="toggle-enabled" class="absolute left-12 top-2 z-10 grid size-9 place-items-center rounded-full bg-black/75 text-white disabled:opacity-50" :aria-label="t(clip.enabled ? 'library.disable' : 'library.enable', { title: clip.title })" :aria-pressed="!clip.enabled" :disabled="busy" @click.stop="emit('toggle-enabled', clip.id)"><Icon :path="clip.enabled ? mdiEyeOutline : mdiEyeOffOutline" /></button>
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/ClipCard.spec.ts && npx vue-tsc --noEmit`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/ui/src/components/ClipCard.vue app/ui/src/components/ClipCard.spec.ts
git commit -m "feat(ui): enable/disable button on library cards

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: `ClipRow` component

**Files:**
- Create: `app/ui/src/components/ClipRow.vue`
- Test: `app/ui/src/components/ClipRow.spec.ts`

**Interfaces:**
- Consumes: `EnabledSwitch` (Task 2), `usePlayer().toggle(id, url, host?)`, `mediaUrl(id, "render", renderId)`, `formatDuration`, `formatLufs`, i18n `library.select`, `library.play`, `library.stop`, `library.pending`, `library.needsSource`, `library.enabledFor`.
- Produces: `ClipRow` props `{ clip: Clip; collection?: Collection; selected?: boolean; busy?: boolean }`, emits `open: [id]`, `select: [id]`, `"toggle-enabled": [id]`; root `data-test="clip-row"`; inner `data-test` values `select`, `play`, `close-preview`, `open`, `collection`, `duration`, `content`, `lufs`, `pending`, `needs-source`, `preview`, `enabled-switch`.

- [ ] **Step 1: Write the failing test**

Create `app/ui/src/components/ClipRow.spec.ts`:

```ts
import { mount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import ClipRow from "./ClipRow.vue";
import { usePlayer } from "@/composables/usePlayer";
import { useI18n } from "@/i18n";
import { makeClip, makeCollection } from "@/test/factories";

describe("ClipRow", () => {
  beforeEach(() => useI18n().setLocale("en"));
  afterEach(() => { usePlayer().stop(); document.body.innerHTML = ""; });

  it("shows the compact columns and state badges", () => {
    const wrapper = mount(ClipRow, { props: { clip: makeClip({ id: "film", title: "Film", render_pending: true, needs_source: true, status: "failed" }), collection: makeCollection({ id: "regular", name: "Regular" }) } });
    expect(wrapper.get('[data-test="open"]').text()).toBe("Film");
    expect(wrapper.get('[data-test="collection"]').text()).toBe("Regular");
    expect(wrapper.get('[data-test="duration"]').text()).toBe("0:12.0");
    expect(wrapper.get('[data-test="lufs"]').text()).toBe("−18.0 LUFS");
    expect(wrapper.find('[data-test="pending"]').exists()).toBe(true);
    expect(wrapper.find('[data-test="needs-source"]').exists()).toBe(true);
    expect(wrapper.text()).toContain("Failed");
  });

  it("opens on row click and emits select and toggle-enabled without opening", async () => {
    const wrapper = mount(ClipRow, { props: { clip: makeClip({ id: "film", title: "Film" }) } });
    // The first <div> inside the row is the clickable line (the preview panel comes after it).
    await wrapper.get("div").trigger("click");
    expect(wrapper.emitted("open")?.[0]).toEqual(["film"]);
    await wrapper.get('[data-test="select"]').trigger("click");
    await wrapper.get('[data-test="enabled-switch"]').trigger("click");
    expect(wrapper.emitted("select")?.[0]).toEqual(["film"]);
    expect(wrapper.emitted("toggle-enabled")?.[0]).toEqual(["film"]);
    expect(wrapper.emitted("open")).toHaveLength(1);
    expect(wrapper.get('[data-test="enabled-switch"]').attributes("aria-label")).toBe("Film enabled");
  });

  it("dims a disabled clip", () => {
    const wrapper = mount(ClipRow, { props: { clip: makeClip({ id: "film", enabled: false }) } });
    expect(wrapper.get('[data-test="clip-row"]').classes()).toContain("opacity-60");
    expect(wrapper.get('[data-test="enabled-switch"]').attributes("aria-checked")).toBe("false");
  });

  it("plays in a panel under the row and closes it", async () => {
    const wrapper = mount(ClipRow, { props: { clip: makeClip({ id: "film" }) }, attachTo: document.body });
    await wrapper.get('[data-test="play"]').trigger("click");
    expect(usePlayer().currentId.value).toBe("film");
    expect(wrapper.get('[data-test="preview"]').element.querySelector("video")).not.toBeNull();
    expect(wrapper.get('[data-test="preview"]').isVisible()).toBe(true);
    await wrapper.get('[data-test="close-preview"]').trigger("click");
    expect(usePlayer().currentId.value).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/ClipRow.spec.ts`
Expected: FAIL (component missing).

- [ ] **Step 3: Implement**

Create `app/ui/src/components/ClipRow.vue`:

```vue
<script setup lang="ts">
import { computed, ref } from "vue";
import { mdiCheckboxBlankCircleOutline, mdiCheckCircle, mdiClose, mdiPlay } from "@mdi/js";
import type { Clip, Collection } from "@/api/types";
import { mediaUrl } from "@/api/client";
import EnabledSwitch from "@/components/EnabledSwitch.vue";
import Icon from "@/components/Icon.vue";
import StatusPill from "@/components/StatusPill.vue";
import { formatDuration, formatLufs } from "@/lib/format";
import { useI18n } from "@/i18n";
import { usePlayer } from "@/composables/usePlayer";
const props = defineProps<{ clip: Clip; collection?: Collection; selected?: boolean; busy?: boolean }>();
const emit = defineEmits<{ open: [id: string]; select: [id: string]; "toggle-enabled": [id: string] }>();
const { t } = useI18n(); const player = usePlayer(); const previewHost = ref<HTMLElement | null>(null);
// The shared video moves into this row's panel; the panel stays mounted (hidden) so it can receive it.
const active = computed(() => player.currentId.value === props.clip.id);
const duration = computed(() => (props.clip.render ? formatDuration(props.clip.render.duration) : "—"));
const lufs = computed(() => formatLufs(props.clip.render?.integrated_lufs ?? null));
function play() { player.toggle(props.clip.id, mediaUrl(props.clip.id, "render", props.clip.render?.id), previewHost.value ?? undefined); }
</script>
<template>
  <article data-test="clip-row" class="rounded-lg border border-line bg-surface" :class="{ 'opacity-60': !clip.enabled, 'border-accent': selected }">
    <div class="flex cursor-pointer items-center gap-2 p-2" @click="emit('open', clip.id)">
      <button data-test="select" role="checkbox" :aria-checked="selected" :aria-label="t('library.select', { title: clip.title })" class="grid size-8 shrink-0 place-items-center" @click.stop="emit('select', clip.id)"><Icon :path="selected ? mdiCheckCircle : mdiCheckboxBlankCircleOutline" /></button>
      <button v-if="!active" data-test="play" class="grid size-8 shrink-0 place-items-center rounded-full bg-hover disabled:opacity-50" :aria-label="t('library.play', { title: clip.title })" :disabled="!clip.render" @click.stop="play"><Icon :path="mdiPlay" :size="20" /></button>
      <button v-else data-test="close-preview" class="grid size-8 shrink-0 place-items-center rounded-full bg-hover" :aria-label="t('library.stop', { title: clip.title })" @click.stop="player.stop()"><Icon :path="mdiClose" :size="20" /></button>
      <div class="min-w-0 flex-1">
        <button data-test="open" class="block max-w-full truncate text-left font-medium" @click.stop="emit('open', clip.id)">{{ clip.title }}</button>
        <span class="flex gap-2 text-xs text-muted tabular-nums sm:hidden"><span>{{ duration }}</span><span>{{ lufs }}</span></span>
      </div>
      <span v-if="collection" data-test="collection" class="hidden w-32 shrink-0 items-center gap-1.5 truncate text-sm text-muted sm:flex"><span class="size-2 shrink-0 rounded-full" :style="{ backgroundColor: collection.color }" />{{ collection.name }}</span>
      <span data-test="duration" class="hidden w-16 shrink-0 text-right text-sm tabular-nums sm:block">{{ duration }}</span>
      <span data-test="content" class="hidden w-16 shrink-0 text-right text-sm text-muted tabular-nums sm:block">{{ clip.render ? formatDuration(clip.render.content_duration) : "—" }}</span>
      <span data-test="lufs" class="hidden w-24 shrink-0 text-right text-sm tabular-nums sm:block">{{ lufs }}</span>
      <span class="flex shrink-0 flex-wrap justify-end gap-1">
        <StatusPill v-if="clip.status !== 'ready'" :status="clip.status" />
        <span v-if="clip.render_pending" data-test="pending" class="rounded bg-amber-600 px-2 py-0.5 text-xs">{{ t("library.pending") }}</span>
        <span v-if="clip.needs_source" data-test="needs-source" class="rounded bg-red-700 px-2 py-0.5 text-xs">{{ t("library.needsSource") }}</span>
      </span>
      <EnabledSwitch :enabled="clip.enabled" :busy="busy" :label="t('library.enabledFor', { title: clip.title })" @toggle="emit('toggle-enabled', clip.id)" />
    </div>
    <div v-show="active" ref="previewHost" data-test="preview" class="relative mx-2 mb-2 aspect-video overflow-hidden rounded bg-black" />
  </article>
</template>
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/ClipRow.spec.ts && npx vue-tsc --noEmit`
Expected: PASS. If `StatusPill` renders the failed label differently, adjust only the `toContain("Failed")` assertion to the label `StatusPill` shows for `failed` in English (`status.failed` = "Failed").

- [ ] **Step 5: Commit**

```bash
git add app/ui/src/components/ClipRow.vue app/ui/src/components/ClipRow.spec.ts
git commit -m "feat(ui): compact clip row for the Library list view

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Library — grid/list switch, toggles, Disabled filter, bulk guard

**Files:**
- Modify: `app/ui/src/views/LibraryView.vue`
- Test: `app/ui/src/views/LibraryView.spec.ts`

**Interfaces:**
- Consumes: `readPref`/`writePref` (Task 1), `StatusFilter` (Task 1), `useClipEnabled` (Task 2), `ClipCard` `busy` + `toggle-enabled` (Task 3), `ClipRow` (Task 4).
- Produces: buttons `data-test="view-grid"` / `data-test="view-list"` with `aria-pressed`; list container `data-test="clip-list"`.

- [ ] **Step 1: Write the failing tests**

In `LibraryView.spec.ts`:
- Change the clips mock line to `clips: { list: vi.fn(), bulk: vi.fn(), rerender: vi.fn(), remove: vi.fn(), update: vi.fn() },`.
- In the top-level `beforeEach`, add `localStorage.clear();` as the first line.
- Append:

```ts
describe("LibraryView list view and enable toggles", () => {
  it("switches to the list, remembers it, and falls back to the grid when storage fails", async () => {
    const first = await mountLibrary();
    expect(first.wrapper.find('[data-test="clip-list"]').exists()).toBe(false);
    await first.wrapper.get('[data-test="view-list"]').trigger("click");
    expect(first.wrapper.findAll('[data-test="clip-row"]')).toHaveLength(3);
    expect(first.wrapper.get('[data-test="view-list"]').attributes("aria-pressed")).toBe("true");
    first.wrapper.unmount();

    const second = await mountLibrary();
    expect(second.wrapper.find('[data-test="clip-list"]').exists()).toBe(true);
    second.wrapper.unmount();

    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    const third = await mountLibrary();
    expect(third.wrapper.find('[data-test="clip-list"]').exists()).toBe(false);
    vi.restoreAllMocks();
  });

  it("toggles a clip from the list once the App accepts", async () => {
    localStorage.setItem("cinema-studio.library.view", "list");
    mocks.ui.clips.update.mockResolvedValue({ ...clips[0], enabled: false });
    const { wrapper } = await mountLibrary();
    await wrapper.findAll('[data-test="clip-row"]')[0]!.get('[data-test="enabled-switch"]').trigger("click");
    await flushPromises();
    expect(mocks.ui.clips.update).toHaveBeenCalledWith("a", { enabled: false });
    expect(wrapper.findAll('[data-test="clip-row"]')[0]!.classes()).toContain("opacity-60");
  });

  it("filters disabled clips with ?status=disabled", async () => {
    mocks.ui.clips.list.mockResolvedValue([clips[0], { ...clips[1], enabled: false }, clips[2]]);
    const { wrapper } = await mountLibrary("/?status=disabled");
    expect(wrapper.findAll("article").length).toBe(1);
    expect(wrapper.text()).toContain("Beta");
  });

  it("asks before a bulk disable empties a collection", async () => {
    const { wrapper } = await mountLibrary();
    await select(wrapper, "Alpha", "Beta");
    const pending = wrapper.get('[data-test="action-disable"]').trigger("click");
    await flushPromises();
    expect(useConfirm().request.value?.danger).toBe(true);
    useConfirm().answer(false);
    await pending;
    await flushPromises();
    expect(mocks.ui.clips.bulk).not.toHaveBeenCalled();
  });
});
```

Note: `clips[0..1]` are in collection `regular`, `clips[2]` in `other` (defined at the top of the spec).

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/views/LibraryView.spec.ts`
Expected: the four new tests FAIL; existing tests pass.

- [ ] **Step 3: Implement**

In `LibraryView.vue` `<script setup>`:

1. Imports — change `import type { ClipStatus } from "@/api/types";` to nothing (remove it) and add:

```ts
import { mdiViewGridOutline, mdiViewListOutline } from "@mdi/js";
import ClipRow from "@/components/ClipRow.vue";
import Icon from "@/components/Icon.vue";
import { useClipEnabled } from "@/composables/useClipEnabled";
import type { StatusFilter } from "@/lib/filters";
import { readPref, writePref } from "@/lib/prefs";
```

(Merge `mdiViewGridOutline, mdiViewListOutline` into the existing `@mdi/js` import line.)

2. Add `collectionById` to the `useStudio()` destructuring.

3. Status type — in the refs line change `const status = ref<ClipStatus | null>(null);` to `const status = ref<StatusFilter | null>(null);`. In the route watcher change the status assignment to:

```ts
status.value = ["processing", "ready", "rendering", "failed", "disabled"].includes(String(q.status)) ? q.status as StatusFilter : null;
```

Change the `statuses` constant to:

```ts
const statuses: (StatusFilter | "")[] = ["", "ready", "processing", "rendering", "failed", "disabled"];
```

4. View mode and toggles — after the `statuses` constant add:

```ts
const VIEW_KEY = "cinema-studio.library.view";
const view = ref(readPref(VIEW_KEY, ["grid", "list"] as const, "grid"));
// Switching layouts unmounts the element hosting the shared preview video.
function setView(next: "grid" | "list") { if (view.value === next) return; player.stop(); view.value = next; writePref(VIEW_KEY, next); }
const clipEnabled = useClipEnabled();
function toggleEnabled(id: string) { const clip = clips.value.find(c => c.id === id); if (clip) void clipEnabled.toggle(clip); }
```

5. Bulk guard — in `runAction`, right after the existing `if (action === "delete" && !(await confirm(...))) return;` line add:

```ts
  if (action === "disable" && !(await clipEnabled.confirmDisable(selected.value))) return;
```

6. Template:
- Inside the filter row `<div class="flex flex-col gap-2 sm:flex-row">`, after the status `<select>`, add:

```html
<div class="flex shrink-0 gap-1" role="group" :aria-label="t('library.view.list')"><button data-test="view-grid" class="btn" :aria-pressed="view === 'grid'" :aria-label="t('library.view.grid')" @click="setView('grid')"><Icon :path="mdiViewGridOutline" /></button><button data-test="view-list" class="btn" :aria-pressed="view === 'list'" :aria-label="t('library.view.list')" @click="setView('list')"><Icon :path="mdiViewListOutline" /></button></div>
```

- In the status `<option>` change the label expression to:

```html
{{ value === 'disabled' ? t('library.disabled') : value ? t(`status.${value}`) : t('library.anyStatus') }}
```

and the `@change` cast from `as ClipStatus | null` to `as StatusFilter | null`.

- Replace the grid line `<div v-if="filtered.length" class="grid ...">...</div>` with:

```html
<div v-if="filtered.length && view === 'grid'" class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"><ClipCard v-for="clip in filtered" :key="clip.id" :clip="clip" :selected="selected.includes(clip.id)" :selecting="selected.length > 0" :playing="player.currentId.value === clip.id && player.playing.value" :busy="clipEnabled.isPending(clip.id)" @open="open" @play="play" @select="toggleSelect" @toggle-enabled="toggleEnabled" /></div>
<div v-else-if="filtered.length" data-test="clip-list" class="space-y-1"><ClipRow v-for="clip in filtered" :key="clip.id" :clip="clip" :collection="collectionById(clip.collection_id)" :selected="selected.includes(clip.id)" :busy="clipEnabled.isPending(clip.id)" @open="open" @select="toggleSelect" @toggle-enabled="toggleEnabled" /></div>
```

(The following `<EmptyState v-else ...>` stays as is.)

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/views/LibraryView.spec.ts && npx vue-tsc --noEmit`
Expected: PASS (all old and new tests), no type errors.

- [ ] **Step 5: Commit**

```bash
git add app/ui/src/views/LibraryView.vue app/ui/src/views/LibraryView.spec.ts
git commit -m "feat(ui): Library list view, disabled filter and one-click enable/disable

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Custom order list — switch, show/hide disabled, playback numbering

**Files:**
- Modify: `app/ui/src/components/CustomOrderList.vue`
- Test: `app/ui/src/components/CustomOrderList.spec.ts`

**Interfaces:**
- Consumes: `mergeVisibleOrder`, `readPref`, `writePref` (Task 1); `useClipEnabled`, `EnabledSwitch` (Task 2); i18n `order.showDisabled`, `library.enabledFor`, `library.moveUp`, `library.moveDown`.
- Produces: checkbox `data-test="show-disabled"`; per-row `data-test="position-<id>"`; existing `up-<id>` / `down-<id>`, `update:order` emit and `ui.collections.order(collectionId, fullOrder)` call unchanged in shape.

- [ ] **Step 1: Write the failing tests**

In `CustomOrderList.spec.ts`:
- Change the mock to:

```ts
const { order, update } = vi.hoisted(() => ({ order: vi.fn(), update: vi.fn() }));
vi.mock("@/api/client", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/api/client")>()), ui: { collections: { order }, clips: { update } } }));
```

- In `beforeEach` add `localStorage.clear(); update.mockReset();`.
- Append inside the `describe`:

```ts
  const mixed = () => [makeClip({ id: "a" }), makeClip({ id: "b", enabled: false }), makeClip({ id: "c" }), makeClip({ id: "d" })];
  const positions = (wrapper: ReturnType<typeof mount>) => wrapper.findAll('[data-test^="position-"]').map((p) => p.text());

  it("numbers only enabled clips, in playback order", () => {
    const wrapper = mount(CustomOrderList, { props: { collectionId: "c", clips: mixed() } });
    expect(titles(wrapper)).toEqual(["a", "b", "c", "d"]);
    expect(positions(wrapper)).toEqual(["1", "—", "2", "3"]);
  });

  it("hides disabled clips, remembers it, and keeps their slot when reordering", async () => {
    const wrapper = mount(CustomOrderList, { props: { collectionId: "c", clips: mixed() } });
    await wrapper.get('[data-test="show-disabled"]').setValue(false);
    expect(titles(wrapper)).toEqual(["a", "c", "d"]);
    expect(localStorage.getItem("cinema-studio.order.showDisabled")).toBe("0");
    await wrapper.get('[data-test="up-d"]').trigger("click");
    await flushPromises();
    expect(order).toHaveBeenCalledWith("c", ["a", "b", "d", "c"]);
    expect(titles(wrapper)).toEqual(["a", "d", "c"]);
    const again = mount(CustomOrderList, { props: { collectionId: "c", clips: mixed() } });
    expect(titles(again)).toEqual(["a", "c", "d"]);
  });

  it("toggles a clip from its row", async () => {
    update.mockResolvedValue(makeClip({ id: "b" }));
    const wrapper = mount(CustomOrderList, { props: { collectionId: "c", clips: mixed() } });
    await wrapper.findAll("li")[1]!.get('[data-test="enabled-switch"]').trigger("click");
    await flushPromises();
    expect(update).toHaveBeenCalledWith("b", { enabled: true });
  });
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/components/CustomOrderList.spec.ts`
Expected: the three new tests FAIL; the four existing tests pass.

- [ ] **Step 3: Implement**

Replace `app/ui/src/components/CustomOrderList.vue` with:

```vue
<script setup lang="ts">
import { computed, ref, watch } from "vue"; import type { Clip } from "@/api/types"; import { ui, messageOf } from "@/api/client"; import EnabledSwitch from "@/components/EnabledSwitch.vue"; import { useClipEnabled } from "@/composables/useClipEnabled"; import { useToast } from "@/composables/useToast"; import { useI18n } from "@/i18n"; import { mergeVisibleOrder } from "@/lib/order"; import { readPref, writePref } from "@/lib/prefs";
const props = defineProps<{ collectionId: string; clips: Clip[] }>(); const emit = defineEmits<{ "update:order": [ids: string[]] }>(); const ids = ref(props.clips.map(c => c.id)); const { t } = useI18n(); const toast = useToast(); const clipEnabled = useClipEnabled(); let saving = false;
watch(() => props.clips, clips => { ids.value = clips.map(c => c.id); }, { deep: true });
const SHOW_KEY = "cinema-studio.order.showDisabled";
const showDisabled = ref(readPref(SHOW_KEY, ["1", "0"] as const, "1") === "1");
function setShowDisabled(value: boolean) { showDisabled.value = value; writePref(SHOW_KEY, value ? "1" : "0"); }
const byId = computed(() => new Map(props.clips.map(c => [c.id, c])));
// Only enabled clips play, so only they get a position; hidden ones keep their slot in `ids`.
const visible = computed(() => showDisabled.value ? ids.value : ids.value.filter(id => byId.value.get(id)?.enabled !== false));
const positions = computed(() => { const out = new Map<string, number>(); let n = 0; for (const id of ids.value) if (byId.value.get(id)?.enabled !== false) out.set(id, ++n); return out; });
// The new order is only shown once the integration accepted it; a failure leaves the list as it was.
async function persist(nextVisible: string[]) {
  if (saving) return;
  saving = true;
  const next = mergeVisibleOrder(ids.value, nextVisible);
  try { await ui.collections.order(props.collectionId, next); ids.value = next; emit('update:order', next); }
  catch (cause) { toast.push(messageOf(cause), "error"); }
  finally { saving = false; }
}
async function move(index: number, delta: number) { const target = index + delta; if (target < 0 || target >= visible.value.length) return; const next = [...visible.value]; [next[index], next[target]] = [next[target]!, next[index]!]; await persist(next); }
function drop(index: number, event: DragEvent) { const from = Number(event.dataTransfer?.getData('text/plain')); if (!Number.isInteger(from) || from === index) return; const next = [...visible.value]; const [moved] = next.splice(from, 1); next.splice(index, 0, moved!); void persist(next); }
function toggle(id: string) { const clip = byId.value.get(id); if (clip) void clipEnabled.toggle(clip); }
</script>
<template><div class="space-y-2"><label class="flex items-center gap-2 text-sm text-muted"><input data-test="show-disabled" type="checkbox" :checked="showDisabled" @change="setShowDisabled(($event.target as HTMLInputElement).checked)" />{{ t('order.showDisabled') }}</label><ol class="space-y-1"><li v-for="(id, index) in visible" :key="id" draggable="true" class="flex items-center gap-2 rounded-lg border border-line p-2" :class="{ 'opacity-60': byId.get(id)?.enabled === false }" @dragstart="e => e.dataTransfer?.setData('text/plain', String(index))" @dragover.prevent @drop="drop(index, $event)"><span :data-test="`position-${id}`" aria-label="Position" class="w-7 text-center text-muted">{{ positions.get(id) ?? '—' }}</span><span class="cursor-grab" aria-label="Drag handle">⠿</span><span class="min-w-0 flex-1 truncate">{{ byId.get(id)?.title ?? id }}</span><EnabledSwitch :enabled="byId.get(id)?.enabled !== false" :busy="clipEnabled.isPending(id)" :label="t('library.enabledFor', { title: byId.get(id)?.title ?? id })" @toggle="toggle(id)" /><button :data-test="`up-${id}`" class="btn" :aria-label="t('library.moveUp')" :disabled="index === 0" @click="move(index, -1)">↑</button><button :data-test="`down-${id}`" class="btn" :aria-label="t('library.moveDown')" :disabled="index === visible.length - 1" @click="move(index, 1)">↓</button></li></ol></div></template>
```

Note: `makeClip` titles default to the id in the factory, so `titles()` in the spec reads ids.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/components/CustomOrderList.spec.ts src/views/LibraryView.spec.ts && npx vue-tsc --noEmit`
Expected: PASS (old and new), no type errors.

- [ ] **Step 5: Commit**

```bash
git add app/ui/src/components/CustomOrderList.vue app/ui/src/components/CustomOrderList.spec.ts
git commit -m "feat(ui): custom order list shows playback positions and can hide disabled clips

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Release v0.1.3

**Files:**
- Modify: `app/config.yaml` (`version: 0.1.3`), `pyproject.toml` (`version = "0.1.3"`), `app/src/cinema_studio/__init__.py` (`__version__ = "0.1.3"`), `custom_components/cinema_studio/manifest.json` (`"version": "0.1.3"`), `tests/studio/test_app_package.py` (`startswith("## 0.1.3")`), `uv.lock` (refreshed by `uv run`), `app/CHANGELOG.md`.

- [ ] **Step 1: Bump versions**

```bash
cd /Users/jdavidoa91/Dev/hass-cinema-studio
sed -i '' 's/"version": "0.1.2"/"version": "0.1.3"/' custom_components/cinema_studio/manifest.json
sed -i '' 's/^version: 0.1.2$/version: 0.1.3/' app/config.yaml
sed -i '' 's/^version = "0.1.2"$/version = "0.1.3"/' pyproject.toml
sed -i '' 's/__version__ = "0.1.2"/__version__ = "0.1.3"/' app/src/cinema_studio/__init__.py
sed -i '' 's/startswith("## 0.1.2")/startswith("## 0.1.3")/' tests/studio/test_app_package.py
```

- [ ] **Step 2: CHANGELOG**

Insert at the top of `app/CHANGELOG.md`:

```markdown
## 0.1.3

- Library: switch between the grid and a compact list (title, collection, duration, content, loudness, status). The choice is remembered in this browser. Playing a clip in the list opens the video under its row.
- Enable or disable a clip in one click from the card, the list row or the custom order list, without deleting it. A new "Disabled" status filter lists them. Turning off a collection's last active clip asks first.
- Custom order list: positions count only the clips that will play, and disabled clips can be shown or hidden; hidden clips keep their place in the order.

```

- [ ] **Step 3: Full verification**

```bash
cd /Users/jdavidoa91/Dev/hass-cinema-studio/app/ui && npx vitest run && npm run build
cd /Users/jdavidoa91/Dev/hass-cinema-studio && uv run pytest -q
```

Expected: all UI tests pass, `vue-tsc` + vite build succeed, all Python tests pass. Note the `dist/assets/index-*.js` hash printed by the build.

- [ ] **Step 4: Commit**

```bash
git add app/CHANGELOG.md app/config.yaml app/src/cinema_studio/__init__.py custom_components/cinema_studio/manifest.json pyproject.toml tests/studio/test_app_package.py uv.lock
git commit -m "release: Cinema Studio 0.1.3 (Library list view, one-click enable/disable)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 5: Roll out (user already approved deploying this release)**

1. `git push origin main`.
2. `ha_manage_app(action="check_updates")` → expect Cinema Studio `0.1.2 → 0.1.3`.
3. `ha_manage_updates(action="install", entity_ids=["update.cinema_studio_update_2"], backup=True)`. A timeout is expected while Docker builds: do not retry; wait ~3 min and poll `update.cinema_studio_update_2` until `installed_version == "0.1.3"`.
4. Verify: `binary_sensor.cinema_studio_studio_connected` is `on` with `app_version: 0.1.3`; `ha_manage_app(slug="a5c73b0d_cinema_studio", path="/")` serves the same `index-*.js` hash as the local build; App log shows `Application startup complete.`; `sensor.cinema_studio_active_season` unchanged.
