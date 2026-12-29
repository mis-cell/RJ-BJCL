import { ReportGroupDimension } from '../../types/systemReport.types';

export type ReportWorkspaceType =
  | 'executive_overview'
  | 'broker_ranking'
  | 'management_comparison'
  | 'subject_analytics'
  | 'operational_report'
  | 'exception_audit'
  | 'custom_builder'
  | 'arrival_report'
  | 'moisture_skeleton'
  | 'arr_cum_insp'
  | 'broker_ledger'
  | 'mis_report';

export type FilterFieldKey =
  | 'financialYear'
  | 'dateRange'
  | 'broker'
  | 'individualBroker'
  | 'supplier'
  | 'area'
  | 'agency'
  | 'grade'
  | 'sauda'
  | 'po'
  | 'mrNo'
  | 'voucherNo'
  | 'arrivalStatus'
  | 'inspectionStatus'
  | 'paymentStatus'
  | 'settlementStatus'
  | 'deductionType'
  | 'rating';

export interface ReportDefinition {
  id: string;
  categoryId: string;
  title: string;
  workspace: ReportWorkspaceType;
  subjectKey: string;
  allowedGroupBy: ReportGroupDimension[];
  defaultGroupBy: ReportGroupDimension;
  filterKeys: FilterFieldKey[];
}

export interface ReportCategoryDefinition {
  id: string;
  code: string;
  label: string;
  reports: ReportDefinition[];
}

const STANDARD_PURCHASE_DIMS: ReportGroupDimension[] = [
  'broker',
  'individualBroker',
  'supplier',
  'area',
  'agency',
  'grade',
  'month',
  'date',
  'saudaNo',
  'poNo'
];

const QUALITY_DIMS: ReportGroupDimension[] = [
  'broker',
  'individualBroker',
  'supplier',
  'area',
  'agency',
  'grade',
  'month',
  'poNo',
  'mrNo'
];

const PAYMENT_DIMS: ReportGroupDimension[] = [
  'broker',
  'individualBroker',
  'supplier',
  'agency',
  'month',
  'poNo',
  'mrNo'
];

const ARRIVAL_DIMS: ReportGroupDimension[] = [
  'broker',
  'individualBroker',
  'supplier',
  'area',
  'agency',
  'grade',
  'month',
  'date',
  'poNo',
  'mrNo'
];

const CORE_FILTERS: FilterFieldKey[] = [
  'financialYear',
  'dateRange',
  'broker',
  'individualBroker',
  'supplier',
  'area',
  'agency',
  'grade',
  'sauda',
  'po'
];

const QUALITY_FILTERS: FilterFieldKey[] = [
  'financialYear',
  'dateRange',
  'broker',
  'individualBroker',
  'supplier',
  'area',
  'agency',
  'grade',
  'po',
  'mrNo'
];

const PAYMENT_FILTERS: FilterFieldKey[] = [
  'financialYear',
  'dateRange',
  'broker',
  'individualBroker',
  'supplier',
  'agency',
  'po',
  'mrNo',
  'voucherNo',
  'paymentStatus'
];

export const REPORT_CATEGORIES: ReportCategoryDefinition[] = [
  {
    id: 'management',
    code: '01',
    label: 'Management Reports',
    reports: [
      {
        id: 'executive_overview',
        categoryId: 'management',
        title: 'Executive Overview',
        workspace: 'executive_overview',
        subjectKey: 'executive_overview',
        allowedGroupBy: [],
        defaultGroupBy: 'broker',
        filterKeys: ['financialYear', 'dateRange', 'broker', 'supplier', 'area', 'agency', 'grade']
      },
      {
        id: 'daily_management',
        categoryId: 'management',
        title: 'Daily Management Report',
        workspace: 'management_comparison',
        subjectKey: 'daily_management',
        allowedGroupBy: [],
        defaultGroupBy: 'date',
        filterKeys: ['financialYear', 'dateRange', 'broker', 'supplier', 'area', 'agency']
      },
      {
        id: 'monthly_performance',
        categoryId: 'management',
        title: 'Monthly Performance',
        workspace: 'management_comparison',
        subjectKey: 'monthly_performance',
        allowedGroupBy: [],
        defaultGroupBy: 'month',
        filterKeys: ['financialYear', 'dateRange', 'broker', 'supplier', 'area', 'agency', 'grade']
      },
      {
        id: 'fy_summary',
        categoryId: 'management',
        title: 'Financial Year Summary',
        workspace: 'management_comparison',
        subjectKey: 'fy_summary',
        allowedGroupBy: [],
        defaultGroupBy: 'month',
        filterKeys: ['broker', 'supplier', 'area', 'agency', 'grade']
      },
      {
        id: 'period_comparison',
        categoryId: 'management',
        title: 'Period Comparison',
        workspace: 'management_comparison',
        subjectKey: 'period_comparison',
        allowedGroupBy: [],
        defaultGroupBy: 'month',
        filterKeys: ['broker', 'supplier', 'area', 'agency', 'grade']
      },
      {
        id: 'management_exceptions',
        categoryId: 'management',
        title: 'Management Exceptions',
        workspace: 'exception_audit',
        subjectKey: 'abnormal_summary',
        allowedGroupBy: [],
        defaultGroupBy: 'broker',
        filterKeys: CORE_FILTERS
      }
    ]
  },
  {
    id: 'purchase',
    code: '02',
    label: 'Purchase Reports',
    reports: [
      { id: 'sauda_wise', categoryId: 'purchase', title: 'Sauda Wise Report', workspace: 'subject_analytics', subjectKey: 'sauda_wise', allowedGroupBy: ['saudaNo', 'broker', 'supplier', 'month'], defaultGroupBy: 'saudaNo', filterKeys: CORE_FILTERS },
      { id: 'sauda_checkpoint', categoryId: 'purchase', title: 'Sauda Check Point Report', workspace: 'subject_analytics', subjectKey: 'sauda_checkpoint', allowedGroupBy: STANDARD_PURCHASE_DIMS, defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'po_register', categoryId: 'purchase', title: 'Purchase Order Register', workspace: 'subject_analytics', subjectKey: 'po_register', allowedGroupBy: ['poNo', 'broker', 'supplier', 'area', 'agency', 'grade', 'month'], defaultGroupBy: 'poNo', filterKeys: CORE_FILTERS },
      { id: 'purchase_qty_analysis', categoryId: 'purchase', title: 'Purchase Quantity Analysis', workspace: 'subject_analytics', subjectKey: 'purchase_qty', allowedGroupBy: STANDARD_PURCHASE_DIMS, defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'purchase_value_analysis', categoryId: 'purchase', title: 'Purchase Value Analysis', workspace: 'subject_analytics', subjectKey: 'purchase_value', allowedGroupBy: STANDARD_PURCHASE_DIMS, defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'purchase_rate_analysis', categoryId: 'purchase', title: 'Purchase Rate Analysis', workspace: 'subject_analytics', subjectKey: 'purchase_rate', allowedGroupBy: STANDARD_PURCHASE_DIMS, defaultGroupBy: 'grade', filterKeys: CORE_FILTERS },
      { id: 'contract_completion', categoryId: 'purchase', title: 'Contract Completion', workspace: 'subject_analytics', subjectKey: 'contract_completion', allowedGroupBy: ['broker', 'supplier', 'area', 'grade', 'month', 'poNo'], defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'procurement_pipeline', categoryId: 'purchase', title: 'Checkpoints Pipeline', workspace: 'subject_analytics', subjectKey: 'procurement_pipeline', allowedGroupBy: ['broker', 'supplier', 'month', 'poNo'], defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'arr_cum_insp', categoryId: 'purchase', title: 'ARR Cum INSP', workspace: 'arr_cum_insp', subjectKey: 'arr_cum_insp', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: [] },
      { id: 'broker_ledger', categoryId: 'purchase', title: 'Broker Ledger', workspace: 'broker_ledger', subjectKey: 'broker_ledger', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: ['financialYear', 'dateRange', 'broker', 'individualBroker', 'supplier', 'area', 'agency', 'grade'] },
      { id: 'mis_report', categoryId: 'purchase', title: 'MIS Report', workspace: 'mis_report', subjectKey: 'mis_report', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: ['financialYear', 'dateRange', 'broker', 'individualBroker', 'supplier', 'area', 'agency', 'grade'] }
    ]
  },
  {
    id: 'broker',
    code: '03',
    label: 'Broker Reports',
    reports: [
      { id: 'business_dimensions', categoryId: 'broker', title: 'Business & Dimensions', workspace: 'subject_analytics', subjectKey: 'purchase_summary', allowedGroupBy: STANDARD_PURCHASE_DIMS, defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'master_broker_summary', categoryId: 'broker', title: 'Master Broker Summary', workspace: 'subject_analytics', subjectKey: 'purchase_summary', allowedGroupBy: ['broker', 'individualBroker'], defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'broker_ranking', categoryId: 'broker', title: 'Broker Ranking', workspace: 'broker_ranking', subjectKey: 'broker_ranking', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: ['financialYear', 'dateRange', 'broker', 'individualBroker', 'supplier', 'area', 'agency', 'grade', 'rating'] },
      { id: 'broker_purchase', categoryId: 'broker', title: 'Broker Wise Purchase', workspace: 'subject_analytics', subjectKey: 'purchase_summary', allowedGroupBy: ['broker', 'individualBroker', 'month', 'grade'], defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'broker_arrival', categoryId: 'broker', title: 'Broker Wise Arrival', workspace: 'subject_analytics', subjectKey: 'arrival_summary', allowedGroupBy: ARRIVAL_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'broker_premium', categoryId: 'broker', title: 'Broker Wise Premium', workspace: 'subject_analytics', subjectKey: 'premium_report', allowedGroupBy: PAYMENT_DIMS, defaultGroupBy: 'broker', filterKeys: PAYMENT_FILTERS },
      { id: 'broker_quality', categoryId: 'broker', title: 'Broker Wise Quality', workspace: 'subject_analytics', subjectKey: 'consolidated_quality', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'broker_grade_down', categoryId: 'broker', title: 'Broker Wise Grade Down', workspace: 'subject_analytics', subjectKey: 'grade_down', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'broker_moisture', categoryId: 'broker', title: 'Broker Wise Moisture', workspace: 'subject_analytics', subjectKey: 'moisture', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'broker_payment', categoryId: 'broker', title: 'Broker Wise Payment', workspace: 'subject_analytics', subjectKey: 'payment_summary', allowedGroupBy: PAYMENT_DIMS, defaultGroupBy: 'broker', filterKeys: PAYMENT_FILTERS },
      { id: 'broker_deduction', categoryId: 'broker', title: 'Broker Wise Deduction', workspace: 'subject_analytics', subjectKey: 'total_deduction', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: [...QUALITY_FILTERS, 'deductionType'] },
      { id: 'broker_delivery', categoryId: 'broker', title: 'Broker Wise Delivery', workspace: 'subject_analytics', subjectKey: 'delivery_delay', allowedGroupBy: ARRIVAL_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'broker_outstanding', categoryId: 'broker', title: 'Broker Wise Outstanding', workspace: 'subject_analytics', subjectKey: 'outstanding_po', allowedGroupBy: STANDARD_PURCHASE_DIMS, defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'broker_comparison', categoryId: 'broker', title: 'Broker Comparison', workspace: 'subject_analytics', subjectKey: 'broker_comparison', allowedGroupBy: ['broker', 'individualBroker'], defaultGroupBy: 'broker', filterKeys: CORE_FILTERS }
    ]
  },
  {
    id: 'supplier',
    code: '04',
    label: 'Supplier Reports',
    reports: [
      { id: 'supplier_summary', categoryId: 'supplier', title: 'Supplier Summary', workspace: 'subject_analytics', subjectKey: 'purchase_summary', allowedGroupBy: ['supplier', 'broker', 'area', 'grade'], defaultGroupBy: 'supplier', filterKeys: CORE_FILTERS },
      { id: 'supplier_purchase', categoryId: 'supplier', title: 'Supplier Wise Purchase', workspace: 'subject_analytics', subjectKey: 'purchase_summary', allowedGroupBy: ['supplier', 'broker', 'month', 'grade'], defaultGroupBy: 'supplier', filterKeys: CORE_FILTERS },
      { id: 'supplier_arrival', categoryId: 'supplier', title: 'Supplier Wise Arrival', workspace: 'subject_analytics', subjectKey: 'arrival_summary', allowedGroupBy: ARRIVAL_DIMS, defaultGroupBy: 'supplier', filterKeys: QUALITY_FILTERS },
      { id: 'supplier_quality', categoryId: 'supplier', title: 'Supplier Wise Quality', workspace: 'subject_analytics', subjectKey: 'consolidated_quality', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'supplier', filterKeys: QUALITY_FILTERS },
      { id: 'supplier_payment', categoryId: 'supplier', title: 'Supplier Wise Payment', workspace: 'subject_analytics', subjectKey: 'payment_summary', allowedGroupBy: PAYMENT_DIMS, defaultGroupBy: 'supplier', filterKeys: PAYMENT_FILTERS },
      { id: 'supplier_deduction', categoryId: 'supplier', title: 'Supplier Wise Deduction', workspace: 'subject_analytics', subjectKey: 'total_deduction', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'supplier', filterKeys: [...QUALITY_FILTERS, 'deductionType'] },
      { id: 'supplier_outstanding', categoryId: 'supplier', title: 'Supplier Wise Outstanding', workspace: 'subject_analytics', subjectKey: 'outstanding_po', allowedGroupBy: STANDARD_PURCHASE_DIMS, defaultGroupBy: 'supplier', filterKeys: CORE_FILTERS },
      { id: 'supplier_ranking', categoryId: 'supplier', title: 'Supplier Ranking', workspace: 'subject_analytics', subjectKey: 'supplier_ranking', allowedGroupBy: [], defaultGroupBy: 'supplier', filterKeys: [...QUALITY_FILTERS, 'rating'] }
    ]
  },
  {
    id: 'area_agency',
    code: '05',
    label: 'Area & Agency Reports',
    reports: [
      { id: 'area_purchase', categoryId: 'area_agency', title: 'Area Wise Purchase', workspace: 'subject_analytics', subjectKey: 'purchase_summary', allowedGroupBy: ['area', 'broker', 'supplier', 'grade', 'month'], defaultGroupBy: 'area', filterKeys: CORE_FILTERS },
      { id: 'area_arrival', categoryId: 'area_agency', title: 'Area Wise Arrival', workspace: 'subject_analytics', subjectKey: 'arrival_summary', allowedGroupBy: ARRIVAL_DIMS, defaultGroupBy: 'area', filterKeys: QUALITY_FILTERS },
      { id: 'area_rate', categoryId: 'area_agency', title: 'Area Wise Rate', workspace: 'subject_analytics', subjectKey: 'purchase_rate', allowedGroupBy: ['area', 'grade', 'broker', 'month'], defaultGroupBy: 'area', filterKeys: CORE_FILTERS },
      { id: 'area_quality', categoryId: 'area_agency', title: 'Area Wise Quality', workspace: 'subject_analytics', subjectKey: 'consolidated_quality', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'area', filterKeys: QUALITY_FILTERS },
      { id: 'area_contribution', categoryId: 'area_agency', title: 'Area Wise Contribution', workspace: 'subject_analytics', subjectKey: 'area_contribution', allowedGroupBy: ['area', 'grade', 'broker'], defaultGroupBy: 'area', filterKeys: CORE_FILTERS },
      { id: 'agency_purchase', categoryId: 'area_agency', title: 'Agency Wise Purchase', workspace: 'subject_analytics', subjectKey: 'purchase_summary', allowedGroupBy: ['agency', 'broker', 'area', 'grade', 'month'], defaultGroupBy: 'agency', filterKeys: CORE_FILTERS },
      { id: 'agency_arrival', categoryId: 'area_agency', title: 'Agency Wise Arrival', workspace: 'subject_analytics', subjectKey: 'arrival_summary', allowedGroupBy: ARRIVAL_DIMS, defaultGroupBy: 'agency', filterKeys: QUALITY_FILTERS },
      { id: 'agency_performance', categoryId: 'area_agency', title: 'Agency Performance', workspace: 'subject_analytics', subjectKey: 'consolidated_quality', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'agency', filterKeys: QUALITY_FILTERS }
    ]
  },
  {
    id: 'grade_quality',
    code: '06',
    label: 'Grade & Quality Reports',
    reports: [
      { id: 'grade_purchase', categoryId: 'grade_quality', title: 'Grade Wise Purchase', workspace: 'subject_analytics', subjectKey: 'purchase_summary', allowedGroupBy: ['grade', 'broker', 'area', 'agency', 'month'], defaultGroupBy: 'grade', filterKeys: CORE_FILTERS },
      { id: 'grade_arrival', categoryId: 'grade_quality', title: 'Grade Wise Arrival', workspace: 'subject_analytics', subjectKey: 'arrival_summary', allowedGroupBy: ARRIVAL_DIMS, defaultGroupBy: 'grade', filterKeys: QUALITY_FILTERS },
      { id: 'grade_rate', categoryId: 'grade_quality', title: 'Grade Wise Rate', workspace: 'subject_analytics', subjectKey: 'purchase_rate', allowedGroupBy: ['grade', 'area', 'broker', 'month'], defaultGroupBy: 'grade', filterKeys: CORE_FILTERS },
      { id: 'grade_down_wise', categoryId: 'grade_quality', title: 'Grade Down Wise Report', workspace: 'operational_report', subjectKey: 'grade_down_wise', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'moisture_report', categoryId: 'grade_quality', title: 'Moisture Report', workspace: 'subject_analytics', subjectKey: 'moisture', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'dust_report', categoryId: 'grade_quality', title: 'Dust Report', workspace: 'subject_analytics', subjectKey: 'dust', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'ncv_report', categoryId: 'grade_quality', title: 'NCV Report', workspace: 'subject_analytics', subjectKey: 'ncv', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'habijabi_report', categoryId: 'grade_quality', title: 'Habijabi Report', workspace: 'subject_analytics', subjectKey: 'habijabi', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'chatta_report', categoryId: 'grade_quality', title: 'Chatta Report', workspace: 'subject_analytics', subjectKey: 'chatta', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'rope_report', categoryId: 'grade_quality', title: 'Rope Report', workspace: 'subject_analytics', subjectKey: 'rope', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'ct_report', categoryId: 'grade_quality', title: 'CT Report', workspace: 'subject_analytics', subjectKey: 'ct', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'quality_deduction', categoryId: 'grade_quality', title: 'Quality Deduction', workspace: 'subject_analytics', subjectKey: 'quality_deduction', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'consolidated_quality', categoryId: 'grade_quality', title: 'Consolidated Quality Analysis', workspace: 'subject_analytics', subjectKey: 'consolidated_quality', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS }
    ]
  },
  {
    id: 'arrival_delivery',
    code: '07',
    label: 'Arrival & Delivery Reports',
    reports: [
      { id: 'temporary_arrival', categoryId: 'arrival_delivery', title: 'Temporary Arrival', workspace: 'subject_analytics', subjectKey: 'temporary_arrival', allowedGroupBy: ['broker', 'supplier', 'area', 'grade', 'month', 'date'], defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'final_arrival', categoryId: 'arrival_delivery', title: 'Final Arrival', workspace: 'subject_analytics', subjectKey: 'final_arrival', allowedGroupBy: ARRIVAL_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'mr_wise_arrival', categoryId: 'arrival_delivery', title: 'MR Wise Arrival', workspace: 'subject_analytics', subjectKey: 'final_arrival', allowedGroupBy: ['mrNo', 'broker', 'supplier', 'poNo'], defaultGroupBy: 'mrNo', filterKeys: QUALITY_FILTERS },
      { id: 'pending_arrival', categoryId: 'arrival_delivery', title: 'Pending Arrival', workspace: 'subject_analytics', subjectKey: 'outstanding_po', allowedGroupBy: STANDARD_PURCHASE_DIMS, defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'pending_inspection', categoryId: 'arrival_delivery', title: 'Pending Inspection', workspace: 'subject_analytics', subjectKey: 'pending_inspection', allowedGroupBy: ARRIVAL_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'in_transit_material', categoryId: 'arrival_delivery', title: 'In-Transit Material', workspace: 'subject_analytics', subjectKey: 'in_transit', allowedGroupBy: ['broker', 'supplier', 'area', 'grade', 'date'], defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'delivery_delay', categoryId: 'arrival_delivery', title: 'Delivery Delay', workspace: 'subject_analytics', subjectKey: 'delivery_delay', allowedGroupBy: ARRIVAL_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'mr_delivery_claim', categoryId: 'arrival_delivery', title: 'MR Wise Delivery Claim', workspace: 'operational_report', subjectKey: 'mr_delivery_claim', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'delivery_compliance', categoryId: 'arrival_delivery', title: 'Delivery Compliance', workspace: 'subject_analytics', subjectKey: 'delivery_delay', allowedGroupBy: ARRIVAL_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'arrival_reconciliation', categoryId: 'arrival_delivery', title: 'Arrival Reconciliation', workspace: 'subject_analytics', subjectKey: 'arrival_summary', allowedGroupBy: ARRIVAL_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'arrival_report', categoryId: 'arrival_delivery', title: 'Arrival Report', workspace: 'arrival_report', subjectKey: 'arrival_report', allowedGroupBy: [], defaultGroupBy: 'mrNo', filterKeys: [] }
    ]
  },
  {
    id: 'financial',
    code: '08',
    label: 'Financial Reports',
    reports: [
      { id: 'purchase_value_summary', categoryId: 'financial', title: 'Purchase Value Summary', workspace: 'subject_analytics', subjectKey: 'purchase_value', allowedGroupBy: STANDARD_PURCHASE_DIMS, defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'payment_summary', categoryId: 'financial', title: 'Payment Summary', workspace: 'subject_analytics', subjectKey: 'payment_summary', allowedGroupBy: PAYMENT_DIMS, defaultGroupBy: 'broker', filterKeys: PAYMENT_FILTERS },
      { id: 'payment_register', categoryId: 'financial', title: 'Payment Register', workspace: 'subject_analytics', subjectKey: 'payment_register', allowedGroupBy: PAYMENT_DIMS, defaultGroupBy: 'poNo', filterKeys: PAYMENT_FILTERS },
      { id: 'mr_advance_eligible', categoryId: 'financial', title: 'MR Eligible for Advance', workspace: 'operational_report', subjectKey: 'mr_advance_eligible', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: PAYMENT_FILTERS },
      { id: 'advance_payment', categoryId: 'financial', title: 'Advance Payment', workspace: 'subject_analytics', subjectKey: 'advance_report', allowedGroupBy: PAYMENT_DIMS, defaultGroupBy: 'broker', filterKeys: PAYMENT_FILTERS },
      { id: 'outstanding_payment', categoryId: 'financial', title: 'Outstanding Payment', workspace: 'subject_analytics', subjectKey: 'outstanding_payment', allowedGroupBy: PAYMENT_DIMS, defaultGroupBy: 'broker', filterKeys: PAYMENT_FILTERS },
      { id: 'settlement_register', categoryId: 'financial', title: 'Settlement Register', workspace: 'subject_analytics', subjectKey: 'settlement_report', allowedGroupBy: ['broker', 'supplier', 'mrNo', 'poNo', 'month'], defaultGroupBy: 'broker', filterKeys: [...PAYMENT_FILTERS, 'settlementStatus'] },
      { id: 'pending_settlement', categoryId: 'financial', title: 'Pending Settlement', workspace: 'subject_analytics', subjectKey: 'pending_settlement', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: [...QUALITY_FILTERS, 'settlementStatus'] },
      { id: 'premium_analysis', categoryId: 'financial', title: 'Premium', workspace: 'subject_analytics', subjectKey: 'premium_report', allowedGroupBy: PAYMENT_DIMS, defaultGroupBy: 'broker', filterKeys: PAYMENT_FILTERS },
      { id: 'mr_apmc_details', categoryId: 'financial', title: 'MR Wise APMC Details', workspace: 'operational_report', subjectKey: 'mr_apmc_details', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'effective_purchase_cost', categoryId: 'financial', title: 'Effective Purchase Cost', workspace: 'subject_analytics', subjectKey: 'effective_cost', allowedGroupBy: STANDARD_PURCHASE_DIMS, defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'financial_reconciliation', categoryId: 'financial', title: 'Financial Reconciliation', workspace: 'subject_analytics', subjectKey: 'effective_cost', allowedGroupBy: ['broker', 'supplier', 'month', 'poNo'], defaultGroupBy: 'broker', filterKeys: PAYMENT_FILTERS }
    ]
  },
  {
    id: 'deduction_claim',
    code: '09',
    label: 'Deduction & Claim Reports',
    reports: [
      { id: 'short_excess_deduction', categoryId: 'deduction_claim', title: 'Short & Excess Deduction', workspace: 'operational_report', subjectKey: 'short_excess_deduction', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'weight_deduction', categoryId: 'deduction_claim', title: 'Weight Deduction', workspace: 'subject_analytics', subjectKey: 'weight_deduction', allowedGroupBy: ['broker', 'supplier', 'month', 'poNo'], defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'rate_deduction', categoryId: 'deduction_claim', title: 'Rate Deduction', workspace: 'subject_analytics', subjectKey: 'rate_deduction', allowedGroupBy: ['broker', 'supplier', 'month', 'poNo'], defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'moisture_deduction', categoryId: 'deduction_claim', title: 'Moisture Deduction', workspace: 'subject_analytics', subjectKey: 'moisture', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'grade_down_deduction', categoryId: 'deduction_claim', title: 'Grade Down Deduction', workspace: 'subject_analytics', subjectKey: 'grade_down', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'quality_deduction_claim', categoryId: 'deduction_claim', title: 'Quality Deduction', workspace: 'subject_analytics', subjectKey: 'quality_deduction', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'delivery_claim_report', categoryId: 'deduction_claim', title: 'Delivery Claim', workspace: 'subject_analytics', subjectKey: 'delivery_claim', allowedGroupBy: ARRIVAL_DIMS, defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'other_deductions', categoryId: 'deduction_claim', title: 'Other Deductions', workspace: 'subject_analytics', subjectKey: 'total_deduction', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: [...QUALITY_FILTERS, 'deductionType'] },
      { id: 'total_deduction_summary', categoryId: 'deduction_claim', title: 'Total Deduction Summary', workspace: 'subject_analytics', subjectKey: 'total_deduction', allowedGroupBy: QUALITY_DIMS, defaultGroupBy: 'broker', filterKeys: [...QUALITY_FILTERS, 'deductionType'] }
    ]
  },
  {
    id: 'exception_audit',
    code: '10',
    label: 'Exception & Audit',
    reports: [
      { id: 'rate_mismatch', categoryId: 'exception_audit', title: 'Rate Mismatch', workspace: 'exception_audit', subjectKey: 'rate_mismatch', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'qty_mismatch', categoryId: 'exception_audit', title: 'Quantity Mismatch', workspace: 'exception_audit', subjectKey: 'qty_mismatch', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'payment_mismatch', categoryId: 'exception_audit', title: 'Payment Mismatch', workspace: 'exception_audit', subjectKey: 'payment_mismatch', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: PAYMENT_FILTERS },
      { id: 'settlement_mismatch', categoryId: 'exception_audit', title: 'Settlement Mismatch', workspace: 'exception_audit', subjectKey: 'settlement_mismatch', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'duplicate_txn', categoryId: 'exception_audit', title: 'Duplicate Transactions', workspace: 'exception_audit', subjectKey: 'duplicate_txn', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'missing_txn', categoryId: 'exception_audit', title: 'Missing Transactions', workspace: 'exception_audit', subjectKey: 'missing_txn', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'unlinked_po', categoryId: 'exception_audit', title: 'Unlinked Purchase Orders', workspace: 'exception_audit', subjectKey: 'unlinked_po', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'unlinked_mr', categoryId: 'exception_audit', title: 'Unlinked MRs', workspace: 'exception_audit', subjectKey: 'unlinked_mr', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: QUALITY_FILTERS },
      { id: 'txn_history', categoryId: 'exception_audit', title: 'Transaction History', workspace: 'exception_audit', subjectKey: 'txn_history', allowedGroupBy: [], defaultGroupBy: 'date', filterKeys: CORE_FILTERS },
      { id: 'change_log', categoryId: 'exception_audit', title: 'System Change Log', workspace: 'exception_audit', subjectKey: 'system_change_log', allowedGroupBy: [], defaultGroupBy: 'date', filterKeys: ['dateRange'] }
    ]
  },
  {
    id: 'custom_reports',
    code: '11',
    label: 'Custom Reports',
    reports: [
      { id: 'custom_builder', categoryId: 'custom_reports', title: 'Custom Report Builder', workspace: 'custom_builder', subjectKey: 'builder', allowedGroupBy: STANDARD_PURCHASE_DIMS, defaultGroupBy: 'broker', filterKeys: CORE_FILTERS },
      { id: 'saved_reports', categoryId: 'custom_reports', title: 'Saved Reports', workspace: 'custom_builder', subjectKey: 'saved', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: [] },
      { id: 'favourite_reports', categoryId: 'custom_reports', title: 'Favourite Reports', workspace: 'custom_builder', subjectKey: 'favourites', allowedGroupBy: [], defaultGroupBy: 'broker', filterKeys: [] },
      { id: 'custom_period_comparison', categoryId: 'custom_reports', title: 'Custom Period Comparison', workspace: 'management_comparison', subjectKey: 'period_comparison', allowedGroupBy: [], defaultGroupBy: 'month', filterKeys: ['broker', 'supplier', 'area', 'agency', 'grade'] }
    ]
  }
];

const OPERATIONS_EXTRA_REPORTS: ReportDefinition[] = [
  {
    id: 'ops_moisture_report',
    categoryId: 'grade_quality',
    title: 'Moisture Report',
    workspace: 'moisture_skeleton',
    subjectKey: 'moisture_skeleton',
    allowedGroupBy: [],
    defaultGroupBy: 'broker',
    filterKeys: []
  }
];

export const ALL_REPORTS_FLAT: ReportDefinition[] = [
  ...REPORT_CATEGORIES.flatMap(c => c.reports),
  ...OPERATIONS_EXTRA_REPORTS
];

const LEGACY_REPORT_ALIAS: Record<string, string> = {
  dashboard: 'executive_overview',
  business_analysis: 'business_dimensions',
  performance_ranking: 'broker_ranking',
  premium_analysis: 'premium_analysis',
  sauda_checkpoints: 'procurement_pipeline',
  mr_advance_eligible: 'mr_advance_eligible',
  mr_apmc_details: 'mr_apmc_details',
  mr_delivery_claim: 'mr_delivery_claim',
  short_excess_deduction: 'short_excess_deduction',
  grade_down_wise: 'grade_down_wise',
  change_log: 'change_log',
  arrival_report: 'arrival_report',
  ops_moisture_report: 'ops_moisture_report'
};

export function resolveReportById(rawId?: string): ReportDefinition {
  const mappedId = (rawId && LEGACY_REPORT_ALIAS[rawId]) || rawId || 'executive_overview';
  return ALL_REPORTS_FLAT.find(r => r.id === mappedId) || ALL_REPORTS_FLAT[0];
}

export const GROUP_DIMENSION_LABELS: Record<ReportGroupDimension, string> = {
  broker: 'Master Broker Wise',
  individualBroker: 'Associated Broker Wise',
  supplier: 'Supplier Wise',
  area: 'Area Wise',
  agency: 'Agency Wise',
  grade: 'Grade Wise',
  month: 'Month Wise',
  date: 'Date Wise',
  saudaNo: 'Sauda Wise',
  poNo: 'PO Wise',
  mrNo: 'MR Wise'
};

export const ANALYTICS_REPORT_IDS: string[] = [
  'executive_overview',
  'business_dimensions',
  'broker_ranking',
  'premium_analysis',
  'procurement_pipeline',
  'arr_cum_insp',
  'broker_ledger',
  'mis_report'
];

export const OPERATIONS_REPORT_IDS: string[] = [
  'mr_advance_eligible',
  'mr_apmc_details',
  'mr_delivery_claim',
  'short_excess_deduction',
  'grade_down_wise',
  'change_log',
  'arrival_report',
  'ops_moisture_report'
];
