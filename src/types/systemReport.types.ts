export type FinancialUnit = 'INR' | 'THOUSANDS' | 'LAKHS' | 'CRORES';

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
  | 'area'
  | 'agency'
  | 'grade'
  | 'month'
  | 'date'
  | 'saudaNo'
  | 'poNo'
  | 'mrNo';

export interface PoItemLine {
  srlNo?: number | string;
  agency: string;
  area: string;
  grade: string;
  quantityMT: number;
  rate: number;
  value: number;
}

export interface ReportTransactionLine {
  txnId: string;
  saudaNo: string;
  poNo: string;
  date: string;
  month: string;
  financialYear: string;
  supplier: string;
  broker: string; // Master Broker (Mandatory global grouping key)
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
  poItemLines?: PoItemLine[];
  hasMissingDate?: boolean;
}

export interface ReportFilterCriteria {
  quickDatePreset?: QuickDatePreset;
  dateFrom?: string;
  dateTo?: string;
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
  deliveryStatus?: string;
  arrivalStatus?: string;
  inspectionStatus?: string;
  paymentStatus?: string;
  settlementStatus?: string;
  deductionType?: string;
  rating?: string;
  searchQuery?: string;
  multiBrokers?: string[];
  multiSuppliers?: string[];
  multiAreas?: string[];
  multiAgencies?: string[];
  multiGrades?: string[];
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
  saudaNo?: string;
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
  paidAmount: number;
  advancePaidAmt?: number;
  deductionAmount: number;
  premiumAmount: number;
  premiumRatePerQtl: number;
  quantityQtl: number;
  status: string;
  hasMissingDate?: boolean;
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
  stockGrade?: string;
  lorryNo?: string;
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
  deductionTypes?: string[];
  hasSettlement: boolean;
  hasMismatch: boolean;
  hasMissingDate?: boolean;
}

export interface FinalArrivalMrRef {
  mrNo: string;
  tempArrivalNo?: string;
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
  grade: string;
  receivedMt?: number;
  lorryNo?: string;
  hasMillInspection: boolean;
  hasMissingDate?: boolean;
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
  hasMissingDate?: boolean;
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
  rateDiff?: number;
  weightDeductionAmt?: number;
  rateDeductionAmt?: number;
  deductionAmount: number;
  policyLabel: string;
  isLocked?: boolean;
}

export interface AdvanceEligibleMrRecord {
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
  arrWtQtl: number;
  materialValue: number;
  eligibleAdvancePct: number;
  eligibleAdvanceAmt: number;
  paidAdvanceAmt: number;
  pendingAdvanceAmt: number;
  mismatchStatus: string;
  advanceStatus: string;
}

export interface ApmcDetailRecord {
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
  mrNo: string;
  tempArrivalNo: string;
  poNo: string;
  saudaNo: string;
  date: string;
  month: string;
  financialYear: string;
  poDate: string;
  deliveryDueDate: string;
  arrivalDate: string;
  graceDays: number;
  broker: string;
  individualBroker?: string;
  supplier: string;
  agency: string;
  area: string;
  grade: string;
  weightQtl: number;
  weightMt: number;
  penaltyRate: number;
  detentionDays: number;
  claimAmt: number;
  isDelayed: boolean;
  remarks: string;
}

export interface SettlementRegisterRecord {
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
  moistureClaim: number;
  moistureSett: number;
  dustClaim: number;
  dustSett: number;
  gdClaim: number;
  gdSett: number;
  shortExcessAmt: number;
  otherDeductionAmt: number;
  totalDeductionAmt: number;
  netPayableAmt: number;
  deductionType: string;
  lorryNo: string;
  status: string;
}

export type AuditExceptionCategory =
  | 'rate_mismatch'
  | 'qty_mismatch'
  | 'payment_mismatch'
  | 'settlement_mismatch'
  | 'duplicate_txn'
  | 'missing_txn'
  | 'unlinked_po'
  | 'unlinked_mr';

export interface AuditExceptionItem {
  id: string;
  category: AuditExceptionCategory;
  recordRef: string;
  poNo: string;
  mrNo: string;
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
  amount: number;
  description: string;
  status: string;
}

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
  inspectionPendingCount: number;    // Unmatched eligible Final Arrival MRs not yet in Mill Inspection
  finalArrivalCount?: number;        // Unique Final Arrival count
  millInspectionCount?: number;      // Unique Mill Inspection count
  settlementPendingCount: number;    // Mill Inspection MRs/POs NOT present in Settlement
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
