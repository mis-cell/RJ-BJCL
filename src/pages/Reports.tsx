import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  Briefcase,
  ClipboardCheck,
  ClipboardList,
  Clock,
  DollarSign,
  Droplets,
  FileSpreadsheet,
  History,
  LayoutGrid,
  Percent,
  RefreshCcw,
  Scale,
  TrendingDown,
  Truck,
  UserCheck
} from 'lucide-react';
import LegacyLayout from '../components/LegacyLayout';
import {
  FinancialUnit,
  ReportFilterCriteria,
  ReportGroupDimension,
  SystemReportDataset,
  calculateExecutiveOverviewMetrics,
  calculateReportMetrics,
  exportReportToExcel,
  exportReportToPDF,
  filterByReportCriteria,
  formatCount,
  formatDisplayDate,
  loadAndProcessSystemReportData,
  printReportTable
} from '../services/systemReportEngine';
import { LoadedSystemReportData } from '../services/system-reports/systemReportDataLoader';
import { screenDraftService } from '../services/screenDraftService';
import { useLiveAutoRefresh } from '../hooks/useLiveAutoRefresh';
import {
  ANALYTICS_REPORT_IDS,
  OPERATIONS_REPORT_IDS,
  resolveReportById
} from '../components/system-reports/reportCatalog';
import { ReportHeaderControls } from '../components/system-reports/ReportHeaderControls';
import { ReportGlobalFilterBar } from '../components/system-reports/ReportGlobalFilterBar';
import { ActiveReportExportPayload, ExecutiveOverviewView } from '../components/system-reports/ExecutiveOverviewView';
import { BrokerRankingView } from '../components/system-reports/BrokerRankingView';
import { ManagementComparisonView } from '../components/system-reports/ManagementComparisonView';
import { SubjectAnalyticsWorkspace } from '../components/system-reports/SubjectAnalyticsWorkspace';
import { OperationalReportsView } from '../components/system-reports/OperationalReportsView';
import { ExceptionAuditWorkspace } from '../components/system-reports/ExceptionAuditWorkspace';
import { CustomReportBuilderView } from '../components/system-reports/CustomReportBuilderView';
import { ArrivalReportView, CustomExportHandlers } from '../components/system-reports/ArrivalReportView';
import { MoistureReportView } from '../components/system-reports/MoistureReportView';
import { ArrCumInspReportView } from '../components/system-reports/ArrCumInspReportView';
import { BrokerLedgerReportView } from '../components/system-reports/BrokerLedgerReportView';
import { MisReportView } from '../components/system-reports/MisReportView';
import { DrillDownNode, EnterpriseDrillDownModal } from '../components/system-reports/EnterpriseDrillDownModal';

interface ReportsProps {
  onClose?: () => void;
  initialReportType?: string;
}

const FAVOURITES_KEY = 'bjcl_report_favourites_v1';
const UNIT_KEY = 'bjcl_report_unit_v2';

const EMPTY_LOADED: LoadedSystemReportData = {
  allTransactions: [],
  allPoSummary: {
    records: [],
    totalCount: 0,
    totalQuantityMT: 0,
    totalGrossValue: 0,
    saudaDeskCount: 0,
    saudaDeskMT: 0,
    checkPointCount: 0,
    checkPointMT: 0,
    finalPoCount: 0,
    finalPoMT: 0
  },
  paymentOperations: [],
  millInspections: [],
  finalArrivalMrs: [],
  temporaryArrivals: [],
  shortExcessItems: [],
  advanceEligibleMrs: [],
  apmcDetails: [],
  deliveryClaims: [],
  settlementRegister: [],
  auditExceptions: [],
  arrivalReportMrs: [],
  moistureReportMrs: [],
  arrCumInspRows: [],
  brokerGroupMap: {},
  dataStatus: { status: 'complete', failedTables: [], loadedAt: '' },
  dashboardPipeline: {
    saudaCheckPointContracts: 0,
    temporaryArrivalsCount: 0,
    finalArrivalsCount: 0,
    millInspectionCount: 0,
    paymentVouchersCount: 0,
    settlementCount: 0,
    pendingFmrCount: 0,
    pendingInspectionCount: 0,
    pendingPaymentCount: 0,
    pendingSettlementCount: 0
  },
  brokerSettlementMap: {},
  masterLists: {
    brokers: [],
    individualBrokers: [],
    suppliers: [],
    agencies: [],
    areas: [],
    grades: [],
    months: [],
    financialYears: [],
    saudas: [],
    pos: []
  }
};

export default function Reports({ onClose, initialReportType }: ReportsProps) {
  const [activeReportId, setActiveReportId] = useState<string>(() => resolveReportById(initialReportType).id);
  const activeReport = useMemo(() => resolveReportById(activeReportId), [activeReportId]);

  const [groupBy, setGroupBy] = useState<ReportGroupDimension>(() => resolveReportById(initialReportType).defaultGroupBy);
  const [financialUnit, setFinancialUnit] = useState<FinancialUnit>(() => {
    try {
      const saved = localStorage.getItem(UNIT_KEY) as FinancialUnit | null;
      if (saved && ['AUTO', 'INR', 'THOUSANDS', 'LAKHS', 'CRORES'].includes(saved)) return saved;
    } catch {}
    return 'AUTO';
  });

  const [favourites, setFavourites] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(FAVOURITES_KEY);
      const parsed = raw ? JSON.parse(raw) : ['executive_overview', 'broker_ranking'];
      return Array.isArray(parsed) ? parsed : ['executive_overview', 'broker_ranking'];
    } catch {
      return ['executive_overview', 'broker_ranking'];
    }
  });

  const [showFilters, setShowFilters] = useState(true);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [loading, setLoading] = useState(true);

  const [loaded, setLoaded] = useState<LoadedSystemReportData>(EMPTY_LOADED);
  const [filters, setFilters] = useState<ReportFilterCriteria>(() =>
    screenDraftService.getFilters('system_reports_v2', {})
  );
  const [modalStack, setModalStack] = useState<DrillDownNode[]>([]);
  const activeExportRef = useRef<ActiveReportExportPayload | null>(null);
  const customExportRef = useRef<CustomExportHandlers | null>(null);

  useEffect(() => {
    screenDraftService.saveFilters('system_reports_v2', filters);
  }, [filters]);

  useEffect(() => {
    try {
      localStorage.setItem(FAVOURITES_KEY, JSON.stringify(favourites));
    } catch {}
  }, [favourites]);

  useEffect(() => {
    try {
      localStorage.setItem(UNIT_KEY, financialUnit);
    } catch {}
  }, [financialUnit]);

  const loadData = useCallback(async (forceRefresh = false) => {
    setLoading(prev => (loaded.allTransactions.length === 0 ? true : prev));
    try {
      const res = await loadAndProcessSystemReportData(forceRefresh);
      setLoaded(res);
    } catch (err) {
      console.error('Error loading system report dataset:', err);
    } finally {
      setLoading(false);
    }
  }, [loaded.allTransactions.length]);

  useEffect(() => {
    loadData(false);
  }, []);

  useLiveAutoRefresh(
    () => {
      loadData(true);
    },
    [],
    {
      tables: [
        'sauda_master',
        'sauda_check_point',
        'sauda_check_point_details',
        'sauda_check_point_deductions',
        'purchase_master',
        'temporary_material_received',
        'final_arrival',
        'material_inspection',
        'material_inspection_deductions',
        'mill_inspection_master',
        'mill_inspection_detail',
        'mill_inspection_deduction',
        'moisture_logic',
        'payment_master',
        'mr_settlement_master',
        'm_r_settlement',
        'material_mismatch',
        'satta_mismatch',
        'broker_group',
        'broker_gropu'
      ],
      skipInitialLoad: true
    }
  );

  const handleSelectReport = useCallback((id: string) => {
    const resolved = resolveReportById(id);
    activeExportRef.current = null;
    customExportRef.current = null;
    setActiveReportId(resolved.id);
    setGroupBy(resolved.defaultGroupBy);
  }, []);

  const handleToggleFavourite = useCallback((id: string) => {
    setFavourites(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  }, []);

  // Filtered datasets
  const filteredTransactions = useMemo(
    () => filterByReportCriteria(loaded.allTransactions, filters),
    [loaded.allTransactions, filters]
  );
  const filteredPaymentOperations = useMemo(
    () => filterByReportCriteria(loaded.paymentOperations, filters),
    [loaded.paymentOperations, filters]
  );
  const filteredMillInspections = useMemo(
    () => filterByReportCriteria(loaded.millInspections, filters),
    [loaded.millInspections, filters]
  );
  const filteredFinalArrivalMrs = useMemo(
    () => filterByReportCriteria(loaded.finalArrivalMrs, filters),
    [loaded.finalArrivalMrs, filters]
  );
  const filteredTemporaryArrivals = useMemo(
    () => filterByReportCriteria(loaded.temporaryArrivals, filters),
    [loaded.temporaryArrivals, filters]
  );
  const filteredShortExcessItems = useMemo(
    () => filterByReportCriteria(loaded.shortExcessItems, filters),
    [loaded.shortExcessItems, filters]
  );
  const filteredAdvanceEligibleMrs = useMemo(
    () => filterByReportCriteria(loaded.advanceEligibleMrs, filters),
    [loaded.advanceEligibleMrs, filters]
  );
  const filteredApmcDetails = useMemo(
    () => filterByReportCriteria(loaded.apmcDetails, filters),
    [loaded.apmcDetails, filters]
  );
  const filteredDeliveryClaims = useMemo(
    () => filterByReportCriteria(loaded.deliveryClaims, filters),
    [loaded.deliveryClaims, filters]
  );
  const filteredSettlementRegister = useMemo(
    () => filterByReportCriteria(loaded.settlementRegister, filters),
    [loaded.settlementRegister, filters]
  );
  const filteredAuditExceptions = useMemo(
    () => filterByReportCriteria(loaded.auditExceptions, filters),
    [loaded.auditExceptions, filters]
  );

  const metrics = useMemo(() => calculateReportMetrics(filteredTransactions), [filteredTransactions]);

  const executiveOverview = useMemo(
    () =>
      calculateExecutiveOverviewMetrics({
        transactions: filteredTransactions,
        paymentOperations: filteredPaymentOperations,
        millInspections: filteredMillInspections,
        finalArrivalMrs: filteredFinalArrivalMrs,
        shortExcessItems: filteredShortExcessItems
      }),
    [
      filteredTransactions,
      filteredPaymentOperations,
      filteredMillInspections,
      filteredFinalArrivalMrs,
      filteredShortExcessItems
    ]
  );

  const dataset: SystemReportDataset = useMemo(
    () => ({
      transactions: loaded.allTransactions,
      filtered: filteredTransactions,
      allPoSummary: loaded.allPoSummary,
      paymentOperations: loaded.paymentOperations,
      filteredPaymentOperations,
      millInspections: loaded.millInspections,
      filteredMillInspections,
      finalArrivalMrs: loaded.finalArrivalMrs,
      filteredFinalArrivalMrs,
      temporaryArrivals: loaded.temporaryArrivals,
      filteredTemporaryArrivals,
      shortExcessItems: loaded.shortExcessItems,
      filteredShortExcessItems,
      advanceEligibleMrs: loaded.advanceEligibleMrs,
      filteredAdvanceEligibleMrs,
      apmcDetails: loaded.apmcDetails,
      filteredApmcDetails,
      deliveryClaims: loaded.deliveryClaims,
      filteredDeliveryClaims,
      settlementRegister: loaded.settlementRegister,
      filteredSettlementRegister,
      auditExceptions: loaded.auditExceptions,
      filteredAuditExceptions,
      brokerGroupMap: loaded.brokerGroupMap,
      dataStatus: loaded.dataStatus,
      dashboardPipeline: loaded.dashboardPipeline,
      executiveOverview,
      arrivalReportMrs: loaded.arrivalReportMrs,
      moistureReportMrs: loaded.moistureReportMrs,
      arrCumInspRows: loaded.arrCumInspRows,
      brokerSettlementMap: loaded.brokerSettlementMap,
      masterLists: loaded.masterLists,
      metrics
    }),
    [
      loaded,
      filteredTransactions,
      filteredPaymentOperations,
      filteredMillInspections,
      filteredFinalArrivalMrs,
      filteredTemporaryArrivals,
      filteredShortExcessItems,
      filteredAdvanceEligibleMrs,
      filteredApmcDetails,
      filteredDeliveryClaims,
      filteredSettlementRegister,
      filteredAuditExceptions,
      executiveOverview,
      metrics
    ]
  );

  const financialYearLabel = filters.financialYear ? `FY ${filters.financialYear}` : 'All Financial Years';
  const reportingPeriodLabel = useMemo(() => {
    if (filters.dateFrom && filters.dateTo) {
      return `${formatDisplayDate(filters.dateFrom)} to ${formatDisplayDate(filters.dateTo)}`;
    }
    if (filters.dateFrom) return `From ${formatDisplayDate(filters.dateFrom)}`;
    if (filters.dateTo) return `Up to ${formatDisplayDate(filters.dateTo)}`;
    return 'All Dates';
  }, [filters.dateFrom, filters.dateTo]);

  const appliedFiltersSummary = useMemo(() => {
    const parts: string[] = [];
    if (filters.broker) parts.push(`Master Broker: ${filters.broker}`);
    if (filters.supplier) parts.push(`Supplier: ${filters.supplier}`);
    if (filters.area) parts.push(`Area: ${filters.area}`);
    if (filters.agency) parts.push(`Agency: ${filters.agency}`);
    if (filters.grade) parts.push(`Grade: ${filters.grade}`);
    return parts.join(' | ');
  }, [filters]);

  const handleExportReady = useCallback((payload: ActiveReportExportPayload) => {
    activeExportRef.current = payload;
  }, []);

  const handleRegisterCustomExport = useCallback((handlers: CustomExportHandlers | null) => {
    customExportRef.current = handlers;
  }, []);

  const handleHeaderExcel = () => {
    if (customExportRef.current) {
      customExportRef.current.onExcel();
      return;
    }
    const p = activeExportRef.current;
    if (!p || !p.rows.length) return;
    exportReportToExcel(
      p.filenameBase,
      {
        reportName: p.reportName,
        reportingPeriod: `${financialYearLabel} | ${reportingPeriodLabel}`,
        appliedFilters: appliedFiltersSummary,
        financialUnit
      },
      p.columns,
      p.rows
    );
  };

  const handleHeaderPDF = () => {
    if (customExportRef.current) {
      customExportRef.current.onPDF();
      return;
    }
    const p = activeExportRef.current;
    if (!p || !p.rows.length) return;
    exportReportToPDF(
      p.filenameBase,
      {
        reportName: p.reportName,
        reportingPeriod: `${financialYearLabel} | ${reportingPeriodLabel}`,
        appliedFilters: appliedFiltersSummary,
        financialUnit
      },
      p.columns,
      p.rows
    );
  };

  const handleHeaderPrint = () => {
    if (customExportRef.current) {
      customExportRef.current.onPrint();
      return;
    }
    const p = activeExportRef.current;
    if (!p || !p.rows.length) {
      window.print();
      return;
    }
    printReportTable(
      {
        reportName: p.reportName,
        reportingPeriod: `${financialYearLabel} | ${reportingPeriodLabel}`,
        appliedFilters: appliedFiltersSummary,
        financialUnit
      },
      p.columns,
      p.rows
    );
  };

  const pushDrillDown = useCallback((node: DrillDownNode) => {
    setModalStack(prev => [...prev, node]);
  }, []);

  const popToIndex = useCallback((idx: number) => {
    setModalStack(prev => prev.slice(0, idx + 1));
  }, []);

  const popBack = useCallback(() => {
    setModalStack(prev => prev.slice(0, -1));
  }, []);

  const closeModal = useCallback(() => {
    setModalStack([]);
  }, []);

  const analyticsTabs = useMemo(
    () => [
      { id: 'executive_overview', label: 'Executive Overview', icon: LayoutGrid, count: filteredTransactions.length },
      { id: 'business_dimensions', label: 'Business & Dimensions', icon: BarChart3 },
      { id: 'broker_ranking', label: 'Broker Ranking', icon: Award },
      { id: 'premium_analysis', label: 'Premium', icon: Percent },
      { id: 'procurement_pipeline', label: 'Checkpoints Pipeline', icon: Truck },
      { id: 'arr_cum_insp', label: 'ARR Cum INSP', icon: ClipboardCheck },
      { id: 'broker_ledger', label: 'Broker Ledger', icon: BookOpen },
      { id: 'mis_report', label: 'MIS Report', icon: FileSpreadsheet }
    ].filter(tab => ANALYTICS_REPORT_IDS.includes(tab.id)),
    [filteredTransactions.length]
  );

  const operationIconMap: Record<string, React.ComponentType<{ className?: string }>> = {
    mr_advance_eligible: UserCheck,
    mr_apmc_details: DollarSign,
    mr_delivery_claim: Clock,
    short_excess_deduction: Scale,
    grade_down_wise: TrendingDown,
    change_log: History,
    arrival_report: ClipboardList,
    ops_moisture_report: Droplets
  };

  const operationsReports = useMemo(
    () => OPERATIONS_REPORT_IDS.map(id => resolveReportById(id)),
    []
  );

  const shellContent = (
    <div
      className={
        isFullScreen
          ? 'fixed inset-0 z-40 bg-[#FFFCFB] p-4 overflow-y-auto'
          : 'bg-[#FFFCFB] -m-2 sm:-m-4 p-2 sm:p-4 rounded-xl min-h-[calc(100vh-110px)]'
      }
    >
      <div className="w-full space-y-3">
        {/* Top Coral Banner */}
        <ReportHeaderControls
          reportTitle={activeReport.title}
          financialYearLabel={financialYearLabel}
          reportingPeriodLabel={reportingPeriodLabel}
          financialUnit={financialUnit}
          loading={loading}
          isFullScreen={isFullScreen}
          showFilters={showFilters}
          dataStatus={loaded.dataStatus}
          onFinancialUnitChange={setFinancialUnit}
          onToggleFilters={() => setShowFilters(s => !s)}
          onRefresh={() => loadData(true)}
          onExportExcel={handleHeaderExcel}
          onExportPDF={handleHeaderPDF}
          onPrint={handleHeaderPrint}
          onToggleFullScreen={() => setIsFullScreen(fs => !fs)}
        />

        {/* Top 2-Row Horizontal Navigation (8 Analytics on single line + 8 Operations) */}
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3 space-y-2.5 shadow-xs">
          {/* Row 1: ANALYTICS */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <span className="text-[11px] font-extrabold tracking-wider text-[#64748B] uppercase w-24 shrink-0">
              ANALYTICS
            </span>
            <div className="flex items-center gap-1.5 flex-1 min-w-0 overflow-x-auto">
              {analyticsTabs.map(tab => {
                const isActive = activeReport.id === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleSelectReport(tab.id)}
                    className={`flex-1 min-w-fit shrink-0 px-2.5 py-2 text-[11px] font-semibold rounded-lg border transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1 cursor-pointer ${
                      isActive
                        ? 'bg-[#D94B5A] text-white border-[#D94B5A] shadow-xs'
                        : 'bg-[#FFFFFF] text-[#262626] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:border-[#FBCFCB] hover:text-[#D94B5A]'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white' : 'text-[#D94B5A]'}`} />
                    <span>{tab.label}</span>
                    {tab.count !== undefined && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums ${
                          isActive ? 'bg-white/20 text-white' : 'bg-[#F3F4F6] text-[#374151]'
                        }`}
                      >
                        {formatCount(tab.count)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 2: OPERATIONS */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-[#E5E7EB]">
            <span className="text-[11px] font-extrabold tracking-wider text-[#64748B] uppercase w-24 shrink-0">
              OPERATIONS
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-1.5 flex-1">
              {operationsReports.map(rep => {
                const isActive = activeReport.id === rep.id;
                const Icon = operationIconMap[rep.id] || Briefcase;
                return (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => handleSelectReport(rep.id)}
                    className={`px-2 py-2 text-[11px] font-semibold rounded-lg border transition-colors whitespace-nowrap inline-flex items-center justify-center gap-1 cursor-pointer ${
                      isActive
                        ? 'bg-[#D94B5A] text-white border-[#D94B5A] shadow-xs'
                        : 'bg-[#FFFFFF] text-[#262626] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:border-[#FBCFCB] hover:text-[#D94B5A]'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-white' : 'text-[#D94B5A]'}`} />
                    <span className="truncate">{rep.title}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Global Filter Bar */}
        {showFilters && activeReport.filterKeys.length > 0 && (
          <ReportGlobalFilterBar
            filters={filters}
            masterLists={loaded.masterLists}
            allowedFilterKeys={activeReport.filterKeys}
            allowedGroupBy={activeReport.allowedGroupBy}
            activeGroupBy={
              activeReport.allowedGroupBy.includes(groupBy)
                ? groupBy
                : activeReport.defaultGroupBy
            }
            onFilterChange={setFilters}
            onGroupByChange={setGroupBy}
            onReset={() => setFilters({})}
          />
        )}

        {/* Active Report Workspace */}
        {loading ? (
          <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl py-20 text-center space-y-3">
            <RefreshCcw className="w-8 h-8 animate-spin text-[#D94B5A] mx-auto" />
            <div className="text-sm font-semibold text-[#171717]">Loading Report Data...</div>
          </div>
        ) : (
          <>
            {activeReport.workspace === 'executive_overview' && (
              <ExecutiveOverviewView
                dataset={dataset}
                financialUnit={financialUnit}
                reportingPeriodLabel={reportingPeriodLabel}
                onOpenDrillDown={pushDrillDown}
                onExportReady={handleExportReady}
              />
            )}

            {activeReport.workspace === 'broker_ranking' && (
              <BrokerRankingView
                dataset={dataset}
                financialUnit={financialUnit}
                reportingPeriodLabel={reportingPeriodLabel}
                ratingFilter={filters.rating}
                selectedBroker={filters.broker}
                onOpenDrillDown={pushDrillDown}
                onExportReady={handleExportReady}
              />
            )}

            {activeReport.workspace === 'management_comparison' && (
              <ManagementComparisonView
                subjectKey={activeReport.subjectKey as any}
                dataset={dataset}
                financialUnit={financialUnit}
                reportingPeriodLabel={reportingPeriodLabel}
                onOpenDrillDown={pushDrillDown}
                onExportReady={handleExportReady}
              />
            )}

            {activeReport.workspace === 'operational_report' && (
              <OperationalReportsView
                report={activeReport}
                dataset={dataset}
                financialUnit={financialUnit}
                reportingPeriodLabel={reportingPeriodLabel}
                onOpenDrillDown={pushDrillDown}
                onExportReady={handleExportReady}
              />
            )}

            {activeReport.workspace === 'subject_analytics' && (
              <SubjectAnalyticsWorkspace
                report={activeReport}
                dataset={dataset}
                financialUnit={financialUnit}
                groupBy={
                  activeReport.allowedGroupBy.includes(groupBy)
                    ? groupBy
                    : activeReport.defaultGroupBy
                }
                reportingPeriodLabel={reportingPeriodLabel}
                ratingFilter={filters.rating}
                onOpenDrillDown={pushDrillDown}
                onExportReady={handleExportReady}
              />
            )}

            {activeReport.workspace === 'exception_audit' && (
              <ExceptionAuditWorkspace
                report={activeReport}
                dataset={dataset}
                financialUnit={financialUnit}
                reportingPeriodLabel={reportingPeriodLabel}
                onOpenDrillDown={pushDrillDown}
                onExportReady={handleExportReady}
              />
            )}

            {activeReport.workspace === 'custom_builder' && (
              <CustomReportBuilderView
                subjectKey={activeReport.subjectKey as any}
                dataset={dataset}
                financialUnit={financialUnit}
                reportingPeriodLabel={reportingPeriodLabel}
                favourites={favourites}
                onSelectStandardReport={handleSelectReport}
                onToggleFavourite={handleToggleFavourite}
                onOpenDrillDown={pushDrillDown}
                onExportReady={handleExportReady}
              />
            )}

            {activeReport.workspace === 'arrival_report' && (
              <ArrivalReportView
                dataset={dataset}
                globalFilters={filters}
                showFilters={showFilters}
                loading={loading}
                onSyncGlobalFilters={setFilters}
                onRefresh={() => loadData(true)}
                onOpenDrillDown={pushDrillDown}
                onRegisterCustomExport={handleRegisterCustomExport}
              />
            )}

            {activeReport.workspace === 'moisture_skeleton' && (
              <MoistureReportView
                dataset={dataset}
                globalFilters={filters}
                showFilters={showFilters}
                loading={loading}
                onSyncGlobalFilters={setFilters}
                onRefresh={() => loadData(true)}
                onOpenDrillDown={pushDrillDown}
                onRegisterCustomExport={handleRegisterCustomExport}
              />
            )}

            {activeReport.workspace === 'arr_cum_insp' && (
              <ArrCumInspReportView
                dataset={dataset}
                globalFilters={filters}
                showFilters={showFilters}
                loading={loading}
                onSyncGlobalFilters={setFilters}
                onRefresh={() => loadData(true)}
                onOpenDrillDown={pushDrillDown}
                onRegisterCustomExport={handleRegisterCustomExport}
              />
            )}

            {activeReport.workspace === 'broker_ledger' && (
              <BrokerLedgerReportView
                dataset={dataset}
                financialUnit={financialUnit}
                reportingPeriodLabel={reportingPeriodLabel}
                onOpenDrillDown={pushDrillDown}
                onExportReady={handleExportReady}
              />
            )}

            {activeReport.workspace === 'mis_report' && (
              <MisReportView
                dataset={dataset}
                financialUnit={financialUnit}
                reportingPeriodLabel={reportingPeriodLabel}
                onOpenDrillDown={pushDrillDown}
                onExportReady={handleExportReady}
              />
            )}
          </>
        )}
      </div>

      {modalStack.length > 0 && (
        <EnterpriseDrillDownModal
          stack={modalStack}
          dataset={dataset}
          financialUnit={financialUnit}
          appliedFiltersText={appliedFiltersSummary}
          onPushNode={pushDrillDown}
          onPopToIndex={popToIndex}
          onBack={popBack}
          onClose={closeModal}
        />
      )}
    </div>
  );

  return (
    <LegacyLayout title="Report" onClose={onClose}>
      {shellContent}
    </LegacyLayout>
  );
}
