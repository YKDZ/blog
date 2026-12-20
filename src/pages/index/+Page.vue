<script setup lang="ts">
import { useData } from "vike-vue/useData";
import { computed } from "vue";

import BlogListItem from "@/components/BlogListItem.vue";
import { formatBlogDate, type PostCardItem } from "@/lib/post";

import type { BlogListItem as BlogListItemData } from "../blog/@slug/types";

const { blogs } = useData<{ blogs: BlogListItemData[] }>();

const items = computed<PostCardItem[]>(() =>
  blogs.map((blog) => ({
    title: blog.title,
    href: `/blog/${blog.slug}/`,
    description: blog.description,
    time: formatBlogDate(blog.time),
  })),
);
</script>

<template>
  <section class="space-y-5">
    <div class="space-y-4">
      <BlogListItem v-for="item in items" :key="item.href" :item="item" />
    </div>
  </section>
</template>
