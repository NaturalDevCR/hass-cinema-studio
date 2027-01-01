import { ref } from "vue";
import { ui } from "@/api/client";
import type { HassCastScreen } from "@/api/types";

/** HassCast screens known to Home Assistant. A failed lookup never blocks the other players. */
export function useHassCastScreens() {
  const screens = ref<HassCastScreen[]>([]);
  const failed = ref(false);
  async function load(): Promise<void> {
    try {
      screens.value = await ui.hasscast.screens();
      failed.value = false;
    } catch {
      screens.value = [];
      failed.value = true;
    }
  }
  return { screens, failed, load };
}
