/** Platform barrel for app views. */

import { formatCalendarValue } from './calendar-runtime'

export { cn } from './cn'
export {
  formatCalendarValue,
  formatCurrentDate,
  formatCurrentDateTime,
  getCalendarRuntime,
  setCalendarRuntime,
  useCalendarRuntime,
  type CalendarFormatOptions,
  type CalendarRuntimeState,
} from './calendar-runtime'
export {
  addAdapterMonths,
  addCivilDays,
  getCalendarAdapter,
  gregorianAdapter,
  listCalendarAdapters,
  localDateOfParts,
  partsOfLocalDate,
  persianAdapter,
  registerCalendarAdapter,
  resolveCalendarId,
  sameCivilDay,
  startOfAdapterMonth,
  startOfAdapterWeek,
  type CalendarAdapter,
  type CalendarParts,
} from './calendar-adapter'
export { confirmDelete, requestConfirm, type ConfirmRequest } from './confirm'
export {
  RECORD_LABEL_FIELDS,
  cleanRecordLabel,
  enumBadgeVariant,
  formatFieldValue,
  humanizeLabel,
  looksLikeMessageKey,
  recordLabel,
  recordLabelFields,
  titleCase,
  translateOr,
} from './labels'
export {
  alertVariants,
  badgeVariants,
  buttonSizes,
  buttonVariants,
  checkboxControlClass,
  comboboxControlClass,
  comboboxInputClass,
  comboboxTriggerClass,
  dialogBackdropClass,
  dialogContentClass,
  dialogPositionerClass,
  fieldErrorClass,
  fieldHintClass,
  fieldLabelClass,
  inputClass,
  kindTagClass,
  kRecordShellBodyClass,
  kRecordShellClass,
  kRecordShellHeaderClass,
  menuContentClass,
  menuItemClass,
  menubarLinkClass,
  progressRangeClass,
  progressTrackClass,
  selectContentClass,
  selectItemClass,
  selectTriggerClass,
  textareaClass,
  treeItemClass,
} from './styles/classes'

export type * from './types'
export {
  deleteStorageFile,
  listStorageBuckets,
  listStorageFolders,
  uploadStorageFile,
  type StorageBucket,
  type StorageFile,
  type StorageFolder,
  type StorageUploadOptions,
  type StorageVisibility,
} from './storage'
export { registerViewComponent, resolveViewComponent } from './view-components'
export { registerFieldWidget, resolveFieldWidget, type FieldWidgetProps } from './field-widgets'
export { firstMenuLeaf, flattenMenuItems, isPlaceholderMenu } from './menu'
export { fetchAppMenus } from './menu-client'
export {
  buildDeleteChange,
  buildWriteChange,
  createModelRecord,
  deleteModelRecord,
  fetchAppPing,
  fetchACLActions,
  fetchModelViews,
  fetchRecordHistory,
  fetchResources,
  fetchViewSlots,
  formViewForModel,
  invalidateModelViews,
  formatNamespace,
  getModelRecord,
  isNamespaced,
  listModelRecords,
  listModelRecordsPage,
  listModelGroups,
  listViewForModel,
  listViewForQuery,
  formViewForCommand,
  parseNamespace,
  resolveCqrsRef,
  saveBatch,
  updateModelRecord,
  updateRecordHistoryReason,
  type BatchChange,
  type CqrsRef,
  type GroupBucket,
  type FieldValidate,
  type ModelColumn,
  type ModelField,
  type ModelListPage,
  type ModelListPageOpts,
  type ModelRecord,
  type ModelView,
  type Namespace,
  type RecordHistoryChange,
  type RecordHistoryEntry,
  type SecuredResource,
  type ViewSlot,
} from './model-client'
export {
  HOME_APP,
  HOME_PAGE,
  appPath,
  currentAppRoute,
  currentMenuPage,
  findMenuByRoute,
  homeAppPath,
  homeShellPath,
  menuItemHref,
  menuPagePath,
  menuRouteOf,
  modelFormScreenPath,
  formScreenFromFormPage,
  navigateApp,
  activateAppPath,
  onSpaLinkClick,
  resolveAppUrl,
  resolveMenuSelection,
  type NavigateAppOptions,
} from './menu-route'
export { type NavClick, isPlainLeftClick, wantsNewTab } from './nav-click'
export {
  getMenuContext,
  getLayoutRegistry,
  inferAppName,
  useMenuContext,
  useLayoutRegistry,
  type MenuState,
  type LayoutRegistry,
} from './layout-context'
export { contentAppForMenu, type SpaMountContext } from './spa-mount'
export {
  fetchI18n,
  applyLocale,
  syncDocumentLocale,
  type I18nBundle,
  type I18nEntry,
  type TextDirection,
  type Translator,
} from './i18n'
export { getI18n, t, useI18n, type I18nScope } from './i18n-context'
export { I18nProvider } from './I18nProvider'
export { AuthProvider, getCurrentUser, useAuth, type AuthContextValue, type AuthUser } from './auth-context'
export { gqlFetch } from './auth'
export { setI18nLocale, getI18nLocale, useI18nLocale } from './i18n-runtime'
export {
  getTheme,
  getThemeDef,
  getThemeMode,
  initTheme,
  setTheme,
  themeIconHref,
  THEMES,
  type ThemeDef,
  type ThemeId,
  type ThemeMode,
} from './theme'
export {
  getMenuDisplay,
  setMenuDisplay,
  toggleMenuDisplay,
  useMenuDisplay,
  type MenuDisplay,
} from './menu-display'
export {
  MENU_PANE_WIDTH_DEFAULT,
  MENU_PANE_WIDTH_MIN,
  getMenuPaneOpen,
  getMenuPaneState,
  setMenuPaneAutoHide,
  setMenuPaneEdgeReveal,
  setMenuPaneOpen,
  setMenuPaneWidth,
  toggleMenuPaneOpen,
  useMenuPaneOpen,
  useMenuPaneState,
  type MenuPaneState,
} from './menu-pane'
export {
  applyUserPreferences,
  fetchUserPreferences,
  resetUserPreferences,
  updateMenuDisplayPreference,
  updateUserPreferences,
  type PreferenceCalendar,
  type PreferenceDefaults,
  type PreferenceLocale,
  type UserPreferences,
} from './preferences'
export {
  DEFAULT_APPS_MENU_SETTINGS,
  collectAppCategories,
  dedupeCategoryLabels,
  fetchAppsMenuSettings,
  fetchNavApps,
  normalizeAppsMenuSettings,
  orderCategoryLabels,
  type AppsMenuLayout,
  type AppsMenuSettings,
} from './apps-menu'
export {
  KeymapProvider,
  KeymapHints,
  useKeymap,
  useKeymapAction,
  useSimpleHotkeyRecorder,
  fetchKeymap,
  runKeymapAction,
  registerKeymapAction,
  getKeymapOverrides,
  setKeymapOverride,
  clearKeymapOverride,
  clearAllKeymapOverrides,
  setKeymapRecording,
  KEYMAP_ID_ATTR,
  keymapLabelFor,
  useHotkeys,
  useFormatHotkey,
  type KeymapBinding,
  type KeymapCatalog,
  type KeymapContextValue,
  type KeymapOverrides,
  type KeymapScope,
} from './keymap'

export {
  KAppStatus,
  KForm,
  KFormField,
  KTable,
  KTableView,
  KChart,
  KChartView,
  KOverview,
  KStats,
  registerOverviewWidget,
  resolveOverviewWidget,
  KPivot,
  KPivotView,
  KKanban,
  KKanbanBoard,
  KCollection,
  KCalendar,
  KTaskDialog,
  KTasksPanel,
  calendarViewRange,
  KPagination,
  KSearch,
  KQueryShell,
  getKFormContext,
  useKQuery,
  usePaginationParams,
  useKSearchParams,
  DEFAULT_PAGE_SIZE,
  DEFAULT_PAGE_SIZE_OPTIONS,
  sliceItems,
  totalPages,
  type KKanbanColumn,
  type KCollectionChartConfig,
  type KCollectionFilter,
  type KCollectionGroupBy,
  type KCollectionPivotConfig,
  type KCollectionView,
  type KChartProps,
  type KChartViewProps,
  type KOverviewConfig,
  type KOverviewProps,
  type KOverviewWidget,
  type KOverviewWidgetProps,
  type KStatsItem,
  type KStatsProps,
  type KPivotProps,
  type KPivotViewProps,
  type KFormActionsContext,
  type KFormContext,
  type KFormFieldContext,
  type KPaginationProps,
  type KCalendarEvent,
  type KCalendarProps,
  type KCalendarRange,
  type KCalendarSlot,
  type KCalendarViewMode,
  type KTaskDialogProps,
  type TaskRecord,
  type TaskSlotDefaults,
  type KSearchProps,
  type UseKQueryResult,
} from '../k'

export { Layout } from '@/components/shell/Layout'
export { LayoutMain } from '@/components/shell/LayoutMain'
export { LayoutMenu } from '@/components/shell/LayoutMenu'
export { SearchableCombobox } from '@/components/shell/SearchableCombobox'
export { SearchableMultiSelect } from '@/components/shell/SearchableMultiSelect'
export { TreeView } from '@/components/shell/TreeView'
export { Card, Toolbar, StatCard, FormActions, FormSection, DataTable } from '@/components/shell/layout-bits'
export { SearchBar } from '@/components/shell/SearchBar'
export {
  inboxItemHref,
  markInboxAllRead,
  markInboxRead,
  openInboxForm,
  useInboxSelection,
  useWorkflowInbox,
  type InboxKind,
  type InboxMail,
  type InboxNote,
} from './inbox'

export function formatDate(iso: string): string {
  if (!iso) return '—'
  return formatCalendarValue(iso, { year: 'numeric', month: 'short', day: 'numeric' })
}

export function formatDateTime(iso: string): string {
  if (!iso) return '—'
  return formatCalendarValue(iso, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function statusBadgeVariant(status: string): import('./types').BadgeVariant {
  switch (status.toLowerCase()) {
    case 'active':
      return 'success'
    case 'suspended':
      return 'danger'
    case 'invited':
      return 'warning'
    default:
      return 'muted'
  }
}
