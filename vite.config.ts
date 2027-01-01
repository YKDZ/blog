import { resolve } from "node:path";

import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import vike from "vike/plugin";
import { defineConfig } from "vite";

import { blogImagesPlugin } from "./src/vite-plugins/blogImages.ts";
import { siteMetadataPlugin } from "./src/vite-plugins/siteMetadata.ts";
import { textCharsetPlugin } from "./src/vite-plugins/textCharset.ts";

const fontAssetPattern = /\.(?:woff2?|ttf|otf)$/i;

export default defineConfig({
  build: {
    assetsInlineLimit: (filePath) => {
      if (fontAssetPattern.test(filePath)) return false;
      return undefined;
    },
  },
  resolve: {
    alias: {
      "@": resolve("src"),
    },
  },
  plugins: [
    textCharsetPlugin(),
    blogImagesPlugin(),
    siteMetadataPlugin(),
    vike(),
    vue(),
    tailwindcss(),
  ],
});
