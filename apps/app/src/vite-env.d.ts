/// <reference types="vite/client" />

declare const __PULT_DEV_WS_BROWSER_HOST_PORT__: number | undefined;
declare const __PULT_DEV_APP_BROWSER_HOST_PORT__: number | undefined;

declare module "virtual:pult-plugin-zod" {
  export * from "zod";
  export { default } from "zod";
}
