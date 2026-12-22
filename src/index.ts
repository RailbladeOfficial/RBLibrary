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
   (docs/controls.md), the overlays: modals, toasts and the (i) bubble
   and window (docs/overlays.md), and the menus: right-click and drop-down
   menus, the text-field menu, and the global rows with their editor
   (docs/menus.md), sound: the cues, the packs and the pickers
   (docs/sound.md), the settings file's load and save (docs/settings.md),
   the window: the title bar, the close confirmation and the window's
   size memory (docs/window.md), and About: What's New, the doc windows, the
   license agreement and the new-version check (docs/about.md), and the
   theme engine: Choose Theme, Random, Cycle, Holiday Overrides, custom
   themes and their editor, and the theme animations (docs/themes.md), and
   the sidebar: the tool list, Home's cards, Customize Home/Sidebar, back and
   forward, where the app opens, and the F11 view modes (docs/sidebar.md),
   and the data folder's safety net: the version-stamp check, the snapshot
   lists and the Data tab's export and import (docs/data.md).
   ========================================================================== */

export {
  THEME_VARIABLES,
  BASE_THEME_ID,
  DEFAULT_THEME_ID,
  THEME_SENTINELS,
  THEME_GROUPS,
  ANIMATED_THEMES,
  migrateThemeId,
  resolveThemeId,
  isKnownBuiltinTheme,
  builtinThemeLabel,
  holidayThemeIds,
  type ThemeVariable,
  type ThemeGroup,
  type ThemeListEntry,
  type ThemePickerTab,
  type AnimatedTheme,
} from "./themes.ts";
export {
  DEFAULT_THEME_SETTINGS,
  THEME_SETTING_KEYS,
  MIN_DAY_NIGHT_SPAN_MINUTES,
  normalizeThemeSettings,
  isClockTime,
  isValidDayNightWindow,
  clampCycleIntervalAmount,
  type ThemeSettings,
  type CycleTrigger,
  type CycleIntervalUnit,
} from "./theme-settings.ts";
export { isHolidayActive, activeHolidayThemeId, holidayEndDate, mardiGras, thanksgiving, easterSunday, isDaytime, nextDayNightSwitch } from "./holidays.ts";
export { generateRandomPalette, generateChaoticPalette, type Palette } from "./random-palette.ts";
export {
  customThemes,
  findCustomTheme,
  parseCustomThemes,
  cleanThemeName,
  customThemeCss,
  deriveAccent,
  cssColorToHex,
  DEFAULT_CUSTOM_THEME_TARGETS,
  CUSTOM_THEME_STYLE_ID,
  MAX_CUSTOM_THEME_NAME,
  type CustomTheme,
  type AdvancedOptions,
  type GradientOption,
  type GlowOption,
  type GlowIntensity,
  type CustomThemeTargets,
} from "./custom-themes.ts";
export {
  setupThemes,
  startThemes,
  applyTheme,
  chooseTheme,
  chooseCustomTheme,
  onThemeChange,
  themeUrl,
  themeLinkElement,
  themeDisplayName,
  getActiveCustomId,
  setActiveCustomId,
  applyCustomThemeById,
  clearCustomTheme,
  loadCustomThemes,
  saveCustomThemes,
  rerollRandom,
  maybeRegenerateRandom,
  advanceCycleNow,
  getDayNightStatus,
  getActiveHolidayOverrideThemeId,
  getHolidayOverrideEndDate,
  isThemeAnimationEnabled,
  isThemeEffectRunning,
  paintedThemeId,
  systemReducesMotion,
  refreshThemeEffect,
  syncColorScheme,
  scheduleColorSchemeSync,
  luminanceOf,
  ANIMATIONS_OFF_CLASS,
  THEME_CHANGE_EVENT,
  DEFAULT_NOT_INTERACTIONS,
  DEFAULT_PERSISTENT_PALETTE_KEY,
  type ThemeOptions,
  type DayNightStatus,
} from "./theme-engine.ts";
export { setThemeEffectsElevated, runningThemeEffect, DEFAULT_EFFECT_LAYERS, type ThemeEffectsLayers } from "./theme-effects.ts";
export { createThemePicker, type ThemePicker, type ThemePickerOptions } from "./theme-picker.ts";
export { type ThemeEditor } from "./theme-editor.ts";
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
export {
  openMenu,
  closeMenu,
  isMenuOpen,
  attachMenu,
  attachMenuDelegated,
  contextAnchor,
  openedByPointer,
  watchInputForMenus,
  tidySeparators,
  MENU_CLASS,
  MAX_ROWS,
  type MenuItem,
  type MenuItems,
  type MenuAnchor,
  type OpenMenuOptions,
} from "./menu.ts";
export { openEditMenu } from "./edit-menu.ts";
export { installRightClick, type RightClickOptions } from "./right-click.ts";
export {
  GLOBAL_MENU_SORTS,
  freshGlobalMenu,
  normalizeGlobalMenu,
  orderGlobalMenu,
  createGlobalMenu,
  type GlobalMenu,
  type GlobalMenuConfig,
  type GlobalMenuDef,
  type GlobalMenuItemState,
  type GlobalMenuKeep,
  type GlobalMenuSort,
  type GlobalMenuState,
} from "./global-menu.ts";
export {
  createGlobalMenuEditor,
  GLOBAL_MENU_EDIT_STATUS_ID,
  type GlobalMenuEditor,
  type GlobalMenuEditorOptions,
} from "./global-menu-edit.ts";

export {
  SOUND_PACKS,
  DEFAULT_SOUND_PACK,
  RENAMED_SOUND_PACKS,
  BUTTON_SOUNDS,
  MODAL_SOUNDS,
  SOUND_PICKER_EXCLUDE,
  CUE_VOLUME_MAX_DB,
  CUE_VOLUME_MIN_DB,
  CUE_VOLUME_MUTED_DB,
  CUE_COLLISION_MS,
  setupSound,
  soundSettings,
  currentSoundPackId,
  isSoundPack,
  findSoundEffect,
  soundNamespaces,
  getSoundOptions,
  resolveSoundUrl,
  playSoundUrl,
  loadSoundPack,
  applySoundSettings,
  soundPackName,
  cueSoundName,
  playCue,
  playButtonCue,
  playModalCue,
  playToastCue,
  previewSound,
  installButtonCue,
  clampCueVolumeDb,
  cueVolumeLabel,
  type SoundPack,
  type SoundEffect,
  type SoundSettings,
  type SoundSetup,
  type ExtraSoundSource,
  type SoundOptionGroup,
  type ButtonCueOptions,
} from "./sound.ts";
export {
  createSoundPickers,
  SOUND_PICKER_STATUS_ID,
  type SoundPicker,
  type SoundPickers,
  type SoundPickersOptions,
} from "./sound-pickers.ts";
export {
  createSettingsFile,
  loadFailedMessage,
  savesOffMessage,
  SETTINGS_LOAD_FAILED_MS,
  SETTINGS_SAVE_FAILED_MS,
  type SettingsFile,
  type SettingsFileOptions,
} from "./settings.ts";

export { setupTitleBar, type TitleBar, type TitleBarOptions } from "./title-bar.ts";
export {
  setupCloseConfirm,
  DEFAULT_QUIT_FLUSH_DEADLINE_MS,
  DEFAULT_CLOSE_CONFIRM_LABEL,
  DEFAULT_CLOSE_CANCEL_LABEL,
  type CloseConfirm,
  type CloseConfirmOptions,
  type ClosableWindow,
} from "./close-confirm.ts";
export {
  createWindowSizeMemory,
  usableWindowSize,
  parseSavedWindow,
  DEFAULT_WINDOW_SAVE_DEBOUNCE_MS,
  type Size,
  type SizedWindow,
  type WindowSizeMemory,
  type WindowSizeOptions,
} from "./window-size.ts";

export { renderMarkdown, slugifyHeading, scrollToDocAnchor, DOC_ANCHOR_PREFIX } from "./markdown.ts";
export {
  renderChangelog,
  resetChangelog,
  countChanges,
  countRelease,
  CHANGELOG_GROUPS,
  type ChangelogRelease,
  type ChangelogGroup,
  type ChangelogLines,
} from "./changelog.ts";
export {
  setupAbout,
  DEFAULT_WHATS_NEW_SEEN_KEY,
  DEFAULT_LICENSE_NAME,
  type About,
  type AboutOptions,
  type LicensingTab,
} from "./about.ts";
export {
  setupLicenseGate,
  DEFAULT_LICENSE_ACCEPTED_KEY,
  type LicenseGate,
  type LicenseGateOptions,
} from "./license-gate.ts";
export {
  setupUpdateCheck,
  compareVersions,
  UPDATE_NUDGE_MS,
  UPDATE_NUDGE_GAP_MS,
  type UpdateCheck,
  type UpdateCheckOptions,
  type UpdateInfo,
  type ReleaseCheck,
} from "./update-check.ts";

export {
  SIDEBAR_SORT_MODES,
  SIDEBAR_SORT_MENU,
  SIDEBAR_SORT_LABELS,
  BLADE_COUNT,
  groupOf,
  freshSidebarItems,
  normalizeSidebarItems,
  normalizeSidebarSort,
  sortSidebarItems,
  shownGroups,
  type ToolDef,
  type ToolGroup,
  type SidebarItemState,
  type SidebarSortMode,
} from "./tool-list.ts";
export {
  createSidebar,
  setAttentionPulse,
  ATTENTION_PULSE_MS,
  type Sidebar,
  type SidebarOptions,
  type SidebarState,
  type SidebarButton,
  type SidebarText,
} from "./sidebar.ts";
export { createSidebarEditor, SIDEBAR_EDIT_STATUS_ID, type SidebarEditor, type SidebarEditorOptions } from "./sidebar-edit.ts";
export {
  createNavigator,
  startupToolChoices,
  setupViewModes,
  type Navigator,
  type NavigatorOptions,
  type NavState,
  type StartupTarget,
  type SubNavHandler,
  type ViewMode,
  type ViewModes,
  type ViewModesOptions,
} from "./navigation.ts";

export {
  checkDataFolder,
  showDataFolderGate,
  type ConfirmFn,
  type DataFolderCheckOptions,
  type DataFolderStatus,
} from "./data-version.ts";
export {
  renderToolBackups,
  renderDbBackups,
  SNAPSHOT_STATUS_ID,
  type DbBackup,
  type DbBackupListOptions,
  type ToolBackup,
  type ToolBackupFile,
  type ToolBackupListOptions,
} from "./snapshot-list.ts";
export {
  createDataTab,
  showImportResult,
  describeExportDate,
  DATA_TAB_STATUS_ID,
  type DataSummary,
  type DataTab,
  type DataTabCommands,
  type DataTabOptions,
  type FlashFn,
  type ImportResult,
  type StagedImport,
} from "./data-tab.ts";
export { formatBytes, formatDataSize, formatFileTimestamp } from "./format.ts";

/** This copy's version. Kept equal to package.json and rust/Cargo.toml by
 *  tests/version.test.mjs, so an app can say which RBLibrary it was built on. */
export const RBLIBRARY_VERSION = "0.15.2";
