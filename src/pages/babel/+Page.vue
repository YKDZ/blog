<script setup lang="ts">
import { watchDebounced } from "@vueuse/core";
import { useData } from "vike-vue/useData";
import { navigate } from "vike/client/router";
import {
  computed,
  markRaw,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  type Component,
} from "vue";

import BlogArticleFooter from "@/components/BlogArticleFooter.vue";
import BlogArticleHeader from "@/components/BlogArticleHeader.vue";
import BlogListItem from "@/components/BlogListItem.vue";
import { fromBase62, toBase62 } from "@/lib/babel/base62";
import { formatBookLocation } from "@/lib/babel/display";
import {
  babelTextFingerprint,
  standardLibrary,
  type BookItem,
} from "@/lib/babel/library";
import { bookMetadata, formatBlogDate, type PostCardItem } from "@/lib/post";
import { bookTitle } from "@/lib/title";

import { headingIdFromText } from "../blog/@slug/plugins/headingId";
import type { Data, KnownBabelBlog } from "./+data.server";

const { knownBlogs } = useData<Data>();
const library = standardLibrary();

const knownLengths = new Set(knownBlogs.map((item) => item.utf16Length));
const knownBlogByKey = new Map(
  knownBlogs.map((item) => [`${item.utf16Length}:${item.fingerprint}`, item]),
);

const matchKnownBlog = (text: string): KnownBabelBlog | undefined => {
  if (!knownLengths.has(text.length)) return undefined;

  return knownBlogByKey.get(`${text.length}:${babelTextFingerprint(text)}`);
};

const PAGE_SIZE = 20;
const DEFAULT_BROWSE_LENGTH = 1000;
const EMPTY_BOOK_TITLE = "（空白）";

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
  const randomText = Array.from(
    { length: DEFAULT_BROWSE_LENGTH },
    () => library.charset[Math.floor(Math.random() * library.size)]!,
  ).join("");
  const location = library.bookLocation(library.textToBookNumber(randomText));

  hexagonInput.value = toBase62(location.hexagon);
  wallInput.value = String(location.wall);
  shelfInput.value = String(location.shelfOnWall);
  volumeInput.value = String(location.volume);
  lastHandledSignature = currentInputSignature();
};

const parseStartBookNumber = (): bigint => {
  return library.bookNumberFromLocation({
    hexagon: fromBase62(hexagonInput.value.trim()),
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
    void loadFromIterator(library.booksFrom(start), false, version);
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
const browseError = ref<string>();
const queryInput = ref("");
let queryIterator: Generator<BookItem> | undefined;

const cardItem = (book: BookItem): PostCardItem => {
  const metadata = bookMetadata(book.text);
  const matchedBlog = matchKnownBlog(book.text);

  return {
    title: metadata.title || EMPTY_BOOK_TITLE,
    href: matchedBlog
      ? `/blog/${matchedBlog.slug}/`
      : `/babel/?book=${toBase62(book.bookNumber)}`,
    description: metadata.description,
    time: matchedBlog ? formatBlogDate(matchedBlog.time) : "? 年 ? 月 ? 日",
  };
};

const loadFromIterator = async (
  iterator: Generator<BookItem>,
  append: boolean,
  version: number,
) => {
  const busy = append ? loadingMore : loading;
  busy.value = true;
  browseError.value = undefined;

  try {
    if (!append) {
      // 先让浏览器完成首帧绘制，书籍列表再异步加载。
      await new Promise((resolve) => setTimeout(resolve, 0));

      if (version !== activeVersion) return;
    }

    const collected: BookItem[] = [];

    for (let i = 0; i < PAGE_SIZE; i++) {
      const { value, done } = iterator.next();

      if (done) break;

      collected.push(value);

      if (collected.length % 5 === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0));

        if (version !== activeVersion) return;
      }
    }

    if (version !== activeVersion) return;

    const nextCards = collected.map(cardItem);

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
  const pattern = queryInput.value.replace(/\r\n?/g, "\n");
  adjusterError.value = undefined;
  browseError.value = undefined;
  queryIterator = undefined;

  if (pattern.length === 0) {
    browseError.value = "请输入要查询的子串";
    return;
  }

  mode.value = "query";
  books.value = [];
  cards.value = [];

  try {
    queryIterator = library.booksContaining(pattern);
    void loadFromIterator(queryIterator, false, version);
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

    void loadFromIterator(queryIterator, true, activeVersion);
    return;
  }

  const last = books.value.at(-1);

  if (!last) return;

  void loadFromIterator(
    library.booksFrom(last.bookNumber + 1n),
    true,
    activeVersion,
  );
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

    if (query.length > 0) {
      if (queryChanged) runQuery();
    } else if (queryChanged || locationChanged) {
      startEnumeration();
    }
  },
  { debounce: 250, maxWait: 1000 },
);

const onCardClick = (event: MouseEvent, book: BookItem) => {
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return;
  }

  if (matchKnownBlog(book.text)) {
    return;
  }

  event.preventDefault();
  openBook(book);
};

// 阅读界面
const view = ref<"browse" | "read">("browse");
const currentBook = ref<BookItem>();
const currentBookTitle = ref(EMPTY_BOOK_TITLE);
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

const currentShelfLabel = computed(() =>
  currentBook.value
    ? formatBookLocation(library.bookLocation(currentBook.value.bookNumber))
    : "",
);

const currentModifiedAt = computed(() =>
  currentBook.value ? "修改于 ? 年 ? 月 ? 日" : undefined,
);

const revokePreviousRawUrl = () => {
  if (!previousRawUrl) return;

  URL.revokeObjectURL(previousRawUrl);
  previousRawUrl = undefined;
};

const scrollToCurrentHash = () => {
  if (!window.location.hash) return;

  let id = window.location.hash.slice(1);

  try {
    id = decodeURIComponent(id);
  } catch {
    // 保留原始 hash
  }

  if (!id) return;

  document.getElementById(id)?.scrollIntoView();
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
  currentBookTitle.value = bookTitle(book.text) || EMPTY_BOOK_TITLE;
  view.value = "read";
  if (!window.location.hash) window.scrollTo(0, 0);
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
    if (version === readerVersion) {
      readerRendering.value = false;
      await nextTick();
      scrollToCurrentHash();
    }
  }
};

const openBook = (book: BookItem) => {
  const matchedBlog = matchKnownBlog(book.text);

  if (matchedBlog) {
    void navigate(`/blog/${matchedBlog.slug}/`);
    return;
  }

  const code = toBase62(book.bookNumber);
  const currentCode = new URLSearchParams(window.location.search).get("book");

  if (window.location.pathname !== "/babel/" || currentCode !== code) {
    history.pushState(null, "", `/babel/?book=${code}`);
  }

  void showBook(book);
};

const readBookCodeFromLocation = (): string | undefined => {
  const params = new URLSearchParams(window.location.search);
  const queryCode = params.get("book");

  if (queryCode !== null) return queryCode;

  const legacyMatch = /^#\/book\/([0-9A-Za-z]+)$/.exec(window.location.hash);

  if (legacyMatch?.[1]) {
    history.replaceState(null, "", `/babel/?book=${legacyMatch[1]}`);
    return legacyMatch[1];
  }

  return undefined;
};

const returnToBrowse = () => {
  readerVersion += 1;
  readerRendering.value = false;
  view.value = "browse";

  if (books.value.length === 0 && !loading.value) {
    startEnumeration();
  }
};

const navigateFromLocation = () => {
  const code = readBookCodeFromLocation();

  if (code === undefined) {
    returnToBrowse();
    return;
  }

  try {
    const bookNumber = fromBase62(code);

    if (currentBook.value?.bookNumber === bookNumber && view.value === "read") {
      return;
    }

    const text = library.bookNumberToText(bookNumber);
    const matchedBlog = matchKnownBlog(text);

    if (matchedBlog) {
      void navigate(`/blog/${matchedBlog.slug}/`, {
        overwriteLastHistoryEntry: true,
      });
      return;
    }

    void showBook({ bookNumber, text });
  } catch {
    if (window.location.search) {
      history.replaceState(null, "", "/babel/");
    }

    returnToBrowse();
  }
};

onMounted(() => {
  randomizeStart();
  window.addEventListener("popstate", navigateFromLocation);
  window.addEventListener("babel:navigate", navigateFromLocation);
  navigateFromLocation();
});

onBeforeUnmount(() => {
  activeVersion += 1;
  readerVersion += 1;
  revokePreviousRawUrl();
  window.removeEventListener("popstate", navigateFromLocation);
  window.removeEventListener("babel:navigate", navigateFromLocation);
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
        @submit.prevent="onSubmitQuery"
      >
        <textarea
          v-model="queryInput"
          name="query"
          rows="3"
          required
          aria-label="要查询的书籍内容"
          toolparamdescription="要在巴别图书馆书籍正文中查找的文本子串（可包含换行）。"
          class="block w-full resize-y border border-(--page-border-soft) bg-(--page-bg) px-3 py-2 font-mono text-sm text-(--page-fg) outline-none focus:border-(--page-border)"
          placeholder="输入要查询的书籍内容"
          @keydown.ctrl.enter.exact.prevent="onSubmitQuery"
          @keydown.meta.enter.exact.prevent="onSubmitQuery"
        ></textarea>
        <div class="mt-4 flex items-center gap-3">
          <button
            type="submit"
            class="border border-(--page-border-soft) bg-(--page-bg) px-4 py-2 text-sm transition-colors hover:border-(--page-border-hover)"
          >
            检索
          </button>
        </div>
      </form>
    </article>

    <article class="space-y-4">
      <h2 class="text-lg font-semibold">书架上的书</h2>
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
        <div v-if="books.length > 0" class="flex justify-center pt-2">
          <button
            type="button"
            class="border border-(--page-border-soft) bg-(--page-bg) px-4 py-2 text-sm transition-colors hover:border-(--page-border-hover)"
            :disabled="loadingMore"
            @click="loadMore"
          >
            {{ loadingMore ? "探索中..." : "探索更多" }}
          </button>
        </div>
      </template>
    </article>
  </section>

  <article v-else class="md:pb-[50vh]">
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
</template>
