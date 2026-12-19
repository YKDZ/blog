import vikeVue from "vike-vue/config";
import type { Config } from "vike/types";

import { SITE_DESCRIPTION, SITE_LANGUAGE, SITE_NAME } from "../site";

export default {
  lang: SITE_LANGUAGE,
  title: SITE_NAME,
  description: SITE_DESCRIPTION,
  trailingSlash: true,

  prerender: true,
  extends: [vikeVue],
} satisfies Config;
