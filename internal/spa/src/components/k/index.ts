/** Spec-driven CQRS UI — prefer importing from `@/k`. */

export { KAppStatus } from './KAppStatus'
export { KForm } from './KForm'
export { KFormField } from './KFormField'
export { KStatus } from './KStatus'
export { KStat } from './KStat'
export type { KStatProps } from './KStat'
export { KStats } from './KStats'
export type { KStatsAggregate, KStatsItem, KStatsProps } from './KStats'
export { KOverview, registerOverviewWidget, resolveOverviewWidget } from './KOverview'
export type {
  KOverviewChartConfig,
  KOverviewConfig,
  KOverviewMapConfig,
  KOverviewProps,
  KOverviewRecentConfig,
  KOverviewStatsConfig,
  KOverviewWidget,
  KOverviewWidgetProps,
} from './KOverview'
export type { KStatusProps } from './KStatus'
export { KTable, KTableView } from './KTable'
export { KTreeView } from './KTreeView'
export { KRelationsPanel } from './KRelationsPanel'
export { KHistoryPanel } from './KHistoryPanel'
export { KDutiesPanel } from './KDutiesPanel'
export { KCalendar, calendarViewRange } from './KCalendar'
export { KCalendarDateInput } from './KCalendarDateInput'
export type {
  KCalendarEvent,
  KCalendarProps,
  KCalendarRange,
  KCalendarSlot,
  KCalendarViewMode,
} from './KCalendar'
export { KTaskDialog, toLocalDateInput, toLocalDateTimeInput } from './KTaskDialog'
export type { KTaskDialogProps, TaskRecord, TaskSlotDefaults } from './KTaskDialog'
export { KTasksPanel } from './KTasksPanel'
export {
  TargetRecordPicker,
  fetchTaskTargetCatalog,
  searchTargetRecords,
} from './task-targets'
export type {
  TaskTargetCatalog,
  TargetAppInfo,
  TargetFieldInfo,
  TargetModelInfo,
  TargetRecordOption,
} from './task-targets'
export type { KTreeViewProps } from './KTreeView'
export { useTreeExpandUrlState, type TreeExpandUrlOptions } from './tree-url'
export { useUrlStringParam, useUrlCsvParam } from './url-state'
export { KContextMenu, renderKContextMenuItems } from './KContextMenu'
export {
  buildKContextMenuItems,
  mergeKContextMenuOptions,
  kModelRowContextMenuOptions,
  K_CONTEXT_MENU_LABEL_KEYS,
  type KContextMenuAction,
  type KContextMenuDefaults,
  type KContextMenuItem,
  type KContextMenuOptions,
} from './context-menu'
export { useKModelRowContextMenu } from './useKModelRowContextMenu'
export type {
  KTableEditorContext,
  KTablePaginationConfig,
  KTableSearchConfig,
  KTableViewAddRow,
  KTableViewEdit,
  KTableViewProps,
  KTableViewReorder,
} from './KTable'
export type { KFormBatchParent, KFormChildWriter } from './kform-types'
export { KChart, KChartView } from './KChart'
export { KMap } from './KMap'
export type { KMapLayer, KMapPoint, KMapProps } from './KMap'
export { KMapView } from './KMapView'
export type { KMapViewProps } from './KMapView'
export { KChartDesigner } from './KChartDesigner'
export type {
  KChartConfig,
  KChartMeasure,
  KChartPaginationConfig,
  KChartProps,
  KChartSearchConfig,
  KChartType,
  KChartViewProps,
} from './KChart'
export { DEFAULT_CHART_TYPES, chartConfigFromPreset } from './KChart'
export {
  listChartPresets,
  listChartPresetsSync,
  saveChartPreset,
  deleteChartPreset,
  fetchDefaultChartPreset,
} from './chart-presets'
export { KPivot, KPivotView } from './KPivot'
export type {
  KPivotFieldOption,
  KPivotMeasure,
  KPivotPaginationConfig,
  KPivotProps,
  KPivotSearchConfig,
  KPivotViewProps,
} from './KPivot'
export { KKanban, KKanbanBoard } from './KKanban'
export type {
  KKanbanColumn,
  KKanbanPaginationConfig,
  KKanbanProps,
  KKanbanSearchConfig,
  KKanbanBoardProps,
} from './KKanban'
export { KCollection } from './KCollection'
export {
  ScreenLayout,
  SpecLayout,
  SpecScreen,
  SpecScreenOverridesProvider,
  usePageView,
  type SpecScreenOverride,
} from '@/lib/page-view'
export {
  PageChromeProvider,
  RelationsPageHeaderAction,
  usePageChrome,
  usePageChromeOptional,
  useRegisterPageHeaderAction,
} from '@/lib/page-chrome'
export type {
  KCollectionCalendarConfig,
  KCollectionChartConfig,
  KCollectionFilter,
  KCollectionGroupBy,
  KCollectionPaginationConfig,
  KCollectionPivotConfig,
  KCollectionProps,
  KCollectionSearchConfig,
  KCollectionView,
} from './KCollection'
export { KPagination } from './KPagination'
export type { KPaginationProps } from './KPagination'
export { KSearch } from './KSearch'
export type { KSearchProps } from './KSearch'
export { KQueryShell } from './KQueryShell'
export { KDataRefreshButton } from './KDataRefreshButton'
export type { KQueryShellProps } from './KQueryShell'
export {
  useKQuery,
  enableConfig,
  type KQueryPaginationConfig,
  type KQuerySearchConfig,
  type KQuerySortConfig,
  type UseKQueryOptions,
  type UseKQueryResult,
} from './useKQuery'
export { KCollectionSettings } from './KCollectionSettings'
export type { KCollectionSettingsProps } from './KCollectionSettings'
export { useTablePrefs } from './table-prefs'
export type { TablePrefs } from './table-prefs'
export { KRecordPager } from './KRecordPager'
export type { KRecordPagerProps } from './KRecordPager'
export type { KTableViewPrefs, KTableSelection } from './KTable'
export {
  DEFAULT_PAGE_SIZE,
  DEFAULT_PAGE_SIZE_OPTIONS,
  sliceItems,
  totalPages,
  usePaginationParams,
} from './pagination'
export type { PaginationParamsOptions, PaginationState } from './pagination'
export { useKSearchParams } from './search/params'
export type { KSearchParamsOptions } from './search/params'
export {
  useCollectionViewParam,
  useChartUrlState,
  usePivotUrlState,
  useLocationVersion,
  getUrlParam,
  setUrlParams,
} from './url-state'
export type {
  ChartUrlState,
  CollectionViewParamOptions,
  PivotUrlState,
} from './url-state'
export {
  decodeDomain,
  encodeDomain,
  extractLeaves,
  opsForFieldType,
  serializeLeaves,
  EMPTY_SEARCH,
} from './search/types'
export type {
  Domain,
  DomainLeaf,
  DomainNode,
  DomainOp,
  SearchField,
  SearchState,
  SearchTemplate,
} from './search/types'
export {
  deleteSearchTemplate,
  listSearchTemplates,
  saveSearchTemplate,
} from './search/templates'
export { getKFormContext, useKForm } from './kform-context'
export {
  ScreenRecordProvider,
  recordIdOf,
  useScreenRecord,
  useScreenRecordOptional,
} from './k-screen-record'
export {
  resolveItemClick,
  resolveFormCatalogView,
  resolveItemClickFormView,
  type KCollectionItemAction,
  type KCollectionItemClick,
  type KCollectionItemOpen,
  type ResolvedItemClick,
} from './k-collection-click'
export type { OpenRecordOptions } from './k-screen-record'
export type { ScreenRecordDialog } from './k-screen-record'
export type { KFormActionsContext, KFormContext, KFormFieldContext } from './kform-types'
export { DomainConflictResolver } from './DomainConflictResolver'
export type { ConflictSide, DomainConflictItem, DomainConflictLabels } from './DomainConflictResolver'
export { MigrateHintTable } from './MigrateHintTable'
export type { MigrateGuidedAction, MigrateHintItem, MigrateHintLabels } from './MigrateHintTable'
