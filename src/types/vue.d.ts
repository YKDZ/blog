import type { Component } from "vue";

declare module "*.vue" {
  const content: Component;
  export default content;
}

declare module "vue" {
  interface FormHTMLAttributes {
    toolname?: string;
    tooldescription?: string;
    toolautosubmit?: boolean | "";
  }

  interface InputHTMLAttributes {
    toolparamdescription?: string;
    toolparamtitle?: string;
  }

  interface SelectHTMLAttributes {
    toolparamdescription?: string;
    toolparamtitle?: string;
  }

  interface TextareaHTMLAttributes {
    toolparamdescription?: string;
    toolparamtitle?: string;
  }
}
