/* =============================================================================
   RBLIBRARY, FRONT END
   -----------------------------------------------------------------------------
   The front-end half of RBLibrary: the shared look and behavior every Railblade
   app builds on. Apps import it as a package named "rblibrary", pinned to a
   version tag on GitHub (see README.md).

   It ships as TypeScript source, not compiled JavaScript. Each app's own
   bundler (Vite) and type checker compile it with the app, so there is no
   build step here and no built files to keep in step with the source.

   Pieces move across from Swiss RB Knife one at a time and are exported from
   here. So far: the themes (docs/themes.md), the base controls
   (docs/controls.md), and the overlays: modals, toasts and the (i) bubble
   and window (docs/overlays.md).
   ========================================================================== */

export { THEME_VARIABLES, BASE_THEME_ID, type ThemeVariable } from "./themes.ts";
export { SCROLLBAR_AREAS, setScrollbars, type ScrollbarArea } from "./scrollbars.ts";
export { isTextEntry } from "./text-entry.ts";
export {
  Modal,
  ModalTabs,
  setGlobalModalOpenHook,
  addModalCloseHook,
  type ModalOptions,
  type ModalTabsOptions,
  type ModalTabsController,
} from "./modal.ts";
export {
  flash,
  setupToasts,
  MAX_TOASTS,
  DEFAULT_TOAST_MS,
  TOAST_RETURN_MS,
  type ToastKind,
  type ToastOptions,
} from "./toast.ts";
export {
  INFO_BUTTON_CLASS,
  INFO_BUTTON_NAME,
  installInfoBubbles,
  infoBubbleButton,
  toggleInfoTooltip,
  closeInfoTooltip,
  labelInfoButton,
} from "./info-tooltip.ts";
export { installInfoModals, openInfoModal } from "./info-modal.ts";
export { VISUALLY_HIDDEN, isShown, tabbables } from "./a11y.ts";

/** This copy's version. Kept equal to package.json and rust/Cargo.toml by
 *  tests/version.test.mjs, so an app can say which RBLibrary it was built on. */
export const RBLIBRARY_VERSION = "0.5.0";
