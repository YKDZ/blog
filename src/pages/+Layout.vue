<script setup lang="ts">
// oxlint-disable-next-line import/no-unassigned-import
import "@/assets/style.css";
import { onBeforeUnmount, onMounted, ref } from "vue";

import { SITE_DISPLAY_NAME, SITE_DISPLAY_NAME_EMPHASIS } from "@/site";

type ThemeMode = "light" | "dark" | "auto";

const themeModes = [
  { label: "浅", value: "light" },
  { label: "深", value: "dark" },
  { label: "自", value: "auto" },
] as const satisfies ReadonlyArray<{
  label: string;
  value: ThemeMode;
}>;
const displayNameCharacters = Array.from(SITE_DISPLAY_NAME);

const storageKey = "blog-theme";
const mode = ref<ThemeMode>("auto");
const mounted = ref(false);

let mediaQuery: MediaQueryList | undefined;

const applyTheme = (nextMode: ThemeMode) => {
  const prefersDark = mediaQuery?.matches ?? false;
  const theme =
    nextMode === "dark" || (nextMode === "auto" && prefersDark)
      ? "dark"
      : "light";

  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.themeMode = nextMode;
  document.documentElement.style.colorScheme = theme;
};

const readStoredMode = (): string | null => {
  try {
    return localStorage.getItem(storageKey);
  } catch {
    return null;
  }
};

const writeStoredMode = (nextMode: ThemeMode) => {
  try {
    localStorage.setItem(storageKey, nextMode);
  } catch {
    // 禁用存储环境下回退为仅在当前会话生效
  }
};

const setMode = (nextMode: ThemeMode) => {
  mode.value = nextMode;
  writeStoredMode(nextMode);
  applyTheme(nextMode);
};

const onSystemThemeChange = () => {
  if (mode.value === "auto") applyTheme("auto");
};

const openBabel = (event: MouseEvent) => {
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return;
  }

  // 在图书馆阅读页点击顶栏图标时直接清除 ?book= 与 hash，回到书架/检索列表。
  if (
    window.location.pathname === "/babel/" &&
    (window.location.search || window.location.hash)
  ) {
    event.preventDefault();
    history.pushState(null, "", "/babel/");
    window.dispatchEvent(new CustomEvent("babel:navigate"));
  }
};

onMounted(() => {
  mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

  const storedMode = readStoredMode();
  if (
    storedMode === "light" ||
    storedMode === "dark" ||
    storedMode === "auto"
  ) {
    mode.value = storedMode;
  } else {
    mode.value =
      document.documentElement.dataset.themeMode === "light" ||
      document.documentElement.dataset.themeMode === "dark"
        ? document.documentElement.dataset.themeMode
        : "auto";
  }

  applyTheme(mode.value);
  mounted.value = true;
  mediaQuery.addEventListener("change", onSystemThemeChange);
});

onBeforeUnmount(() => {
  mediaQuery?.removeEventListener("change", onSystemThemeChange);
});
</script>

<template>
  <div class="min-h-screen bg-(--page-bg) text-(--page-fg)">
    <header class="sticky top-0 z-10 h-(--site-header-height) bg-(--page-bg)">
      <div
        class="mx-auto flex h-full max-w-3xl items-center justify-between px-5"
      >
        <a
          href="/"
          class="inline-flex h-full items-center font-semibold tracking-normal text-(--page-fg)"
        >
          <span
            v-for="(character, index) in displayNameCharacters"
            :key="`${character}-${index}`"
            class="inline-flex w-[1.08em] items-center justify-center leading-none"
            :class="
              character === SITE_DISPLAY_NAME_EMPHASIS ? 'text-lg' : 'text-sm'
            "
          >
            {{ character }}
          </span>
        </a>
        <div class="flex items-center justify-between gap-3">
          <a
            href="/babel/"
            aria-label="图书馆"
            title="图书馆"
            class="inline-flex h-7 w-7 items-center justify-center border border-(--page-border-soft) bg-(--page-surface) transition-colors duration-200 hover:border-(--page-border-hover) focus-visible:border-(--page-border-hover)"
            @click="openBabel"
          >
            <span class="icon-[mdi--bookshelf]"></span>
          </a>
          <div class="flex bg-(--page-surface)" data-theme-picker>
            <button
              v-for="themeMode in themeModes"
              :key="themeMode.value"
              type="button"
              class="theme-option -ml-px h-7 min-w-7 border border-(--page-border-soft) px-2 text-xs transition-colors duration-200 first:ml-0 hover:relative hover:z-10 hover:border-(--page-border-hover) focus-visible:relative focus-visible:z-10 focus-visible:border-(--page-border-hover)"
              :data-theme-option="themeMode.value"
              :aria-pressed="mounted ? mode === themeMode.value : undefined"
              @click="setMode(themeMode.value)"
            >
              {{ themeMode.label }}
            </button>
          </div>
        </div>
      </div>
    </header>
    <main class="mx-auto w-full max-w-3xl px-5 py-8 sm:py-10">
      <slot />
    </main>
  </div>
</template>
