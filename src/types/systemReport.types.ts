export type FinancialUnit = 'AUTO' | 'INR' | 'THOUSANDS' | 'LAKHS' | 'CRORES';

export type QuickDatePreset =
  | 'ALL'
  | 'TODAY'
  | 'YESTERDAY'
  | 'THIS_WEEK'
  | 'PREV_WEEK'
  | 'THIS_MONTH'
  | 'PREV_MONTH'
  | 'THIS_QUARTER'
  | 'THIS_FY'
  | 'PREV_FY'
  | 'CUSTOM';

export type ReportGroupDimension =
  | 'broker'
  | 'individualBroker'
  | 'supplier'
  | 'agency'
  | 'area'
  | 'grade'
  | 'month'
  | 'date'
  | 'saudaNo'
  | 'poNo'
  | 'mrNo';

export type AuditExceptionCategory =
  | 'rate_mismatch'
  | 'qty_mismatch'
  | 'payment_mismatch'
  | 'settlement_mismatch'
  | 'duplicate_txn'
  | 'missing_txn'
  | 'unlinked_po'
  | 'unlinked_mr';

export interface BrokerGroupAssociation {
  mainBroker: string;
  subBrokers: string[];
  suppliers: string[];
}

export interface DataCompletenessStatus {
  status: 'complete' | 'partial' | 'unavailable';
  failedTables: string[];
  loadedAt: string;
}

export interface PoItemLine {
  srlNo: number;
  grade: string;
  agency: string;
  quantityMT: number;
  rate: number;
  grossValue: number;
}

export interface ReportTransactionLine {
  txnId: string;
  saudaNo: string;
  poNo: string;
  date: string;
  month: string;
  financialYear: string;
  supplier: string;
  broker: string;
  individualBroker?: string;
  agency: string;
  area: string;
  grade: string;
  quantityMT: number;
  purchaseRate: number;
  baseRate: number;
  rateVariance: number;
  rateVariancePct: number;
  grossPurchaseValue: number;
  baseRateValue: number;
  premiumRate: number;
  premiumAmount: number;
  premiumPct: number;
  deductionAmount: number;
  deductionPct: number;
  moisturePct: number;
  gradeDownQty: number;
  effectiveCost: number;
  realizationRate: number;
  realizationValue: number;
  grossProfit: number;
  profitPct: number;
  profitStatus: 'PROFITABLE' | 'BREAK-EVEN' | 'NON-PROFITABLE' | 'LOSS';

  // Pipeline & Operational status
  saudaStatus: 'COMPLETED' | 'IN_PROGRESS' | 'PENDING' | 'DELAYED';
  arrivalStatus: 'COMPLETED' | 'PENDING' | 'IN_TRANSIT';
  inspectionStatus: 'COMPLETED' | 'PENDING' | 'REJECTED';
  paymentStatus: 'PAID' | 'PARTIAL' | 'PENDING';
  settlementStatus: 'SETTLED' | 'PENDING';

  arrivedWeightMT: number;
  pendingWeightMT: number;
  paidAmount: number;
  pendingPayable: number;
  claimAmount: number;
  claimSettled: number;
  isDelayed: boolean;
  isAbnormal: boolean;
  abnormalReasons: string[];
  mrNo?: string;
  voucherNo?: string;
  hasAmadArrival?: boolean;
  hasFinalArrival?: boolean;
  hasInspection?: boolean;
  settledAmount?: number;
  inTransitWeightMT?: number;
  hasMismatch?: boolean;
  mismatchCount?: number;
  deliveryDelayDays?: number;
  deliveryDueDate?: string;
  mrCount?: number;
  detailAgencies?: string[];
  items?: PoItemLine[];
  isClosed?: boolean;
  isAutoClosed?: boolean;
  closureRule?: string;
  closureReason?: string;
  autoClosedAt?: string;
  poBRate?: number;
  contractLorries?: number;
  receivedLorries?: number;
}

export interface ReportFilterCriteria {
  dateFrom?: string;
  dateTo?: string;
  quickDatePreset?: QuickDatePreset;
  quickPreset?: QuickDatePreset;
  month?: string;
  financialYear?: string;
  broker?: string;
  individualBroker?: string;
  agency?: string;
  area?: string;
  supplier?: string;
  grade?: string;
  sauda?: string;
  po?: string;
  mrNo?: string;
  voucherNo?: string;
  saudaStatus?: string;
  arrivalStatus?: string;
  inspectionStatus?: string;
  paymentStatus?: string;
  settlementStatus?: string;
  deductionType?: string;
  rating?: string;
  searchQuery?: string;
}

export interface AllPoRecord {
  id: string;
  sourceSection: 'Sauda Desk' | 'Sauda Check Point' | 'Final PO';
  poNo: string;
  saudaNo: string;
  date: string;
  month: string;
  financialYear: string;
  supplier: string;
  broker: string;
  individualBroker?: string;
  agency?: string;
  area?: string;
  grade?: string;
  quantityMT: number;
  rate: number;
  grossValue: number;
  status: string;
  raw?: any;
}

export interface AllPoSummary {
  records: AllPoRecord[];
  totalCount: number;
  totalQuantityMT: number;
  totalGrossValue: number;
  saudaDeskCount: number;
  saudaDeskMT: number;
  checkPointCount: number;
  checkPointMT: number;
  finalPoCount: number;
  finalPoMT: number;
}

export interface PaymentOperationsVoucher {
  id: string;
  voucherNo: string;
  mrNo: string;
  poNo: string;
  date: string;
  month: string;
  financialYear: string;
  broker: string;
  individualBroker?: string;
  supplier: string;
  agency: string;
  area: string;
  grade: string;
  payableAmount: number;
  advancePaidAmt?: number;
  paidAmount: number;
  deductionAmount: number;
  gradeDownDeductionAmt?: number;
  premiumAmount: number;
  premiumRatePerQtl: number;
  quantityQtl: number;
  status: string;
}

export interface MillInspectionQualityRecord {
  id: string;
  mrNo: string;
  poNo: string;
  saudaNo: string;
  date: string;
  month: string;
  financialYear: string;
  broker: string;
  individualBroker?: string;
  supplier: string;
  agency: string;
  area: string;
  grade: string;
  arrivalGrade?: string;
  inspectionGrade?: string;
  isDaisee: boolean;
  seasonLabel: string;
  receivedMt: number;
  grossMt: number;
  estimatedValue: number;
  actualMoisture: number;
  moistureLimit: number;
  excessMoisture: number;
  gradeDownPct: number;
  dustPct: number;
  ncvPct: number;
  habijabiKg: number;
  chottaKg: number;
  ropesKg: number;
  habijabiChattaRopeKg: number;
  ctPct: number;
  moistureDeductionAmt?: number;
  gradeDownAmt?: number;
  dustDeductionAmt?: number;
  ncvDeductionAmt?: number;
  habijabiDeductionAmt?: number;
  chattaDeductionAmt?: number;
  ropeDeductionAmt?: number;
  ctDeductionAmt?: number;
  otherDeductionAmt?: number;
  totalDeductionAmt?: number;
  hasSettlement: boolean;
  hasMismatch: boolean;
  deliveryDelayDays?: number;
  deliveryPenaltyRate?: number;
  deliveryPenaltyAmount?: number;
}

export interface FinalArrivalMrRef {
  mrNo: string;
  tempArrivalNo?: string;
  poNo: string;
  date: string;
  month: string;
  financialYear: string;
  broker: string;
  individualBroker?: string;
  supplier: string;
  agency: string;
  area: string;
  grade: string;
  receivedMt?: number;
  lorryNo?: string;
  hasMillInspection: boolean;
}

export interface TemporaryArrivalRecord {
  id: string;
  tempNo: string;
  finalArrivalNo?: string;
  poNo: string;
  saudaNo: string;
  date: string;
  month: string;
  financialYear: string;
  broker: string;
  individualBroker?: string;
  supplier: string;
  agency: string;
  area: string;
  grade: string;
  weightMt: number;
  lorryNo: string;
  isPromoted: boolean;
  status: string;
}

export interface ShortExcessSummaryItem {
  poNo: string;
  saudaNo?: string;
  date: string;
  month: string;
  financialYear: string;
  broker: string;
  individualBroker?: string;
  supplier: string;
  agency: string;
  area: string;
  variationType: 'excess' | 'short' | 'within_tolerance';
  contractMt: number;
  totalReceivedMt: number;
  deductionQtyMt: number;
  saudaRate?: number;
  lastMrRate?: number;
  weightDeductionAmt?: number;
  rateDeductionAmt?: number;
  deductionAmount: number;
  policyLabel: string;
  isLocked?: boolean;
}

export interface AdvanceEligibleMrRecord {
  id: string;
  mrNo: string;
  poNo: string;
  saudaNo: string;
  date: string;
  month: string;
  financialYear: string;
  broker: string;
  individualBroker?: string;
  supplier: string;
  agency: string;
  area: string;
  grade: string;
  lorryNo: string;
  arrWtMt: number;
  materialValue: number;
  eligibleAdvancePct: number;
  eligibleAdvanceAmt: number;
  paidAdvanceAmt: number;
  pendingAdvanceAmt: number;
  mismatchStatus: string;
  advanceStatus: string;
}

export interface ApmcDetailRecord {
  id: string;
  mrNo: string;
  poNo: string;
  saudaNo: string;
  date: string;
  month: string;
  financialYear: string;
  broker: string;
  individualBroker?: string;
  supplier: string;
  agency: string;
  area: string;
  grade: string;
  weightMt: number;
  materialValue: number;
  challanApmc: number;
  actualApmc: number;
  apmcDiff: number;
  status: string;
}

export interface DeliveryClaimRecord {
  id: string;
  mrNo: string;
  tempArrivalNo?: string;
  poNo: string;
  saudaNo: string;
  date: string;
  month: string;
  financialYear: string;
  broker: string;
  individualBroker?: string;
  supplier: string;
  agency: string;
  area: string;
  grade: string;
  deliveryDueDate: string;
  arrivalDate: string;
  graceDays: number;
  detentionDays: number;
  weightMt: number;
  penaltyRate: number;
  claimAmt: number;
  isDelayed: boolean;
  remarks: string;
}

export interface SettlementRegisterRecord {
  id: string;
  mrNo: string;
  poNo: string;
  saudaNo: string;
  date: string;
  month: string;
  financialYear: string;
  broker: string;
  individualBroker?: string;
  supplier: string;
  agency: string;
  area: string;
  grade: string;
  weightMt: number;
  materialValue: number;
  moistureSett: number;
  gdSett: number;
  dustSett: number;
  deliveryClaimAmt?: number;
  shortExcessAmt: number;
  totalDeductionAmt: number;
  netPayableAmt: number;
  deductionType?: string;
  status: string;
}

export interface AuditExceptionItem {
  id: string;
  category: AuditExceptionCategory;
  recordRef: string;
  poNo: string;
  mrNo: string;
  date: string;
  month: string;
  financialYear: string;
  broker: string;
  individualBroker?: string;
  supplier: string;
  agency?: string;
  area?: string;
  grade?: string;
  amount: number;
  description: string;
  status: string;
}

export interface DashboardPipelineSummary {
  saudaCheckPointContracts: number;
  temporaryArrivalsCount: number;
  finalArrivalsCount: number;
  millInspectionCount: number;
  paymentVouchersCount: number;
  settlementCount: number;
  pendingFmrCount: number;
  pendingInspectionCount: number;
  pendingPaymentCount: number;
  pendingSettlementCount: number;
}

export interface ExecutiveOverviewMetrics {
  // Card 1: Contracted Volume (Sauda Check Point ONLY)
  contractedVolumeMT: number;
  scpPoCount: number;
  // Card 2: Purchase Value (Payment Operations Payable Amt)
  paymentPayableAmt: number;
  paymentVoucherCount: number;
  // Card 3: Disbursed Payment (Payment Operations Paid Amount)
  paymentPaidAmt: number;
  // Card 4: Total Premium (Payment Operations Premium)
  paymentPremiumAmt: number;
  paymentPremiumMrCount: number;
  // Card 5: Total Short & Excess Deductions (Sauda Check Point Extra & Short Weight & Rate Settlement)
  shortExcessDeductionAmt: number;
  shortExcessPoCount: number;
  // Card 6: Flagged Deals (Unique SCP Saudas present in Mill Inspection / Total SCP Saudas)
  scpInMillInspectionUniqueCount: number;
  scpTotalSaudaCount: number;
  // Sourcing Footprint (Sauda Check Point ONLY)
  scpUniqueSuppliers: number;
  scpUniqueBrokers: number;
  scpUniqueAgencies: number;
  scpUniqueAreas: number;
  scpUniqueGrades: number;
  // Backlog cards
  pendingArrivalCount: number;       // SCP POs NOT present in Mill Inspection
  inspectionPendingCount: number;    // Final Arrival - Mill Inspection
  finalArrivalCount?: number;        // Unique Final Arrival count
  millInspectionCount?: number;      // Unique Mill Inspection count
  settlementPendingCount: number;    // Mill Inspection POs NOT present in Settlement
}

export interface SystemReportDataset {
  transactions: ReportTransactionLine[];
  filtered: ReportTransactionLine[];
  allPoSummary: AllPoSummary;
  paymentOperations?: PaymentOperationsVoucher[];
  filteredPaymentOperations?: PaymentOperationsVoucher[];
  millInspections?: MillInspectionQualityRecord[];
  filteredMillInspections?: MillInspectionQualityRecord[];
  finalArrivalMrs?: FinalArrivalMrRef[];
  filteredFinalArrivalMrs?: FinalArrivalMrRef[];
  temporaryArrivals?: TemporaryArrivalRecord[];
  filteredTemporaryArrivals?: TemporaryArrivalRecord[];
  shortExcessItems?: ShortExcessSummaryItem[];
  filteredShortExcessItems?: ShortExcessSummaryItem[];
  advanceEligibleMrs?: AdvanceEligibleMrRecord[];
  filteredAdvanceEligibleMrs?: AdvanceEligibleMrRecord[];
  apmcDetails?: ApmcDetailRecord[];
  filteredApmcDetails?: ApmcDetailRecord[];
  deliveryClaims?: DeliveryClaimRecord[];
  filteredDeliveryClaims?: DeliveryClaimRecord[];
  settlementRegister?: SettlementRegisterRecord[];
  filteredSettlementRegister?: SettlementRegisterRecord[];
  auditExceptions?: AuditExceptionItem[];
  filteredAuditExceptions?: AuditExceptionItem[];
  brokerGroupMap?: Record<string, BrokerGroupAssociation>;
  dataStatus?: DataCompletenessStatus;
  dashboardPipeline?: DashboardPipelineSummary;
  executiveOverview?: ExecutiveOverviewMetrics;
  arrivalReportMrs?: ArrivalReportMrGroup[];
  moistureReportMrs?: MoistureReportMrGroup[];
  arrCumInspRows?: ArrCumInspReportRow[];
  brokerSettlementMap: Record<string, {
    moistureClaim: number;
    moistureSett: number;
    dustClaim: number;
    dustSett: number;
    gradedownClaim: number;
    gradedownSett: number;
    shortExcess: number;
    otherDeductionAmount?: number;
    deductionTypes?: string[];
    allDeductionValue: number;
    moistCount?: number;
    dustCount?: number;
    gdCount?: number;
    inspMoistSum?: number;
    inspMoistCount?: number;
    inspDustSum?: number;
    inspDustCount?: number;
    inspGdSum?: number;
    inspGdCount?: number;
    moistureSettAvg?: number;
    dustSettAvg?: number;
    gradedownSettAvg?: number;
    details: any[];
  }>;
  masterLists: {
    brokers: string[];
    individualBrokers?: string[];
    suppliers: string[];
    agencies: string[];
    areas: string[];
    grades: string[];
    months: string[];
    financialYears: string[];
    saudas: string[];
    pos: string[];
  };
  metrics: {
    // Business Summary (A)
    totalBusinessValue: number;
    totalQuantityMT: number;
    totalPOCount: number;
    totalSaudaCount: number;
    totalSupplierCount: number;
    totalBrokerCount: number;
    totalAgencyCount: number;
    totalAreaCount: number;
    totalGradeCount: number;

    // Financial Summary (B)
    totalPurchaseValue: number;
    totalPremium: number;
    premiumMRCount: number;
    totalDeduction: number;
    totalClaim: number;
    totalSettlement: number;
    totalPayment: number;
    grossProfit: number;
    netProfit: number;
    totalLoss: number;
    nonProfitableBusiness: number;
    profitMarginPct: number;
    weightedPurchaseRate: number;
    weightedBaseRate: number;

    // Operational Summary (C)
    saudaPendingCount: number;
    temporaryArrivalPendingCount: number;
    finalArrivalPendingCount: number;
    millInspectionPendingCount: number;
    paymentPendingCount: number;
    settlementPendingCount: number;
    pendingDeliveryMT: number;
    arrivedMT: number;

    // Exception Summary (D)
    abnormalCount: number;
    highDeductionCount: number;
    highPremiumCount: number;
    highMoistureCount: number;
    gradeDownCount: number;
    highClaimCount: number;
    lossMakingCount: number;
    delayedCount: number;
    profitableCount: number;
    breakEvenCount: number;
  };
}

export interface ArrivalReportDetailLine {
  srlNo: number;
  agency: string;
  marks: string;
  stockGradeName: string;
  arrivalGrade: string;
  finalReceiptWtMt: number;
  quantity: number | null;
  unit: string;
}

export interface ArrivalReportMrGroup {
  mrKey: string;
  mrNoRaw: string;
  arrivalNoDisplay: string;
  mrNumericSort: number;
  lorryNo: string;
  tempArrivalDate: string;
  tempArrivalDateDisplay: string;
  tempArrivalNo?: string;
  millInspectionDate: string;
  month: string;
  financialYear: string;
  poNo: string;
  masterBroker: string;
  individualBroker: string;
  brokerName: string;
  supplierName: string;
  brokerSupplierLines: string[];
  hasCommonAgency: boolean;
  commonAgency: string;
  uniqueAgencies: string[];
  uniqueMarks: string[];
  uniqueGrades: string[];
  uniqueUnits: string[];
  details: ArrivalReportDetailLine[];
  totalWeightMt: number;
  totalBalesQty: number;
  looseWeightMt: number;
  unitTotals: Record<string, number>;
  subtotalQtyDisplay: string;
  remarks: string;
  searchBlob: string;
}

export interface ArrivalReportFilterCriteria {
  searchQuery?: string;
  financialYear?: string;
  dateFrom?: string;
  dateTo?: string;
  mrNo?: string;
  lorryNo?: string;
  poNo?: string;
  broker?: string;
  supplier?: string;
  agency?: string;
  marks?: string;
  grade?: string;
  unit?: string;
  sortBy?: 'date_asc' | 'date_desc' | 'mr_asc' | 'mr_desc' | 'wt_desc';
}

export interface MoistureReportDetailLine {
  srlNo: number;
  area: string;
  grade: string;
  grossWtMt: number;
  finalWtMt: number;
  lorryAvgMoisture: number | null;
  inspAvgMoisture: number | null;
}

export interface MoistureReportMrGroup {
  mrKey: string;
  mrNoRaw: string;
  mrNoDisplay: string;
  mrNumericSort: number;
  mrDate: string;
  mrDateDisplay: string;
  arrivalNoDisplay: string;
  arrivalDate: string;
  arrivalDateDisplay: string;
  supplierName: string;
  masterBroker: string;
  poNo: string;
  month: string;
  financialYear: string;
  uniqueAreas: string[];
  uniqueGrades: string[];
  details: MoistureReportDetailLine[];
  totalGrossWtMt: number;
  totalFinalWtMt: number;
  avgLorryMoisture: number | null;
  avgInspMoisture: number | null;
  searchBlob: string;
}

export interface MoistureReportFilterCriteria {
  searchQuery?: string;
  financialYear?: string;
  dateBy?: 'mr' | 'arrival';
  dateFrom?: string;
  dateTo?: string;
  mrNo?: string;
  arrivalNo?: string;
  supplier?: string;
  broker?: string;
  area?: string;
  grade?: string;
  sortBy?: 'date_desc' | 'date_asc' | 'mr_asc' | 'mr_desc' | 'lorry_desc' | 'insp_desc' | 'wt_desc';
}

export interface ArrCumInspReportRow {
  mrKey: string;
  mrNoRaw: string;
  mrNoDisplay: string;
  mrNumericSort: number;
  arrivalDate: string;
  arrivalDateDisplay: string;
  mrDate: string;
  mrDateDisplay: string;
  lorryNo: string;
  areaDisplay: string;
  uniqueAreas: string[];
  agencyDisplay: string;
  uniqueAgencies: string[];
  marksDisplay: string;
  uniqueMarks: string[];
  quantity: number | null;
  unitDisplay: string;
  gradeDisplay: string;
  uniqueGrades: string[];
  sellerName: string;
  masterBroker: string;
  poNo: string;
  reportBreakdown: string;
  inspReading: number | null;
  spikeReading: number | null;
  claimMoisture: number | null;
  habiJabiQtl: number | null;
  wtTons: number;
  month: string;
  financialYear: string;
  searchBlob: string;
}

export interface ArrCumInspFilterCriteria {
  searchQuery?: string;
  financialYear?: string;
  dateBy?: 'arrival' | 'mr';
  dateFrom?: string;
  dateTo?: string;
  mrNo?: string;
  lorryNo?: string;
  supplier?: string;
  broker?: string;
  area?: string;
  grade?: string;
  sortBy?: 'date_desc' | 'date_asc' | 'mr_asc' | 'mr_desc' | 'insp_desc' | 'spike_desc' | 'wt_desc';
}


