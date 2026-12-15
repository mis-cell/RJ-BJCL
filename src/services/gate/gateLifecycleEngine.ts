import {
  DepartmentType,
  EnrichedLorryRecord,
  FlowStageKey,
  FlowStageMetric,
  GateFilterTab,
  GateKpiMetrics,
  GateTimelineStep,
  LatestVehicleActivitySummary,
  LorryRecord,
  MaterialCategory,
  RecordClassification,
  SystemSettings,
} from "../../types/lorryDispatch.types";
import {
  formatHumanDuration,
  formatIstTime12h,
  formatIstYmd,
  formatReadableDateFromYmd,
  formatShortDuration,
  getIstTodayYmd,
  parseIstDateAndTime,
  parseOptionalIsoTimestamp,
} from "./gateDateTime";

export const DEFAULT_GATE_SETTINGS: SystemSettings = {
  millZeroOffsetKg: 0,
  electricZeroOffsetKg: 0,
  inactivityTimeoutMinutes: 30,
  geofenceRadiusMeters: 250,
  millLat: 22.6483,
  millLng: 88.3484,
  enforceGeofence: false,
  allowScreenCapture: true,
  overdueThresholdHours: 24,
  historicalStaleDays: 7,
};

export function normalizeLorryKey(lorryNo?: string | null): string {
  return String(lorryNo || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase()
    .trim();
}

export function normalizeMaterialInfo(
  rawDescription?: string | null,
  department?: DepartmentType | string | null
): {
  materialCategory: MaterialCategory;
  normalizedDescription: string;
  rawDescription: string;
} {
  const raw = String(rawDescription || "").trim();
  const descLower = raw.toLowerCase();
  const deptLower = String(department || "").trim().toLowerCase();

  if (
    deptLower.includes("finish") ||
    descLower.includes("finish") ||
    descLower === "fg" ||
    descLower.includes("finished good")
  ) {
    return {
      materialCategory: "Finished Goods",
      normalizedDescription: raw && descLower !== "finish good" ? `Finished Goods (${raw})` : "Finished Goods",
      rawDescription: raw || "Finish Good",
    };
  }

  if (
    deptLower.includes("store") ||
    descLower.includes("store") ||
    descLower.includes("spare") ||
    descLower.includes("machinery") ||
    descLower.includes("hardware")
  ) {
    return {
      materialCategory: "Store Materials",
      normalizedDescription:
        raw && !["store", "store material", "store materials"].includes(descLower)
          ? `Store Materials (${raw})`
          : "Store Materials",
      rawDescription: raw || "Store",
    };
  }

  if (
    deptLower === "jute" ||
    descLower.includes("jute") ||
    descLower.includes("flax") ||
    descLower.includes("sliver") ||
    descLower.includes("mesta") ||
    descLower.includes("yarn")
  ) {
    let cleanDesc = "Raw Jute";
    if (descLower.includes("sliver")) cleanDesc = "Jute Sliver";
    else if (descLower.includes("yarn")) cleanDesc = "Jute Yarn";
    else if (descLower.includes("flax")) cleanDesc = "Flax Waste";
    else if (/(\d+(?:\.\d+)?)\s*kg/i.test(raw)) {
      cleanDesc = "Raw Jute";
    }
    return {
      materialCategory: "Raw Jute",
      normalizedDescription: cleanDesc,
      rawDescription: raw || "Raw Jute",
    };
  }

  return {
    materialCategory: "Other Vehicles",
    normalizedDescription: raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "Other Vehicle",
    rawDescription: raw || "Other",
  };
}

function getPreferredWeights(rec: LorryRecord) {
  const millGross = Number(rec.millGrossWeight || 0);
  const millTare = Number(rec.millTareWeight || 0);
  const elecGross = Number(rec.electricGrossWeight || 0);
  const elecTare = Number(rec.electricTareWeight || 0);
  const gateGross = Number(rec.gateGrossWeight || 0);
  const gateTare = Number(rec.gateTareWeight || 0);
  const gateNet = Number(rec.gateNetWeight || 0);

  const bestGross = elecGross > 0 ? elecGross : millGross > 0 ? millGross : gateGross;
  const bestTare = elecTare > 0 ? elecTare : millTare > 0 ? millTare : gateTare;
  const computedNet =
    rec.finalNetWeight && rec.finalNetWeight > 0
      ? rec.finalNetWeight
      : gateNet > 0
      ? gateNet
      : bestGross > 0 && bestTare > 0 && bestGross >= bestTare
      ? bestGross - bestTare
      : 0;

  return {
    millGross,
    millTare,
    elecGross,
    elecTare,
    gateGross,
    gateTare,
    gateNet,
    bestGross,
    bestTare,
    computedNet,
    hasCompletedElectricBoth: elecGross > 0 && elecTare > 0,
    hasCompletedMillBoth: millGross > 0 && millTare > 0,
  };
}

function resolveStageAndWaiting(
  rec: LorryRecord,
  materialCategory: MaterialCategory,
  weights: ReturnType<typeof getPreferredWeights>,
  isCompletedVisit: boolean
): {
  currentStageKey: FlowStageKey;
  currentStageLabel: string;
  operationalStatusLabel: string;
  waitingReason: string;
  responsibleDept: string;
  nextRequiredAction: string;
} {
  if (isCompletedVisit || rec.status === "COMPLETED") {
    return {
      currentStageKey: "GATE_EXIT",
      currentStageLabel: "Gate Exit Completed",
      operationalStatusLabel: "Vehicle Exited",
      waitingReason: "Vehicle Exited",
      responsibleDept: "Main Gate",
      nextRequiredAction: "Completed (Visit Closed)",
    };
  }

  switch (rec.status) {
    case "READY_FOR_GATE_EXIT":
      return {
        currentStageKey: "GATE_EXIT",
        currentStageLabel: "Ready for Gate Exit",
        operationalStatusLabel: "Ready for Gate Exit",
        waitingReason: "Ready for Gate Exit",
        responsibleDept: "Main Gate",
        nextRequiredAction: "Verify Gate Pass & Mark Gate Out Exit",
      };

    case "GATE_ENTRY":
      if (materialCategory === "Raw Jute") {
        return {
          currentStageKey: "INITIAL_WEIGHMENT",
          currentStageLabel: "Mill Gross Weighment",
          operationalStatusLabel: "Waiting for Mill Gross Weighment",
          waitingReason: "Waiting for Mill Gross Weighment",
          responsibleDept: "Mill Weightment",
          nextRequiredAction: "Capture Mill Gross Weight",
        };
      }
      if (materialCategory === "Finished Goods") {
        return {
          currentStageKey: "DEPT_CLEARANCE",
          currentStageLabel: "Finished Goods Dispatch",
          operationalStatusLabel: "Waiting for Loading",
          waitingReason: "Waiting for Loading",
          responsibleDept: "Finish Good Dept",
          nextRequiredAction: "Complete Tare Weighment / Finished Goods Loading",
        };
      }
      if (materialCategory === "Store Materials") {
        return {
          currentStageKey: "DEPT_CLEARANCE",
          currentStageLabel: "Store Department Clearance",
          operationalStatusLabel: "Waiting for Store Clearance",
          waitingReason: "Waiting for Store Clearance",
          responsibleDept: "Store Dept",
          nextRequiredAction: "Verify & Approve Store Unloading",
        };
      }
      return {
        currentStageKey: "GATE_ENTRY",
        currentStageLabel: "Main Gate Verification",
        operationalStatusLabel: "Waiting for Gate Verification",
        waitingReason: "Waiting for Gate Verification",
        responsibleDept: "Main Gate",
        nextRequiredAction: "Verify Vehicle Purpose / Forward to Gate Exit",
      };

    case "WAITING_FOR_MILL_GROSS":
      return {
        currentStageKey: "INITIAL_WEIGHMENT",
        currentStageLabel: "Mill Gross Weighment",
        operationalStatusLabel: "Waiting for Mill Gross Weighment",
        waitingReason: "Waiting for Mill Gross Weighment",
        responsibleDept: "Mill Weightment",
        nextRequiredAction: "Capture Mill Gross Weight",
      };

    case "ELECTRIC_GROSS_PENDING":
      return {
        currentStageKey: "INITIAL_WEIGHMENT",
        currentStageLabel: "Electric Gross Weighment",
        operationalStatusLabel: "Waiting for Electric Weighment",
        waitingReason: "Waiting for Electric Weighment",
        responsibleDept: "Electric Weightment",
        nextRequiredAction: "Capture Electric Gross Weight",
      };

    case "ELECTRIC_GROSS_DONE":
    case "WAITING_FOR_UNLOADING":
      return {
        currentStageKey: "LOADING_UNLOADING",
        currentStageLabel: materialCategory === "Finished Goods" ? "Loading at Dept" : "Unloading at Mill",
        operationalStatusLabel:
          materialCategory === "Finished Goods" ? "Waiting for Loading" : "Waiting for Unloading",
        waitingReason:
          materialCategory === "Finished Goods" ? "Waiting for Loading" : "Waiting for Unloading",
        responsibleDept: materialCategory === "Finished Goods" ? "Finish Good Dept" : "Jute / Mill Unloading",
        nextRequiredAction:
          materialCategory === "Finished Goods"
            ? "Confirm Loading & Proceed to Final Weighment"
            : "Complete Unloading & Proceed to Tare Weighment",
      };

    case "MILL_TARE_PENDING":
      if (weights.hasCompletedElectricBoth) {
        return {
          currentStageKey: "FINAL_WEIGHMENT",
          currentStageLabel: "Pending Exit / Mill Tare Sync",
          operationalStatusLabel: "Waiting for Tare Weighment",
          waitingReason: "Electric Gross & Tare Recorded — Pending Mill Tare / Exit Confirmation",
          responsibleDept: "Mill Weightment / Main Gate",
          nextRequiredAction: "Confirm Mill Tare or Verify Gate Exit",
        };
      }
      return {
        currentStageKey: "FINAL_WEIGHMENT",
        currentStageLabel: "Mill Tare Weighment",
        operationalStatusLabel: "Waiting for Tare Weighment",
        waitingReason: "Waiting for Tare Weighment",
        responsibleDept: "Mill Weightment",
        nextRequiredAction: "Capture Mill Tare Weight",
      };

    case "ELECTRIC_TARE_PENDING":
      return {
        currentStageKey: "FINAL_WEIGHMENT",
        currentStageLabel: "Electric Tare Weighment",
        operationalStatusLabel: "Waiting for Electric Weighment",
        waitingReason: "Waiting for Electric Weighment",
        responsibleDept: "Electric Weightment",
        nextRequiredAction: "Capture Electric Tare Weight",
      };

    case "STORE_PENDING":
      return {
        currentStageKey: "DEPT_CLEARANCE",
        currentStageLabel: "Store Department Clearance",
        operationalStatusLabel: "Waiting for Store Clearance",
        waitingReason: "Waiting for Store Clearance",
        responsibleDept: "Store Dept",
        nextRequiredAction: "Approve Store Materials & Release for Exit",
      };

    case "FINISH_GOOD_PENDING":
      return {
        currentStageKey: "LOADING_UNLOADING",
        currentStageLabel: "Finished Goods Loading",
        operationalStatusLabel: "Waiting for Loading",
        waitingReason: "Waiting for Loading",
        responsibleDept: "Finish Good Dept",
        nextRequiredAction: "Complete Finished Goods Loading & Approve Dispatch",
      };

    case "OTHER_PENDING":
      return {
        currentStageKey: "DEPT_CLEARANCE",
        currentStageLabel: "Department Verification",
        operationalStatusLabel: "Waiting for Gate Verification",
        waitingReason: "Waiting for Gate Verification",
        responsibleDept: "Store / Admin Dept",
        nextRequiredAction: "Approve Exit Clearance",
      };

    default:
      return {
        currentStageKey: "GATE_ENTRY",
        currentStageLabel: "Gate Verification",
        operationalStatusLabel: "Waiting for Gate Verification",
        waitingReason: "Waiting for Gate Verification",
        responsibleDept: "Main Gate",
        nextRequiredAction: "Review Vehicle Status",
      };
  }
}

function buildTimelineSteps(
  rec: LorryRecord,
  materialCategory: MaterialCategory,
  entryParsed: ReturnType<typeof parseIstDateAndTime>,
  exitParsed: ReturnType<typeof parseIstDateAndTime>,
  currentStageKey: FlowStageKey,
  isCompletedVisit: boolean
): GateTimelineStep[] {
  const weights = getPreferredWeights(rec);
  const millGrossTs = parseOptionalIsoTimestamp(rec.millGrossTime);
  const elecGrossTs = parseOptionalIsoTimestamp(rec.electricGrossTime);
  const millTareTs = parseOptionalIsoTimestamp(rec.millTareTime);
  const elecTareTs = parseOptionalIsoTimestamp(rec.electricTareTime);
  const deptTs = parseOptionalIsoTimestamp(rec.deptApprovedTime);

  const stageOrder: FlowStageKey[] = [
    "GATE_ENTRY",
    "INITIAL_WEIGHMENT",
    "LOADING_UNLOADING",
    "FINAL_WEIGHMENT",
    "DEPT_CLEARANCE",
    "GATE_EXIT",
  ];
  const currentIdx = stageOrder.indexOf(currentStageKey);

  const resolveStepStatus = (
    hasData: boolean,
    stageKey: FlowStageKey,
    applicable: boolean = true
  ): GateTimelineStep["status"] => {
    if (!applicable) return "Not Applicable";
    if (hasData) return "Completed";
    if (isCompletedVisit) return "Not Recorded";
    const stepIdx = stageOrder.indexOf(stageKey);
    if (stepIdx === currentIdx) return "Current";
    if (stepIdx < currentIdx) return "Not Recorded";
    return "Pending";
  };

  const formatTimestampPair = (ts: number | null) => ({
    dateDisplay: ts ? formatReadableDateFromYmd(formatIstYmd(ts)) : "Not Recorded",
    timeDisplay: ts ? formatIstTime12h(ts) : "Not Recorded",
  });

  const mgTime = formatTimestampPair(millGrossTs);
  const egTime = formatTimestampPair(elecGrossTs);
  const mtTime = formatTimestampPair(millTareTs);
  const etTime = formatTimestampPair(elecTareTs);
  const deptTime = formatTimestampPair(deptTs);

  const isJute = materialCategory === "Raw Jute";
  const isFG = materialCategory === "Finished Goods";
  const isStore = materialCategory === "Store Materials";

  const unloadedFlag = String(rec.unloadStatus || "").toLowerCase() === "true";

  const steps: GateTimelineStep[] = [
    {
      id: "step-gate-entry",
      stageKey: "GATE_ENTRY",
      operation: "Main Gate Entry & Gate Pass Generation",
      department: "Main Gate",
      dateDisplay: entryParsed.hasDate ? entryParsed.dateDisplay : "Not Recorded",
      timeDisplay: entryParsed.hasTime ? entryParsed.timeDisplay : "Not Recorded",
      timestampMs: entryParsed.timestampMs,
      operator: rec.verifiedBy || "Gate Operator",
      waitingDurationText: "Entry Point",
      remarks: rec.remarks || `Gate Pass ${rec.gatePassNo} registered`,
      status: entryParsed.hasDate || entryParsed.hasTime ? "Completed" : "Not Recorded",
    },
    {
      id: "step-mill-gross",
      stageKey: "INITIAL_WEIGHMENT",
      operation: isFG ? "Initial Tare / Mill Weighment" : "Mill Gross Weighment",
      department: "Mill Weightment",
      dateDisplay: mgTime.dateDisplay,
      timeDisplay: mgTime.timeDisplay,
      timestampMs: millGrossTs,
      operator: weights.millGross > 0 ? "Mill Scale Operator" : "Not Recorded",
      grossKg: weights.millGross > 0 ? weights.millGross : undefined,
      waitingDurationText:
        millGrossTs && entryParsed.timestampMs
          ? formatHumanDuration(Math.max(0, millGrossTs - entryParsed.timestampMs))
          : "Not Recorded",
      remarks: weights.millGross > 0 ? `${weights.millGross.toLocaleString()} kg recorded` : "No mill gross timestamp in DB",
      status: resolveStepStatus(weights.millGross > 0, "INITIAL_WEIGHMENT", isJute || weights.millGross > 0),
    },
    {
      id: "step-elec-gross",
      stageKey: "INITIAL_WEIGHMENT",
      operation: "Electric Gross Weighment",
      department: "Electric Weightment",
      dateDisplay: egTime.dateDisplay,
      timeDisplay: egTime.timeDisplay,
      timestampMs: elecGrossTs,
      operator: weights.elecGross > 0 ? "Electric Scale Operator" : "Not Recorded",
      grossKg: weights.elecGross > 0 ? weights.elecGross : undefined,
      waitingDurationText:
        elecGrossTs && (millGrossTs || entryParsed.timestampMs)
          ? formatHumanDuration(Math.max(0, elecGrossTs - (millGrossTs || entryParsed.timestampMs)!))
          : "Not Recorded",
      remarks: weights.elecGross > 0 ? `${weights.elecGross.toLocaleString()} kg recorded` : "Not Recorded",
      status: resolveStepStatus(weights.elecGross > 0, "INITIAL_WEIGHMENT", isJute || weights.elecGross > 0),
    },
    {
      id: "step-loading-unloading",
      stageKey: "LOADING_UNLOADING",
      operation: isFG ? "Finished Goods Loading" : "Material Unloading",
      department: isFG ? "Finish Good Dept" : isStore ? "Store Dept" : "Mill Godown / Unloading",
      dateDisplay: "Not Recorded",
      timeDisplay: "Not Recorded",
      timestampMs: null,
      operator: unloadedFlag ? "Yard / Dept Staff" : "Not Recorded",
      waitingDurationText: "Not Recorded",
      remarks: unloadedFlag ? "Unload / dispatch marked complete" : isCompletedVisit ? "Not Recorded" : "Pending physical handling",
      status: resolveStepStatus(
        unloadedFlag || weights.millTare > 0 || weights.elecTare > 0 || Boolean(rec.deptApprovedBy),
        "LOADING_UNLOADING",
        isJute || isFG || isStore
      ),
    },
    {
      id: "step-mill-tare",
      stageKey: "FINAL_WEIGHMENT",
      operation: "Mill Tare Weighment",
      department: "Mill Weightment",
      dateDisplay: mtTime.dateDisplay,
      timeDisplay: mtTime.timeDisplay,
      timestampMs: millTareTs,
      operator: weights.millTare > 0 ? "Mill Scale Operator" : "Not Recorded",
      tareKg: weights.millTare > 0 ? weights.millTare : undefined,
      netKg:
        weights.millGross > 0 && weights.millTare > 0
          ? Math.max(0, weights.millGross - weights.millTare)
          : undefined,
      waitingDurationText: "Not Recorded",
      remarks: weights.millTare > 0 ? `${weights.millTare.toLocaleString()} kg recorded` : "Not Recorded",
      status: resolveStepStatus(weights.millTare > 0, "FINAL_WEIGHMENT", isJute || weights.millTare > 0),
    },
    {
      id: "step-elec-tare",
      stageKey: "FINAL_WEIGHMENT",
      operation: "Electric Tare Weighment",
      department: "Electric Weightment",
      dateDisplay: etTime.dateDisplay,
      timeDisplay: etTime.timeDisplay,
      timestampMs: elecTareTs,
      operator: weights.elecTare > 0 ? "Electric Scale Operator" : "Not Recorded",
      tareKg: weights.elecTare > 0 ? weights.elecTare : undefined,
      netKg:
        weights.elecGross > 0 && weights.elecTare > 0
          ? Math.max(0, weights.elecGross - weights.elecTare)
          : rec.gateNetWeight && rec.gateNetWeight > 0
          ? rec.gateNetWeight
          : undefined,
      waitingDurationText: "Not Recorded",
      remarks:
        weights.elecTare > 0
          ? `${weights.elecTare.toLocaleString()} kg tare (${(weights.elecGross - weights.elecTare).toLocaleString()} kg net)`
          : "Not Recorded",
      status: resolveStepStatus(weights.elecTare > 0, "FINAL_WEIGHMENT", isJute || weights.elecTare > 0),
    },
    {
      id: "step-dept-clearance",
      stageKey: "DEPT_CLEARANCE",
      operation: isStore ? "Store Department Clearance" : isFG ? "Finish Good Dispatch Clearance" : "Department Clearance",
      department: isStore ? "Store Dept" : isFG ? "Finish Good Dept" : "Mill / Security Dept",
      dateDisplay: deptTime.dateDisplay,
      timeDisplay: deptTime.timeDisplay,
      timestampMs: deptTs,
      operator: rec.deptApprovedBy || "Not Recorded",
      waitingDurationText:
        deptTs && entryParsed.timestampMs
          ? formatHumanDuration(Math.max(0, deptTs - entryParsed.timestampMs))
          : "Not Recorded",
      remarks: rec.deptApprovedBy ? `Cleared by ${rec.deptApprovedBy}` : isJute ? "Cleared via final weighment" : "Not Recorded",
      status: resolveStepStatus(
        Boolean(rec.deptApprovedBy) || rec.status === "READY_FOR_GATE_EXIT",
        "DEPT_CLEARANCE",
        !isJute || Boolean(rec.deptApprovedBy)
      ),
    },
    {
      id: "step-gate-exit",
      stageKey: "GATE_EXIT",
      operation: "Final Gate Verification & Gate Exit",
      department: "Main Gate",
      dateDisplay: exitParsed.hasDate ? exitParsed.dateDisplay : "Not Recorded",
      timeDisplay: exitParsed.hasTime ? exitParsed.timeDisplay : "Not Recorded",
      timestampMs: exitParsed.timestampMs,
      operator: isCompletedVisit ? "Main Gate Security" : "Pending",
      netKg: weights.computedNet > 0 ? weights.computedNet : undefined,
      waitingDurationText:
        exitParsed.timestampMs && entryParsed.timestampMs && exitParsed.timestampMs >= entryParsed.timestampMs
          ? formatHumanDuration(exitParsed.timestampMs - entryParsed.timestampMs)
          : "Not Recorded",
      remarks: rec.outRemarks || (isCompletedVisit ? "Gate exit completed" : "Vehicle has not exited"),
      status: isCompletedVisit
        ? exitParsed.isValid
          ? "Completed"
          : "Not Recorded"
        : rec.status === "READY_FOR_GATE_EXIT"
        ? "Current"
        : "Pending",
    },
  ];

  return steps;
}

export function enrichLorryRecords(
  rawRecords: LorryRecord[],
  settings: SystemSettings = DEFAULT_GATE_SETTINGS,
  nowMs: number = Date.now()
): EnrichedLorryRecord[] {
  const todayYmd = getIstTodayYmd(nowMs);
  const overdueMs = Math.max(1, settings.overdueThresholdHours || 24) * 3_600_000;
  const staleMs = Math.max(1, settings.historicalStaleDays || 7) * 86_400_000;

  // First pass: parse entry & exit timestamps + track duplicate gate passes & same-lorry visits
  const gatePassCounts = new Map<string, number>();
  const lorryVisits = new Map<string, Array<{ id: string; entryMs: number | null; entryYmd: string | null; isCompleted: boolean }>>();

  const preParsed = rawRecords.map((rec) => {
    const gpKey = String(rec.gatePassNo || "").trim().toUpperCase();
    if (gpKey) gatePassCounts.set(gpKey, (gatePassCounts.get(gpKey) || 0) + 1);

    const entryParsed = parseIstDateAndTime(rec.entryDate, rec.inTime);
    const exitParsed = parseIstDateAndTime(rec.outDate, rec.outTime);
    const isCompletedVisit =
      rec.status === "COMPLETED" ||
      String(rec.type || "").toUpperCase() === "OUT" ||
      Boolean(exitParsed.isValid);

    const lKey = normalizeLorryKey(rec.lorryNo);
    if (lKey) {
      const list = lorryVisits.get(lKey) || [];
      list.push({
        id: rec.id,
        entryMs: entryParsed.timestampMs,
        entryYmd: entryParsed.ymd,
        isCompleted: isCompletedVisit,
      });
      lorryVisits.set(lKey, list);
    }

    return { rec, entryParsed, exitParsed, isCompletedVisit, gpKey, lKey };
  });

  // Track open visits per lorry to detect duplicate open visits
  const openVisitsByLorry = new Map<string, number>();
  for (const item of preParsed) {
    if (!item.isCompletedVisit && item.lKey) {
      openVisitsByLorry.set(item.lKey, (openVisitsByLorry.get(item.lKey) || 0) + 1);
    }
  }

  return preParsed.map(({ rec, entryParsed, exitParsed, isCompletedVisit, gpKey, lKey }) => {
    const { materialCategory, normalizedDescription, rawDescription } = normalizeMaterialInfo(
      rec.description || rec.quality,
      rec.department
    );
    const weights = getPreferredWeights(rec);
    const hasCompletedGrossAndTare = weights.hasCompletedElectricBoth || weights.hasCompletedMillBoth;
    const hasDuplicateGatePass = Boolean(gpKey) && (gatePassCounts.get(gpKey) || 0) > 1;

    // Check if the exact same lorry has a newer entry after this one
    const sameLorryVisits = lKey ? lorryVisits.get(lKey) || [] : [];
    const hasSubsequentLorryVisit = sameLorryVisits.some((other) => {
      if (other.id === rec.id) return false;
      if (other.entryMs !== null && entryParsed.timestampMs !== null) {
        return other.entryMs > entryParsed.timestampMs;
      }
      if (other.entryYmd && entryParsed.ymd) {
        return other.entryYmd > entryParsed.ymd;
      }
      return false;
    });

    const hasDuplicateOpenLorry = !isCompletedVisit && Boolean(lKey) && (openVisitsByLorry.get(lKey) || 0) > 1;

    // Duration inside calculation (strictly safe against NaN and negative values)
    let durationInsideMs: number | null = null;
    if (entryParsed.timestampMs !== null) {
      if (isCompletedVisit && exitParsed.timestampMs !== null) {
        const diff = exitParsed.timestampMs - entryParsed.timestampMs;
        durationInsideMs = diff >= 0 ? diff : null;
      } else if (!isCompletedVisit) {
        const diff = nowMs - entryParsed.timestampMs;
        durationInsideMs = diff >= 0 ? diff : null;
      }
    }

    const reviewReasons: string[] = [];
    if (!entryParsed.isValid) {
      reviewReasons.push("Missing or invalid entry date/time");
    }
    if (entryParsed.timestampMs !== null && entryParsed.timestampMs > nowMs + 15 * 60_000) {
      reviewReasons.push("Entry timestamp is in the future");
    }
    if (
      entryParsed.timestampMs !== null &&
      exitParsed.timestampMs !== null &&
      exitParsed.timestampMs < entryParsed.timestampMs
    ) {
      reviewReasons.push("Exit timestamp precedes entry timestamp");
    }
    if (isCompletedVisit && !exitParsed.isValid) {
      reviewReasons.push("Completed visit missing exit date/time");
    }
    if (hasDuplicateGatePass) {
      reviewReasons.push("Duplicate Gate Pass number detected");
    }
    if (hasDuplicateOpenLorry && !hasSubsequentLorryVisit) {
      reviewReasons.push("Multiple open visits for same lorry number");
    }
    if (
      (weights.millTare > 0 && weights.millGross > 0 && weights.millTare > weights.millGross) ||
      (weights.elecTare > 0 && weights.elecGross > 0 && weights.elecTare > weights.elecGross)
    ) {
      reviewReasons.push("Tare weight exceeds gross weight");
    }
    if (!isCompletedVisit && hasCompletedGrossAndTare) {
      reviewReasons.push("Gross & Tare weighments completed without Gate Exit");
    }
    if (!isCompletedVisit && hasSubsequentLorryVisit) {
      reviewReasons.push("Later visit recorded for same lorry (unclosed prior trip)");
    }

    const ageFromEntryMs = entryParsed.timestampMs !== null ? nowMs - entryParsed.timestampMs : null;
    const isStaleHistorical = !isCompletedVisit && ageFromEntryMs !== null && ageFromEntryMs > staleMs;
    if (isStaleHistorical) {
      reviewReasons.push(`Unclosed entry older than ${settings.historicalStaleDays || 7} days`);
    }

    // Determine primary classification
    let classification: RecordClassification;
    let classificationLabel: string;
    let classificationReason: string;

    if (isCompletedVisit) {
      classification = "COMPLETED_VISIT";
      classificationLabel = "Completed Visit";
      classificationReason = exitParsed.isValid
        ? `Exited ${exitParsed.dateDisplay} ${exitParsed.timeDisplay}`
        : "Marked completed in database";
    } else if (
      !entryParsed.isValid ||
      hasDuplicateGatePass ||
      (entryParsed.timestampMs !== null && entryParsed.timestampMs > nowMs + 15 * 60_000) ||
      (hasDuplicateOpenLorry && !hasSubsequentLorryVisit)
    ) {
      classification = "REQUIRES_VERIFICATION";
      classificationLabel = "Requires Verification";
      classificationReason = reviewReasons[0] || "Record requires supervisor verification";
    } else if (isStaleHistorical || hasSubsequentLorryVisit || hasCompletedGrossAndTare) {
      classification = "HISTORICAL_INCOMPLETE";
      classificationLabel = "Historical Incomplete";
      classificationReason = reviewReasons[0] || "Historical record missing final gate exit";
    } else {
      classification = "VERIFIED_ACTIVE";
      classificationLabel = "Verified Active";
      classificationReason = "Currently active inside mill premises";
    }

    const stageInfo = resolveStageAndWaiting(rec, materialCategory, weights, isCompletedVisit);

    // Determine latest operational event timestamp across real DB fields
    const activityCandidates: Array<{ ts: number; label: string }> = [];
    if (entryParsed.timestampMs !== null) {
      activityCandidates.push({ ts: entryParsed.timestampMs, label: "Main Gate Entry" });
    }
    const mgTs = parseOptionalIsoTimestamp(rec.millGrossTime);
    if (mgTs) activityCandidates.push({ ts: mgTs, label: "Mill Gross Weighment" });
    const egTs = parseOptionalIsoTimestamp(rec.electricGrossTime);
    if (egTs) activityCandidates.push({ ts: egTs, label: "Electric Gross Weighment" });
    const mtTs = parseOptionalIsoTimestamp(rec.millTareTime);
    if (mtTs) activityCandidates.push({ ts: mtTs, label: "Mill Tare Weighment" });
    const etTs = parseOptionalIsoTimestamp(rec.electricTareTime);
    if (etTs) activityCandidates.push({ ts: etTs, label: "Electric Tare Weighment" });
    const deptTs = parseOptionalIsoTimestamp(rec.deptApprovedTime);
    if (deptTs) activityCandidates.push({ ts: deptTs, label: "Department Clearance" });
    if (exitParsed.timestampMs !== null) {
      activityCandidates.push({ ts: exitParsed.timestampMs, label: "Gate Exit Completed" });
    }
    const updatedTs = parseOptionalIsoTimestamp(rec.updatedAt);
    if (updatedTs && (!entryParsed.timestampMs || updatedTs > entryParsed.timestampMs)) {
      activityCandidates.push({
        ts: updatedTs,
        label: isCompletedVisit ? "Gate Exit / Record Updated" : stageInfo.currentStageLabel,
      });
    }

    activityCandidates.sort((a, b) => b.ts - a.ts);
    const topActivity = activityCandidates[0] || null;

    const isEnteredToday = entryParsed.ymd === todayYmd;
    const isExitedToday = isCompletedVisit && exitParsed.ymd === todayYmd;
    const isOverdue =
      classification === "VERIFIED_ACTIVE" &&
      durationInsideMs !== null &&
      durationInsideMs > overdueMs;

    const partyRaw = String(rec.partyName || rec.broker || "").trim();
    const partyDisplay =
      partyRaw && partyRaw.toUpperCase() !== "N/A" ? partyRaw : "Not Recorded";

    const timeline = buildTimelineSteps(
      rec,
      materialCategory,
      entryParsed,
      exitParsed,
      stageInfo.currentStageKey,
      isCompletedVisit
    );

    return {
      ...rec,
      finalNetWeight: weights.computedNet > 0 ? weights.computedNet : rec.finalNetWeight,
      materialCategory,
      normalizedDescription,
      rawDescription,
      partyDisplay,
      classification,
      classificationLabel,
      classificationReason,
      operationalStatusLabel: stageInfo.operationalStatusLabel,
      waitingReason: stageInfo.waitingReason,
      currentStageKey: stageInfo.currentStageKey,
      currentStageLabel: stageInfo.currentStageLabel,
      responsibleDept: stageInfo.responsibleDept,
      nextRequiredAction: stageInfo.nextRequiredAction,
      entryTimestampMs: entryParsed.timestampMs,
      entryDateDisplay: entryParsed.dateDisplay,
      entryTimeDisplay: entryParsed.timeDisplay,
      exitTimestampMs: exitParsed.timestampMs,
      exitDateDisplay: isCompletedVisit ? exitParsed.dateDisplay : "Inside / Pending",
      exitTimeDisplay: isCompletedVisit ? exitParsed.timeDisplay : "Active",
      lastActivityTimestampMs: topActivity ? topActivity.ts : null,
      lastActivityLabel: topActivity ? topActivity.label : stageInfo.currentStageLabel,
      lastActivityDateDisplay: topActivity
        ? formatReadableDateFromYmd(formatIstYmd(topActivity.ts))
        : "Not Recorded",
      lastActivityTimeDisplay: topActivity ? formatIstTime12h(topActivity.ts) : "Not Recorded",
      durationInsideMs,
      durationInsideText: formatHumanDuration(durationInsideMs),
      durationInsideShort: formatShortDuration(durationInsideMs),
      isOverdue,
      isEnteredToday,
      isExitedToday,
      hasValidEntryTimestamp: entryParsed.isValid,
      hasValidExitTimestamp: exitParsed.isValid,
      hasCompletedGrossAndTare,
      hasSubsequentLorryVisit,
      hasDuplicateGatePass,
      reviewReasons,
      timeline,
    };
  });
}

export function isWeighmentWaitingStatus(rec: EnrichedLorryRecord): boolean {
  if (rec.status === "COMPLETED") return false;
  if (
    rec.status === "WAITING_FOR_MILL_GROSS" ||
    rec.status === "ELECTRIC_GROSS_PENDING" ||
    rec.status === "MILL_TARE_PENDING" ||
    rec.status === "ELECTRIC_TARE_PENDING"
  ) {
    return true;
  }
  return rec.status === "GATE_ENTRY" && rec.materialCategory === "Raw Jute";
}

export function isLoadingOrUnloadingStatus(rec: EnrichedLorryRecord): boolean {
  return (
    rec.status === "WAITING_FOR_UNLOADING" ||
    rec.status === "ELECTRIC_GROSS_DONE" ||
    rec.status === "FINISH_GOOD_PENDING"
  );
}

export function computeGateKpiMetrics(records: EnrichedLorryRecord[]): GateKpiMetrics {
  let todaysEntries = 0;
  let vehiclesInsideMill = 0;
  let waitingForWeighment = 0;
  let loadingUnloading = 0;
  let readyForExit = 0;
  let todaysExits = 0;
  let overdueVehicles = 0;
  let recordsRequiringReview = 0;

  let verifiedActive = 0;
  let completedVisits = 0;
  let historicalIncomplete = 0;
  let requiresVerification = 0;

  for (const r of records) {
    if (r.isEnteredToday) todaysEntries++;
    if (r.isExitedToday) todaysExits++;

    if (r.classification === "VERIFIED_ACTIVE") {
      verifiedActive++;
      vehiclesInsideMill++;
      if (isWeighmentWaitingStatus(r)) waitingForWeighment++;
      if (isLoadingOrUnloadingStatus(r)) loadingUnloading++;
      if (r.status === "READY_FOR_GATE_EXIT") readyForExit++;
      if (r.isOverdue) overdueVehicles++;
    } else if (r.classification === "COMPLETED_VISIT") {
      completedVisits++;
    } else if (r.classification === "HISTORICAL_INCOMPLETE") {
      historicalIncomplete++;
    } else if (r.classification === "REQUIRES_VERIFICATION") {
      requiresVerification++;
    }

    if (
      r.classification === "HISTORICAL_INCOMPLETE" ||
      r.classification === "REQUIRES_VERIFICATION" ||
      r.reviewReasons.length > 0
    ) {
      recordsRequiringReview++;
    }
  }

  return {
    todaysEntries,
    vehiclesInsideMill,
    waitingForWeighment,
    loadingUnloading,
    readyForExit,
    todaysExits,
    overdueVehicles,
    recordsRequiringReview,
    classificationBreakdown: {
      verifiedActive,
      completedVisits,
      historicalIncomplete,
      requiresVerification,
    },
  };
}

export function computeLatestActivity(records: EnrichedLorryRecord[]): LatestVehicleActivitySummary {
  let latestEntry: EnrichedLorryRecord | null = null;
  let latestExit: EnrichedLorryRecord | null = null;
  let latestOperation: EnrichedLorryRecord | null = null;

  for (const r of records) {
    if (r.entryTimestampMs !== null) {
      if (!latestEntry || (latestEntry.entryTimestampMs ?? -1) < r.entryTimestampMs) {
        latestEntry = r;
      }
    }
    if (r.classification === "COMPLETED_VISIT" && r.exitTimestampMs !== null) {
      if (!latestExit || (latestExit.exitTimestampMs ?? -1) < r.exitTimestampMs) {
        latestExit = r;
      }
    }
    if (r.lastActivityTimestampMs !== null) {
      if (!latestOperation || (latestOperation.lastActivityTimestampMs ?? -1) < r.lastActivityTimestampMs) {
        latestOperation = r;
      }
    }
  }

  return { latestEntry, latestExit, latestOperation };
}

export function computeFlowStageMetrics(records: EnrichedLorryRecord[]): FlowStageMetric[] {
  const stageDefinitions: Array<{
    stageKey: FlowStageKey;
    title: string;
    subtitle: string;
    departmentLabel: string;
  }> = [
    {
      stageKey: "GATE_ENTRY",
      title: "Main Gate Entry",
      subtitle: "Security registration & gate pass",
      departmentLabel: "Main Gate",
    },
    {
      stageKey: "INITIAL_WEIGHMENT",
      title: "Initial Weighment",
      subtitle: "Mill & Electric Gross",
      departmentLabel: "Weighbridges",
    },
    {
      stageKey: "LOADING_UNLOADING",
      title: "Loading / Unloading",
      subtitle: "Godown / Finish Good yard",
      departmentLabel: "Yard / Mill Dept",
    },
    {
      stageKey: "FINAL_WEIGHMENT",
      title: "Final Weighment",
      subtitle: "Mill & Electric Tare",
      departmentLabel: "Weighbridges",
    },
    {
      stageKey: "DEPT_CLEARANCE",
      title: "Dept Clearance",
      subtitle: "Store / Finish Good approval",
      departmentLabel: "Store & FG Dept",
    },
    {
      stageKey: "GATE_EXIT",
      title: "Gate Exit",
      subtitle: "Final check & departure",
      departmentLabel: "Main Gate",
    },
  ];

  const activeRecords = records.filter((r) => r.classification === "VERIFIED_ACTIVE");
  const completedTodayOrActive = records.filter(
    (r) => r.classification === "VERIFIED_ACTIVE" || r.isExitedToday
  );

  return stageDefinitions.map((def) => {
    const atStage = activeRecords.filter((r) => r.currentStageKey === def.stageKey);
    const waitingCount = atStage.length;
    const delayedCount = atStage.filter((r) => r.isOverdue).length;

    let completedCount = 0;
    const waitDurations: number[] = [];

    for (const r of completedTodayOrActive) {
      if (def.stageKey === "GATE_ENTRY" && r.hasValidEntryTimestamp) completedCount++;
      else if (
        def.stageKey === "INITIAL_WEIGHMENT" &&
        ((r.millGrossWeight || 0) > 0 || (r.electricGrossWeight || 0) > 0)
      ) {
        completedCount++;
      } else if (
        def.stageKey === "LOADING_UNLOADING" &&
        (String(r.unloadStatus || "").toLowerCase() === "true" ||
          r.currentStageKey === "FINAL_WEIGHMENT" ||
          r.currentStageKey === "GATE_EXIT")
      ) {
        completedCount++;
      } else if (
        def.stageKey === "FINAL_WEIGHMENT" &&
        ((r.millTareWeight || 0) > 0 || (r.electricTareWeight || 0) > 0)
      ) {
        completedCount++;
      } else if (
        def.stageKey === "DEPT_CLEARANCE" &&
        (Boolean(r.deptApprovedBy) || r.currentStageKey === "GATE_EXIT")
      ) {
        completedCount++;
      } else if (def.stageKey === "GATE_EXIT" && r.classification === "COMPLETED_VISIT") {
        completedCount++;
      }
    }

    for (const r of atStage) {
      if (r.durationInsideMs !== null) {
        waitDurations.push(r.durationInsideMs);
      }
    }

    const avgMs =
      waitDurations.length > 0
        ? waitDurations.reduce((acc, v) => acc + v, 0) / waitDurations.length
        : null;

    return {
      stageKey: def.stageKey,
      title: def.title,
      subtitle: def.subtitle,
      totalCount: atStage.length + (def.stageKey === "GATE_EXIT" ? completedTodayOrActive.filter((r) => r.isExitedToday).length : 0),
      waitingCount,
      delayedCount,
      completedCount,
      avgWaitingText: avgMs !== null ? formatShortDuration(avgMs) : "Not Recorded",
      departmentLabel: def.departmentLabel,
    };
  });
}

export function filterRecordsByTab(
  records: EnrichedLorryRecord[],
  tab: GateFilterTab
): EnrichedLorryRecord[] {
  switch (tab) {
    case "LIVE_VEHICLES":
      return records.filter((r) => r.classification === "VERIFIED_ACTIVE");
    case "TODAYS_ENTRIES":
      return records.filter((r) => r.isEnteredToday);
    case "TODAYS_EXITS":
      return records.filter((r) => r.isExitedToday);
    case "WAITING_VEHICLES":
      return records.filter(
        (r) =>
          r.classification === "VERIFIED_ACTIVE" &&
          (isWeighmentWaitingStatus(r) ||
            isLoadingOrUnloadingStatus(r) ||
            r.status === "STORE_PENDING" ||
            r.status === "OTHER_PENDING" ||
            r.status === "GATE_ENTRY")
      );
    case "OVERDUE_VEHICLES":
      return records.filter((r) => r.classification === "VERIFIED_ACTIVE" && r.isOverdue);
    case "VEHICLE_HISTORY":
      return records.filter((r) => r.classification === "COMPLETED_VISIT");
    case "REQUIRES_REVIEW":
      return records.filter(
        (r) =>
          r.classification === "HISTORICAL_INCOMPLETE" ||
          r.classification === "REQUIRES_VERIFICATION" ||
          r.reviewReasons.length > 0
      );
    case "ALL_RECORDS":
    default:
      return records;
  }
}

export function getVehiclePreviousVisits(
  allRecords: EnrichedLorryRecord[],
  targetRecord: EnrichedLorryRecord
): EnrichedLorryRecord[] {
  const key = normalizeLorryKey(targetRecord.lorryNo);
  if (!key) return [targetRecord];
  return allRecords
    .filter((r) => normalizeLorryKey(r.lorryNo) === key)
    .sort((a, b) => (b.entryTimestampMs ?? 0) - (a.entryTimestampMs ?? 0));
}
