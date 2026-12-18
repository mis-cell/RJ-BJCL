// System Report Engine - Modularized Entry Barrel
export type {
  FinancialUnit,
  QuickDatePreset,
  ReportGroupDimension,
  PoItemLine,
  ReportTransactionLine,
  ReportFilterCriteria,
  AllPoRecord,
  AllPoSummary,
  PaymentOperationsVoucher,
  MillInspectionQualityRecord,
  FinalArrivalMrRef,
  TemporaryArrivalRecord,
  ShortExcessSummaryItem,
  AdvanceEligibleMrRecord,
  ApmcDetailRecord,
  DeliveryClaimRecord,
  SettlementRegisterRecord,
  AuditExceptionCategory,
  AuditExceptionItem,
  BrokerGroupAssociation,
  DataCompletenessStatus,
  DashboardPipelineSummary,
  ExecutiveOverviewMetrics,
  SystemReportDataset,
  ArrivalReportDetailLine,
  ArrivalReportMrGroup,
  ArrivalReportFilterCriteria,
  MoistureReportDetailLine,
  MoistureReportMrGroup,
  MoistureReportFilterCriteria,
  ArrCumInspReportRow,
  ArrCumInspFilterCriteria
} from '../types/systemReport.types';

export type {
  BrokerGroupSubBrokerRow,
  MillInspectionRankingRow,
  MasterBrokerContributionRow,
  DimensionSummaryRow,
  PeriodComparisonMetric
} from './system-reports/systemReportMetrics';

export type {
  ArrivalReportBuildInput,
  ArrivalReportSummaryTotals,
  ArrivalReportFilterOptions
} from './system-reports/arrivalReportService';

export {
  buildArrivalReportMrGroups,
  extractArrivalFilterOptions,
  filterAndSortArrivalReportMrs,
  calculateArrivalReportTotals
} from './system-reports/arrivalReportService';

export {
  INVALID_AGENCY_SET,
  isInvalidAgency,
  INVALID_AREA_SET,
  isInvalidArea,
  parseOptionalISODate,
  normalizeToISODate,
  getTodayISODate,
  parseJsonItems,
  getFinancialYear,
  getFinancialYearBounds,
  getYearMonth,
  resolveQuickDateRange,
  formatDisplayDate,
  formatMonthLabel,
  formatIndianNumber,
  convertAmountByUnit,
  getUnitSuffix,
  getUnitLabel,
  formatCurrencyINR,
  formatAxisCurrencyINR,
  formatRateINR,
  formatQuantityMT,
  formatQuantityQTL,
  formatPercent,
  formatScore,
  formatCount
} from './system-reports/systemReportSanitizers';

export {
  loadAndProcessSystemReportData
} from './system-reports/systemReportDataLoader';

export {
  calculateReportMetrics,
  groupTransactionsByDimension,
  filterByReportCriteria,
  calculateExecutiveOverviewMetrics,
  calculateMillInspectionRankings,
  calculateMasterBrokerPurchaseContribution,
  calculateBrokerGroupWiseReport,
  calculatePeriodComparison
} from './system-reports/systemReportMetrics';

export type {
  BrokerGroupRow,
  BrokerGroupResolver
} from './system-reports/brokerGroupResolver';

export {
  UNGROUPED_BROKER_GROUP_LABEL,
  createBrokerGroupResolver,
  isDirectBrokerName,
  isValidSupplierForDirectFallback,
  resolveBusinessDimensionBroker,
  resolveConsolidatedBrokerBucket
} from './system-reports/brokerGroupResolver';

export type {
  ExportColumnType,
  ReportExportColumn,
  ReportExportMetadata
} from './system-reports/reportExportService';

export {
  formatCellForDisplay,
  computeGrandTotalCellDisplay,
  exportReportToExcel,
  exportReportToPDF,
  printReportTable
} from './system-reports/reportExportService';

export type { ArrivalReportPdfOptions } from './system-reports/arrivalReportExportService';

export {
  formatArrivalPeriodHeading,
  formatPrintTimestampIST,
  buildAppliedFiltersLabel,
  buildArrivalReportPdfDocument,
  downloadArrivalReportPDF,
  createArrivalReportPdfBlobUrl,
  exportArrivalReportToExcel
} from './system-reports/arrivalReportExportService';

export type {
  MoistureReportBuildInput,
  MoistureReportSummaryTotals,
  MoistureReportFilterOptions
} from './system-reports/moistureReportService';

export {
  buildMoistureReportMrGroups,
  extractMoistureFilterOptions,
  filterAndSortMoistureReportMrs,
  calculateMoistureReportTotals
} from './system-reports/moistureReportService';

export type { MoistureReportPdfOptions } from './system-reports/moistureReportExportService';

export {
  formatMoisturePeriodHeading,
  buildMoistureAppliedFiltersLabel,
  buildMoistureReportPdfDocument,
  downloadMoistureReportPDF,
  createMoistureReportPdfBlobUrl,
  exportMoistureReportToExcel
} from './system-reports/moistureReportExportService';

export type {
  ArrCumInspBuildInput,
  ArrCumInspSummaryTotals,
  ArrCumInspFilterOptions
} from './system-reports/arrCumInspReportService';

export {
  buildArrCumInspReportRows,
  extractArrCumInspFilterOptions,
  filterAndSortArrCumInspRows,
  calculateArrCumInspTotals
} from './system-reports/arrCumInspReportService';

export type { ArrCumInspPdfOptions } from './system-reports/arrCumInspReportExportService';

export {
  formatArrCumInspPeriodHeading,
  buildArrCumInspAppliedFiltersLabel,
  buildArrCumInspReportPdfDocument,
  downloadArrCumInspReportPDF,
  createArrCumInspReportPdfBlobUrl,
  exportArrCumInspReportToExcel
} from './system-reports/arrCumInspReportExportService';

export type {
  RoundedGradeItem,
  GradeCompositionEntry,
  FormatGradeCompositionOptions
} from '../utils/gradePercentageRounding';

export {
  roundPercentagesToTen,
  roundGradeItemsToTen,
  formatRoundedGradeComposition
} from '../utils/gradePercentageRounding';


