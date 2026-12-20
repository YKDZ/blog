<script setup lang="ts">
import { watchDebounced } from "@vueuse/core";
import { useData } from "vike-vue/useData";
import {
  computed,
  markRaw,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  type Component,
} from "vue";

import BlogArticleFooter from "@/components/BlogArticleFooter.vue";
import BlogArticleHeader from "@/components/BlogArticleHeader.vue";
import BlogListItem from "@/components/BlogListItem.vue";
import { fromBase62, randomBase62, toBase62 } from "@/lib/babel/base62";
import { formatBookLocation } from "@/lib/babel/display";
import { createLibrary, type BookItem } from "@/lib/babel/library";
import { bookMetadata, type PostCardItem } from "@/lib/post";
import { bookTitle } from "@/lib/title";

import { headingIdFromText } from "../blog/@slug/plugins/headingId";
import type { Data } from "./+data.server";

const data = useData<Data>();
const library = createLibrary(data.charset, {
  minLength: data.minLength,
  maxLength: data.maxLength,
});

const PAGE_SIZE = 20;

// 书架号的四个值
const hexagonInput = ref("0");
const wallInput = ref("0");
const shelfInput = ref("0");
const volumeInput = ref("0");

const adjusterError = ref<string>();
let activeVersion = 0;
let lastHandledSignature: string | undefined;

const currentInputSignature = () =>
  `${hexagonInput.value}|${wallInput.value}|${shelfInput.value}|${volumeInput.value}|${queryInput.value}`;

const randomizeStart = () => {
  const hexagon = randomBase62(8);
  const wall = Math.floor(Math.random() * 4);
  const shelf = Math.floor(Math.random() * 5);
  const volume = Math.floor(Math.random() * 32);

  hexagonInput.value = hexagon;
  wallInput.value = String(wall);
  shelfInput.value = String(shelf);
  volumeInput.value = String(volume);
  lastHandledSignature = currentInputSignature();
};

const parseStartBookNumber = (): bigint => {
  const hexagon = hexagonInput.value.trim();

  return library.bookNumberFromLocation({
    hexagon,
    wall: Number(wallInput.value),
    shelfOnWall: Number(shelfInput.value),
    volume: Number(volumeInput.value),
  });
};

const startEnumeration = () => {
  const version = ++activeVersion;
  lastHandledSignature = currentInputSignature();
  adjusterError.value = undefined;
  browseError.value = undefined;
  mode.value = "browse";
  queryIterator = undefined;

  try {
    const start = parseStartBookNumber();
    books.value = [];
    cards.value = [];
    exhausted.value = false;
    void loadPage(start, false, version);
  } catch (error) {
    if (version === activeVersion) {
      adjusterError.value =
        error instanceof Error ? error.message : String(error);
      loading.value = false;
      loadingMore.value = false;
    }
  }
};

const mode = ref<"browse" | "query">("browse");
const books = ref<BookItem[]>([]);
const cards = ref<PostCardItem[]>([]);
const loading = ref(false);
const loadingMore = ref(false);
const exhausted = ref(false);
const browseError = ref<string>();
const queryInput = ref("");
let queryIterator: Generator<BookItem> | undefined;

const cardItem = (book: BookItem): PostCardItem => {
  const metadata = bookMetadata(book.text);

  return {
    title: metadata.title || "（空白）",
    href: "#babel",
    description: metadata.description,
    time: "? 年 ? 月 ? 日",
  };
};

const loadPage = async (from: bigint, append: boolean, version: number) => {
  const busy = append ? loadingMore : loading;
  busy.value = true;
  browseError.value = undefined;

  try {
    if (!append) {
      // 先让浏览器完成首帧绘制，书架列表再异步加载。
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    const collected: BookItem[] = [];
    const iterator = library.booksFrom(from);

    for (let i = 0; i < PAGE_SIZE; i++) {
      const { value, done } = iterator.next();

      if (done) {
        exhausted.value = true;
        break;
      }

      collected.push(value);

      if (collected.length % 5 === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0));

        if (version !== activeVersion) return;
      }
    }

    if (version !== activeVersion) return;

    if (collected.length < PAGE_SIZE) exhausted.value = true;

    const nextCards = collected.map(cardItem);

    if (version !== activeVersion) return;

    if (append) {
      books.value.push(...collected);
      cards.value.push(...nextCards);
    } else {
      books.value = collected;
      cards.value = nextCards;
    }
  } catch (error) {
    if (version === activeVersion) {
      browseError.value =
        error instanceof Error ? error.message : String(error);
    }
  } finally {
    if (version === activeVersion) busy.value = false;
  }
};

const loadQueryPage = async (append: boolean, version: number) => {
  if (!queryIterator) return;

  const busy = append ? loadingMore : loading;
  busy.value = true;
  browseError.value = undefined;

  try {
    const collected: BookItem[] = [];

    for (let i = 0; i < PAGE_SIZE; i++) {
      const { value, done } = queryIterator.next();

      if (done) {
        exhausted.value = true;
        break;
      }

      collected.push(value);

      if (collected.length % 5 === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0));

        if (version !== activeVersion) return;
      }
    }

    if (version !== activeVersion) return;

    if (collected.length < PAGE_SIZE) exhausted.value = true;

    const nextCards = collected.map(cardItem);

    if (version !== activeVersion) return;

    if (append) {
      books.value.push(...collected);
      cards.value.push(...nextCards);
    } else {
      books.value = collected;
      cards.value = nextCards;
    }
  } catch (error) {
    if (version === activeVersion) {
      browseError.value =
        error instanceof Error ? error.message : String(error);
    }
  } finally {
    if (version === activeVersion) busy.value = false;
  }
};

const runQuery = () => {
  const version = ++activeVersion;
  lastHandledSignature = currentInputSignature();
  const pattern = queryInput.value;
  adjusterError.value = undefined;
  browseError.value = undefined;

  if (pattern.length === 0) {
    browseError.value = "请输入要查询的子串";
    return;
  }

  mode.value = "query";
  books.value = [];
  cards.value = [];
  exhausted.value = false;

  try {
    const patternLength = Array.from(pattern).length;

    if (patternLength > data.maxLength) {
      throw new RangeError(
        `子串长度 ${patternLength} 超过图书馆最大长度 ${data.maxLength}`,
      );
    }

    const startLength = Math.max(patternLength, data.minLength);
    const windowSize = Math.min(data.maxLength, startLength + 20);

    queryIterator = library.booksContaining(pattern, {
      maxLength: windowSize,
    });
    void loadQueryPage(false, version);
  } catch (error) {
    if (version === activeVersion) {
      browseError.value =
        error instanceof Error ? error.message : String(error);
      loading.value = false;
      loadingMore.value = false;
    }
  }
};

const loadMore = () => {
  if (loadingMore.value) return;

  if (mode.value === "query") {
    if (!queryIterator) return;

    void loadQueryPage(true, activeVersion);
    return;
  }

  const last = books.value.at(-1);

  if (!last) return;

  void loadPage(last.bookNumber + 1n, true, activeVersion);
};

const onSubmitShelf = () => {
  queryInput.value = "";
  startEnumeration();
};

const onSubmitQuery = () => {
  runQuery();
};

watchDebounced(
  [hexagonInput, wallInput, shelfInput, volumeInput, queryInput],
  (
    [hexagon, wall, shelf, volume, query],
    [oldHexagon, oldWall, oldShelf, oldVolume, oldQuery],
  ) => {
    if (currentInputSignature() === lastHandledSignature) return;

    const locationChanged =
      hexagon !== oldHexagon ||
      wall !== oldWall ||
      shelf !== oldShelf ||
      volume !== oldVolume;
    const queryChanged = query !== oldQuery;

    if (query.trim().length > 0) {
      if (queryChanged) runQuery();
    } else if (queryChanged || locationChanged) {
      startEnumeration();
    }
  },
  { debounce: 250, maxWait: 1000 },
);

const onCardClick = (event: MouseEvent, book: BookItem) => {
  event.preventDefault();
  openBook(book);
};

// 阅读界面
const view = ref<"browse" | "read">("browse");
const currentBook = ref<BookItem>();
const currentBookTitle = ref("（空书）");
const rawMarkdownHref = ref<string>();
const readerHtml = ref("");
const readerRendering = ref(false);
const readerError = ref<string>();
const readerComponent = shallowRef<Component>();
let previousRawUrl: string | undefined;
let readerVersion = 0;

const currentTitleId = computed(() =>
  headingIdFromText(currentBookTitle.value),
);

const currentBookMeta = computed(() => {
  return currentBook.value ? "? 年 ? 月 ? 日" : "";
});

const currentShelfLabel = computed(() => {
  if (!currentBook.value) return "";

  const location = library.bookLocation(currentBook.value.bookNumber);

  return formatBookLocation(
    {
      hexagon: toBase62(location.hexagon),
      wall: location.wall,
      shelfOnWall: location.shelfOnWall,
      volume: location.volume,
    },
    { truncateHexagon: true },
  );
});

const currentModifiedAt = computed(() =>
  currentBook.value ? "修改于 ? 年 ? 月 ? 日" : undefined,
);

const revokePreviousRawUrl = () => {
  if (!previousRawUrl) return;

  URL.revokeObjectURL(previousRawUrl);
  previousRawUrl = undefined;
};

const showBook = async (book: BookItem) => {
  if (
    currentBook.value?.bookNumber === book.bookNumber &&
    view.value === "read"
  ) {
    return;
  }

  const version = ++readerVersion;
  currentBook.value = book;
  currentBookTitle.value = bookTitle(book.text) || "（空书）";
  view.value = "read";
  window.scrollTo(0, 0);
  readerHtml.value = "";
  readerError.value = undefined;
  readerRendering.value = true;

  revokePreviousRawUrl();

  previousRawUrl = URL.createObjectURL(
    new Blob([book.text], { type: "text/markdown;charset=utf-8" }),
  );
  rawMarkdownHref.value = previousRawUrl;

  try {
    const [{ default: BlogRenderer }, { renderMarkdown }] = await Promise.all([
      import("../blog/@slug/BlogRenderer.vue"),
      import("@/lib/markdownClient"),
    ]);
    const html = await renderMarkdown(book.text, {
      removeFirstHeading: true,
    });

    if (version !== readerVersion) return;

    readerComponent.value = markRaw(BlogRenderer);
    readerHtml.value = html;
  } catch (error) {
    if (version !== readerVersion) return;

    readerError.value = error instanceof Error ? error.message : String(error);
  } finally {
    if (version === readerVersion) readerRendering.value = false;
  }
};

const openBook = (book: BookItem) => {
  const code = toBase62(book.bookNumber);
  const target = `#/book/${code}`;

  if (window.location.hash === target) {
    void showBook(book);
  } else {
    window.location.hash = `/book/${code}`;
  }
};

const navigateFromHash = () => {
  const match = /^#\/book\/([0-9A-Za-z]+)$/.exec(window.location.hash);

  if (match) {
    try {
      const bookNumber = fromBase62(match[1]!);
      const text = library.bookNumberToText(bookNumber);

      void showBook({ bookNumber, text });
    } catch {
      readerVersion += 1;
      readerRendering.value = false;
      view.value = "browse";
      startEnumeration();
    }

    return;
  }

  readerVersion += 1;
  readerRendering.value = false;
  view.value = "browse";
  startEnumeration();
};

onMounted(() => {
  randomizeStart();
  window.addEventListener("hashchange", navigateFromHash);
  navigateFromHash();
});

onBeforeUnmount(() => {
  activeVersion += 1;
  readerVersion += 1;
  revokePreviousRawUrl();
  window.removeEventListener("hashchange", navigateFromHash);
});
</script>

<template>
  <section v-if="view === 'browse'" class="space-y-8">
    <header class="space-y-3">
      <h1 class="text-3xl leading-snug font-semibold tracking-normal">
        <a
          href="https://libraryofbabel.info/"
          hreflang="en"
          rel="noopener noreferrer"
          target="_blank"
          aria-label="前往原版巴别图书馆"
        >
          图书馆
        </a>
      </h1>
    </header>

    <article
      class="border border-(--page-border-soft) bg-(--page-surface) px-5 py-4 sm:px-6"
    >
      <form
        toolname="browse_babel_shelf"
        tooldescription="按巴别图书馆的房间号（base62）、墙（0-3）、层（0-4）和卷（0-31）坐标跳转到指定书架浏览书籍列表。"
        toolautosubmit
        @submit.prevent="onSubmitShelf"
      >
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label class="space-y-1 text-xs text-(--page-fg-muted)">
            <span>房间（base62）</span>
            <input
              v-model="hexagonInput"
              name="hexagon"
              type="text"
              required
              toolparamdescription="base62 编码的六边形房间号（仅允许 0-9、A-Z、a-z，例如 0）。"
              class="w-full border border-(--page-border-soft) bg-(--page-bg) px-3 py-2 font-mono text-sm text-(--page-fg) outline-none focus:border-(--page-border)"
            />
          </label>
          <label class="space-y-1 text-xs text-(--page-fg-muted)">
            <span>墙（0–3）</span>
            <input
              v-model="wallInput"
              name="wall"
              type="number"
              min="0"
              max="3"
              required
              toolparamdescription="房间内的墙号，取值范围 0 到 3 的整数。"
              class="w-full border border-(--page-border-soft) bg-(--page-bg) px-3 py-2 font-mono text-sm text-(--page-fg) outline-none focus:border-(--page-border)"
            />
          </label>
          <label class="space-y-1 text-xs text-(--page-fg-muted)">
            <span>层（0–4）</span>
            <input
              v-model="shelfInput"
              name="shelf"
              type="number"
              min="0"
              max="4"
              required
              toolparamdescription="墙上的书架层号，取值范围 0 到 4 的整数。"
              class="w-full border border-(--page-border-soft) bg-(--page-bg) px-3 py-2 font-mono text-sm text-(--page-fg) outline-none focus:border-(--page-border)"
            />
          </label>
          <label class="space-y-1 text-xs text-(--page-fg-muted)">
            <span>卷（0–31）</span>
            <input
              v-model="volumeInput"
              name="volume"
              type="number"
              min="0"
              max="31"
              required
              toolparamdescription="书架上的卷号，取值范围 0 到 31 的整数。"
              class="w-full border border-(--page-border-soft) bg-(--page-bg) px-3 py-2 font-mono text-sm text-(--page-fg) outline-none focus:border-(--page-border)"
            />
          </label>
        </div>
        <div class="mt-4 flex items-center gap-3">
          <button
            type="submit"
            class="border border-(--page-border-soft) bg-(--page-bg) px-4 py-2 text-sm transition-colors hover:border-(--page-border-hover)"
          >
            去这里
          </button>
          <p v-if="adjusterError" class="text-xs text-red-600">
            {{ adjusterError }}
          </p>
        </div>
      </form>
      <div
        class="my-4 flex items-center gap-3 text-xs text-(--page-fg-muted)"
        aria-hidden="true"
      >
        <span class="h-px flex-1 bg-(--page-border-soft)"></span>
        <span>或</span>
        <span class="h-px flex-1 bg-(--page-border-soft)"></span>
      </div>
      <form
        toolname="search_babel_books"
        tooldescription="在巴别图书馆中检索包含指定文本子串的馆藏书籍列表。"
        toolautosubmit
        class="flex items-center gap-3"
        @submit.prevent="onSubmitQuery"
      >
        <input
          v-model="queryInput"
          name="query"
          type="text"
          required
          aria-label="要查询的书籍内容"
          toolparamdescription="要在巴别图书馆书籍正文中查找的文本子串。"
          class="min-w-0 flex-1 border border-(--page-border-soft) bg-(--page-bg) px-3 py-2 font-mono text-sm text-(--page-fg) outline-none focus:border-(--page-border)"
          placeholder="输入要查询的书籍内容"
        />
        <button
          type="submit"
          class="shrink-0 border border-(--page-border-soft) bg-(--page-bg) px-4 py-2 text-sm transition-colors hover:border-(--page-border-hover)"
        >
          检索
        </button>
      </form>
    </article>

    <article class="space-y-4">
      <h2 class="text-lg font-semibold">
        {{ mode === "query" ? `包含 “${queryInput}” 的书` : "书架上的书" }}
      </h2>
      <p v-if="loading" class="text-sm text-(--page-fg-muted)">探索中...</p>
      <template v-else>
        <div class="space-y-4">
          <BlogListItem
            v-for="(book, index) in books"
            :key="book.bookNumber.toString()"
            :item="cards[index]!"
            @click="onCardClick($event, book)"
          />
        </div>
        <p v-if="browseError" class="text-xs text-red-600">
          {{ browseError }}
        </p>
        <div class="flex justify-center pt-2">
          <button
            v-if="!exhausted"
            type="button"
            class="border border-(--page-border-soft) bg-(--page-bg) px-4 py-2 text-sm transition-colors hover:border-(--page-border-hover)"
            :disabled="loadingMore"
            @click="loadMore"
          >
            {{ loadingMore ? "探索中..." : `探索更多` }}
          </button>
          <p v-else class="text-xs text-(--page-fg-muted)">
            已到尽头，共找到了 {{ books.length }} 本书
          </p>
        </div>
      </template>
    </article>
  </section>

  <section v-else class="space-y-6">
    <article class="md:pb-[50vh]">
      <BlogArticleHeader
        :title="currentBookTitle"
        :title-id="currentTitleId"
        :time-label="currentBookMeta"
      />
      <p v-if="readerRendering" class="text-sm text-(--page-fg-muted)">
        渲染中...
      </p>
      <p v-else-if="readerError" class="text-xs text-red-600">
        {{ readerError }}
      </p>
      <component
        :is="readerComponent"
        v-else
        :current-slug="'babel'"
        :current-title="currentBookTitle"
        :html="readerHtml"
      />
      <BlogArticleFooter
        v-if="currentBook"
        :aria-title="currentBookTitle"
        :markdown-href="rawMarkdownHref ?? ''"
        :modified-at="currentModifiedAt"
        :shelf-label="currentShelfLabel"
        markdown-target="_blank"
      />
    </article>
  </section>
</template>
