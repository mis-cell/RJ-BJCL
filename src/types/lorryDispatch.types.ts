// Types and interfaces for Bally Jute Mill Gate Management & Lorry Dispatch System

export type UserRole =
  | "SUPER_ADMIN"
  | "MAIN_GATE"
  | "MILL_WEIGHTMENT"
  | "ELECTRIC_WEIGHTMENT"
  | "STORE_DEPT";

export type DepartmentType = "Jute" | "Store" | "Finish Good" | "Other";

export type LorryStatus =
  | "GATE_ENTRY"
  | "WAITING_FOR_MILL_GROSS"
  | "ELECTRIC_GROSS_PENDING"
  | "ELECTRIC_GROSS_DONE"
  | "WAITING_FOR_UNLOADING"
  | "MILL_TARE_PENDING"
  | "ELECTRIC_TARE_PENDING"
  | "STORE_PENDING"
  | "FINISH_GOOD_PENDING"
  | "OTHER_PENDING"
  | "READY_FOR_GATE_EXIT"
  | "COMPLETED";

export type MaterialCategory =
  | "Raw Jute"
  | "Finished Goods"
  | "Store Materials"
  | "Other Vehicles";

export type RecordClassification =
  | "VERIFIED_ACTIVE"
  | "COMPLETED_VISIT"
  | "HISTORICAL_INCOMPLETE"
  | "REQUIRES_VERIFICATION";

export type FlowStageKey =
  | "GATE_ENTRY"
  | "INITIAL_WEIGHMENT"
  | "LOADING_UNLOADING"
  | "FINAL_WEIGHMENT"
  | "DEPT_CLEARANCE"
  | "GATE_EXIT";

export type GateFilterTab =
  | "LIVE_VEHICLES"
  | "TODAYS_ENTRIES"
  | "TODAYS_EXITS"
  | "WAITING_VEHICLES"
  | "OVERDUE_VEHICLES"
  | "VEHICLE_HISTORY"
  | "ALL_RECORDS"
  | "REQUIRES_REVIEW";

export interface LorryRecord {
  id: string;
  gatePassNo: string;
  lorryNo: string;
  driverPhone: string;
  driverName?: string;
  department: DepartmentType;
  broker: string;
  quality: string;
  mokam: string;
  marka: string;
  status: LorryStatus;
  type?: string; // 'IN' | 'OUT'
  unloadStatus?: string; // 'true' | 'false' | 'Pending'

  // Timestamps & Dates
  inTime: string;
  outTime?: string;
  entryDate?: string;
  outDate?: string;
  createdAt?: string;
  updatedAt?: string;
  chalanNo?: string;
  partyName?: string;
  description?: string;
  quantity?: number;
  unit?: string;
  gateGrossWeight?: number;
  gateTareWeight?: number;
  gateNetWeight?: number;
  outRemarks?: string;
  grade?: string;
  currentStage?: string;

  // Weights (in KG)
  millGrossWeight?: number;
  millGrossTime?: string;

  electricGrossWeight?: number;
  electricGrossTime?: string;

  millTareWeight?: number;
  millTareTime?: string;

  electricTareWeight?: number;
  electricTareTime?: string;

  // Computed Net Weights
  millNetWeight?: number;
  electricNetWeight?: number;
  finalNetWeight?: number;

  // Approval / Audit metadata
  deptApprovedBy?: string;
  deptApprovedTime?: string;
  verifiedBy?: string;
  gateVerifiedAt?: string;
  remarks?: string;

  // Reconciliation metadata
  reconciledAt?: string;
  reconciledBy?: string;
  reconciledReason?: string;

  // GPS tag at entry
  entryGpsLocation?: { lat: number; lng: number; distanceMeters: number };
}

export interface GateTimelineStep {
  id: string;
  stageKey: FlowStageKey;
  operation: string;
  department: string;
  dateDisplay: string;
  timeDisplay: string;
  timestampMs: number | null;
  operator: string;
  grossKg?: number;
  tareKg?: number;
  netKg?: number;
  waitingDurationText: string;
  remarks: string;
  status: "Completed" | "Current" | "Pending" | "Not Applicable" | "Not Recorded";
}

export interface EnrichedLorryRecord extends LorryRecord {
  materialCategory: MaterialCategory;
  normalizedDescription: string;
  rawDescription: string;
  partyDisplay: string;
  classification: RecordClassification;
  classificationLabel: string;
  classificationReason: string;
  operationalStatusLabel: string;
  waitingReason: string;
  currentStageKey: FlowStageKey;
  currentStageLabel: string;
  responsibleDept: string;
  nextRequiredAction: string;
  entryTimestampMs: number | null;
  entryDateDisplay: string;
  entryTimeDisplay: string;
  exitTimestampMs: number | null;
  exitDateDisplay: string;
  exitTimeDisplay: string;
  lastActivityTimestampMs: number | null;
  lastActivityLabel: string;
  lastActivityDateDisplay: string;
  lastActivityTimeDisplay: string;
  durationInsideMs: number | null;
  durationInsideText: string;
  durationInsideShort: string;
  isOverdue: boolean;
  isEnteredToday: boolean;
  isExitedToday: boolean;
  hasValidEntryTimestamp: boolean;
  hasValidExitTimestamp: boolean;
  hasCompletedGrossAndTare: boolean;
  hasSubsequentLorryVisit: boolean;
  hasDuplicateGatePass: boolean;
  reviewReasons: string[];
  timeline: GateTimelineStep[];
}

export interface GateKpiMetrics {
  todaysEntries: number;
  vehiclesInsideMill: number;
  waitingForWeighment: number;
  loadingUnloading: number;
  readyForExit: number;
  todaysExits: number;
  overdueVehicles: number;
  recordsRequiringReview: number;
  classificationBreakdown: {
    verifiedActive: number;
    completedVisits: number;
    historicalIncomplete: number;
    requiresVerification: number;
  };
}

export interface FlowStageMetric {
  stageKey: FlowStageKey;
  title: string;
  subtitle: string;
  totalCount: number;
  waitingCount: number;
  delayedCount: number;
  completedCount: number;
  avgWaitingText: string;
  departmentLabel: string;
}

export interface LatestVehicleActivitySummary {
  latestEntry: EnrichedLorryRecord | null;
  latestExit: EnrichedLorryRecord | null;
  latestOperation: EnrichedLorryRecord | null;
}

export interface AppAlert {
  id: string;
  timestamp: string;
  title: string;
  message: string;
  targetRole: UserRole | "ALL";
  lorryNo?: string;
  gatePassNo?: string;
  read: boolean;
  type: "info" | "success" | "warning" | "alert";
}

export interface SystemSettings {
  millZeroOffsetKg: number;
  electricZeroOffsetKg: number;
  inactivityTimeoutMinutes: number;
  geofenceRadiusMeters: number;
  millLat: number;
  millLng: number;
  enforceGeofence: boolean;
  allowScreenCapture: boolean;
  overdueThresholdHours: number;
  historicalStaleDays: number;
}

export interface MasterOptions {
  brokers: string[];
  qualities: string[];
  mokams: string[];
  markas: string[];
}

export interface SystemUser {
  id: string;
  username: string;
  name: string;
  role: UserRole;
  active: boolean;
  lastActive: string;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  username: string;
  role: UserRole;
  action: string;
  details: string;
}
