<script setup lang="ts">
function initializeBabelBookView() {
  try {
    const book = new URLSearchParams(window.location.search).get("book");

    if (book || /^#\/book\/[0-9A-Za-z]+$/.test(window.location.hash)) {
      document.documentElement.dataset.babelBook = "1";
    }
  } catch {
    // 解析异常时保持默认书架视图
  }
}

const babelViewScript = `(${initializeBabelBookView.toString()})();`;
</script>

<template>
  <script v-html="babelViewScript"></script>
</template>
