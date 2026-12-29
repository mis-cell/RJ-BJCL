import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  Scale,
  Users
} from 'lucide-react';
import {
  FinancialUnit,
  MillInspectionQualityRecord,
  ReportExportColumn,
  ReportTransactionLine,
  SystemReportDataset,
  formatCount,
  formatCurrencyINR,
  formatDisplayDate,
  formatPercent,
  formatQuantityMT,
  isDirectBrokerName,
  resolveConsolidatedBrokerBucket
} from '../../services/systemReportEngine';
import { resolveClosureMrKey } from '../../lib/poAutoClosure';
import { normalizeFinalMrNo } from '../../lib/mrNumberUtils';
import { EnterpriseDataTable, EnterpriseTableColumn } from './EnterpriseDataTable';
import { DrillDownNode } from './EnterpriseDrillDownModal';
import { ActiveReportExportPayload } from './ExecutiveOverviewView';

interface BrokerLedgerReportViewProps {
  dataset: SystemReportDataset;
  financialUnit: FinancialUnit;
  reportingPeriodLabel: string;
  onOpenDrillDown: (node: DrillDownNode) => void;
  onExportReady: (payload: ActiveReportExportPayload) => void;
}

type LedgerFilterMode = 'ALL' | 'PENDING' | 'EXCESS' | 'BOTH' | 'SHORT_CLOSED' | 'BALANCED';
type ExpandTabMode = 'PO_BREAKDOWN' | 'ASSOCIATED_BROKERS';

interface AssociatedBrokerSummary {
  name: string;
  totalPos: number;
  openPos: number;
  closedPos: number;
  contractMt: number;
  receivedMt: number;
  openPendingMt: number;
  excessMt: number;
  shortClosedMt: number;
  netBalanceMt: number;
  transactions: ReportTransactionLine[];
}

export interface BrokerLedgerRow {
  key: string;
  masterBroker: string;
  groupType: 'MAIN_GROUP' | 'UNGROUPED';
  totalPos: number;
  openPos: number;
  closedPos: number;
  pendingPos: number;
  excessPos: number;
  shortClosedPos: number;
  contractMt: number;
  receivedMt: number;
  openPendingMt: number;
  excessMt: number;
  shortClosedMt: number;
  netBalanceMt: number;
  completionPct: number;
  purchaseValue: number;
  statusLabel: string;
  statusTone: 'pending' | 'excess' | 'mixed' | 'short' | 'clear';
  allTransactions: ReportTransactionLine[];
  openTransactions: ReportTransactionLine[];
  closedTransactions: ReportTransactionLine[];
  excessTransactions: ReportTransactionLine[];
  shortClosedTransactions: ReportTransactionLine[];
  associatedBrokers: AssociatedBrokerSummary[];
}

const EPS = 0.001;

const NON_PO_TOKENS = new Set([
  '', '20262027', '20252026', '202627', '202526', 'normal', 'special',
  'pending', 'temp', 'final', 'finalpo', 'direct', 'no', 'yes', 'mr', 'bales', 'loose',
  'na', 'none', 'null', 'undefined'
]);

const cleanPoToken = (v: any): string =>
  String(v || '').trim().replace(/[^a-z0-9]/gi, '').toLowerCase();

const getLedgerPoMatchKeys = (candidates: any[]): string[] => {
  const keys = new Set<string>();
  for (const cand of candidates) {
    const raw = String(cand || '').trim().replace(/^#+/, '').trim().toUpperCase();
    if (!raw || raw === '-' || raw === 'N/A' || raw === 'UNDEFINED' || raw === 'PENDING P.O.') continue;
    const clean = cleanPoToken(raw);
    if (!clean || NON_PO_TOKENS.has(clean)) continue;
    keys.add(`R:${raw}`);
    keys.add(`C:${clean}`);
    const hasTrailingPtfTag = /\s*\(\s*PTF\s*\)\s*$/i.test(raw);
    const noPtf = raw.replace(/\s*\(\s*PTF\s*\)\s*$/i, '').trim();
    if (noPtf && noPtf !== raw) {
      keys.add(`R:${noPtf}`);
      const cleanNoPtf = cleanPoToken(noPtf);
      if (cleanNoPtf && !NON_PO_TOKENS.has(cleanNoPtf)) keys.add(`C:${cleanNoPtf}`);
    }
    const isStandalonePtf = !hasTrailingPtfTag && /^PTF[-/\s]/i.test(noPtf);
    const fyMatch = noPtf.match(/(20\d{2})[-/](20\d{2})/);
    const fyTag = fyMatch ? `${fyMatch[1]}_${fyMatch[2]}` : '';
    const withoutPrefix = noPtf
      .replace(/^BJCL\//i, '')
      .replace(/^BJC\//i, '')
      .replace(/^BJC/i, '')
      .replace(/^PO[-/]/i, '')
      .replace(/^PTF[-/]/i, '')
      .replace(/\(PTF\)/gi, '');
    const withoutYear = withoutPrefix
      .replace(/20\d{2}-20\d{2}/g, '')
      .replace(/20\d{2}\/20\d{2}/g, '')
      .replace(/20\d{2}20\d{2}/g, '')
      .replace(/\/\d{2}-\d{2}$/g, '')
      .replace(/^\d{2}-\d{2}\//g, '')
      .replace(/[^0-9A-Z]/g, '');
    const strippedZeros = withoutYear.replace(/^0+/, '') || '';
    if (strippedZeros && !NON_PO_TOKENS.has(strippedZeros.toLowerCase())) {
      const core = isStandalonePtf ? `PTF_${strippedZeros}` : strippedZeros;
      keys.add(fyTag ? `S:${fyTag}:${core}` : `S:${core}`);
    }
  }
  return Array.from(keys);
};

const isValidPoToken = (v: any): boolean => {
  const raw = String(v || '').trim().replace(/^#+/, '').trim().toUpperCase();
  if (!raw || raw === '-' || raw === 'N/A' || raw === 'NONE' || raw === 'NULL' || raw === 'UNDEFINED' || raw === 'PENDING P.O.') {
    return false;
  }
  const clean = cleanPoToken(raw);
  return Boolean(clean && !NON_PO_TOKENS.has(clean));
};

const getPrimaryLedgerPoKeys = (poNo: any, saudaNo: any): string[] => {
  if (isValidPoToken(poNo)) {
    return getLedgerPoMatchKeys([poNo]);
  }
  if (isValidPoToken(saudaNo)) {
    return getLedgerPoMatchKeys([saudaNo]);
  }
  return [];
};

interface MillInspPoSummary {
  receivedMt: number;
  mrCount: number;
  mrNos: string[];
  hasMillInsp: boolean;
}

const isTxnOpen = (t: ReportTransactionLine) => !t.isClosed && t.saudaStatus !== 'COMPLETED';

const getTxnOpenPendingMt = (open: boolean, contractMt: number, millInsp: MillInspPoSummary) => {
  if (!open) return 0;
  const diff = contractMt - millInsp.receivedMt;
  return diff > EPS ? diff : 0;
};

const getTxnMillExcessMt = (contractMt: number, millInsp: MillInspPoSummary) => {
  if (!millInsp.hasMillInsp) return 0;
  const diff = millInsp.receivedMt - contractMt;
  return diff > EPS ? diff : 0;
};

const getTxnMillShortClosedMt = (open: boolean, contractMt: number, millInsp: MillInspPoSummary) => {
  if (open) return 0;
  const diff = contractMt - millInsp.receivedMt;
  return diff > EPS ? diff : 0;
};

export const BrokerLedgerReportView: React.FC<BrokerLedgerReportViewProps> = ({
  dataset,
  financialUnit,
  reportingPeriodLabel,
  onOpenDrillDown,
  onExportReady
}) => {
  const [filterMode, setFilterMode] = useState<LedgerFilterMode>('ALL');
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const [expandViewByKey, setExpandViewByKey] = useState<Record<string, ExpandTabMode>>({});
  const [poTabFilterByKey, setPoTabFilterByKey] = useState<Record<string, 'ALL' | 'OPEN' | 'EXCESS' | 'SHORT_CLOSED'>>({});

  // Index ALL Mill Inspection records strictly by PO No (falling back to Sauda No only if PO No is blank)
  // so PO-date filters never drop inspections whose arrival/inspection occurred in a different period.
  const millInspIndexByPoKey = useMemo(() => {
    const idx = new Map<string, MillInspectionQualityRecord[]>();
    const sourceInspections = dataset.millInspections || dataset.filteredMillInspections || [];
    sourceInspections.forEach(rec => {
      if (!rec) return;
      const keys = getPrimaryLedgerPoKeys(rec.poNo, rec.saudaNo);
      keys.forEach(k => {
        const list = idx.get(k);
        if (!list) idx.set(k, [rec]);
        else if (!list.includes(rec)) list.push(rec);
      });
    });
    return idx;
  }, [dataset.millInspections, dataset.filteredMillInspections]);

  const getMillInspForTxn = useMemo(() => {
    return (t: ReportTransactionLine): MillInspPoSummary => {
      const keys = getPrimaryLedgerPoKeys(t.poNo, t.saudaNo);
      const mrWeightMap = new Map<string, number>();
      const mrDisplayMap = new Map<string, string>();
      const seenRecs = new Set<MillInspectionQualityRecord>();
      keys.forEach(k => {
        const list = millInspIndexByPoKey.get(k);
        if (!list) return;
        list.forEach(rec => {
          if (seenRecs.has(rec)) return;
          seenRecs.add(rec);
          const rawMrUpper = String(rec.mrNo || '').trim().toUpperCase();
          if (rawMrUpper.startsWith('AR')) return;
          const cleanMr = normalizeFinalMrNo(rec.mrNo);
          const mk = resolveClosureMrKey(cleanMr || rec.mrNo) || `MI_${rec.id}`;
          if (cleanMr && !mrDisplayMap.has(mk)) mrDisplayMap.set(mk, cleanMr);
          const wt = Math.max(0, Number(rec.receivedMt || 0));
          const prev = mrWeightMap.get(mk) || 0;
          if (wt > prev) mrWeightMap.set(mk, wt);
        });
      });
      let sum = 0;
      mrWeightMap.forEach(w => { sum += w; });
      const receivedMt = Math.round(sum * 1000) / 1000;
      const mrNos = Array.from(mrDisplayMap.values()).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      return {
        receivedMt,
        mrCount: mrWeightMap.size,
        mrNos,
        hasMillInsp: mrWeightMap.size > 0
      };
    };
  }, [millInspIndexByPoKey]);

  const ledgerRows: BrokerLedgerRow[] = useMemo(() => {
    const mainBrokerByUpper = new Map<string, string>();
    if (dataset.brokerGroupMap) {
      Object.values(dataset.brokerGroupMap).forEach(entry => {
        const clean = String(entry?.mainBroker || '').trim();
        if (clean && !isDirectBrokerName(clean) && clean.toUpperCase() !== 'NO BROKER') {
          mainBrokerByUpper.set(clean.toUpperCase(), clean);
        }
      });
    }

    const bucketMap = new Map<
      string,
      {
        masterBroker: string;
        groupType: 'MAIN_GROUP' | 'UNGROUPED';
        allTxns: ReportTransactionLine[];
        openTxns: ReportTransactionLine[];
        closedTxns: ReportTransactionLine[];
        excessTxns: ReportTransactionLine[];
        shortClosedTxns: ReportTransactionLine[];
        poSet: Set<string>;
        openPoSet: Set<string>;
        closedPoSet: Set<string>;
        excessPoSet: Set<string>;
        shortClosedPoSet: Set<string>;
        contractMt: number;
        receivedMt: number;
        openPendingMt: number;
        excessMt: number;
        shortClosedMt: number;
        purchaseValue: number;
        subMap: Map<string, AssociatedBrokerSummary>;
      }
    >();

    (dataset.filtered || []).forEach(t => {
      const bucket = resolveConsolidatedBrokerBucket({
        broker: t.broker,
        individualBroker: t.individualBroker,
        supplier: t.supplier,
        mainBrokerByUpper,
        groupMode: 'master'
      });

      if (!bucketMap.has(bucket.key)) {
        bucketMap.set(bucket.key, {
          masterBroker: bucket.name,
          groupType: bucket.groupType,
          allTxns: [],
          openTxns: [],
          closedTxns: [],
          excessTxns: [],
          shortClosedTxns: [],
          poSet: new Set<string>(),
          openPoSet: new Set<string>(),
          closedPoSet: new Set<string>(),
          excessPoSet: new Set<string>(),
          shortClosedPoSet: new Set<string>(),
          contractMt: 0,
          receivedMt: 0,
          openPendingMt: 0,
          excessMt: 0,
          shortClosedMt: 0,
          purchaseValue: 0,
          subMap: new Map<string, AssociatedBrokerSummary>()
        });
      }

      const b = bucketMap.get(bucket.key)!;
      const poKey = (t.poNo && t.poNo !== '-' && t.poNo !== 'Pending P.O.')
        ? t.poNo.trim().toUpperCase()
        : t.txnId;

      const open = isTxnOpen(t);
      const contract = Number(t.quantityMT || 0);
      const millInsp = getMillInspForTxn(t);
      // Strictly use Mill Inspection section net received MT for Received / Open Pending / Excess / Closed Short MT
      // so Net Balance MT === Excess MT - Pending MT (Open) - Closed Short MT always holds exactly.
      const received = millInsp.receivedMt;
      const openPending = getTxnOpenPendingMt(open, contract, millInsp);
      const excess = getTxnMillExcessMt(contract, millInsp);
      const shortClosed = getTxnMillShortClosedMt(open, contract, millInsp);

      const ledgerTxn: ReportTransactionLine = {
        ...t,
        arrivedWeightMT: received,
        pendingWeightMT: openPending,
        mrNo: millInsp.mrNos.length > 0 ? millInsp.mrNos.join(', ') : undefined
      };

      b.allTxns.push(ledgerTxn);
      b.poSet.add(poKey);
      b.contractMt += contract;
      b.receivedMt += received;
      b.openPendingMt += openPending;
      b.excessMt += excess;
      b.shortClosedMt += shortClosed;
      b.purchaseValue += Number(t.grossPurchaseValue || 0);

      if (open) {
        b.openTxns.push(ledgerTxn);
        b.openPoSet.add(poKey);
      } else {
        b.closedTxns.push(ledgerTxn);
        b.closedPoSet.add(poKey);
      }

      if (excess > 0) {
        b.excessTxns.push(ledgerTxn);
        b.excessPoSet.add(poKey);
      }

      if (shortClosed > 0) {
        b.shortClosedTxns.push(ledgerTxn);
        b.shortClosedPoSet.add(poKey);
      }

      const indNameRaw = String(t.individualBroker || t.broker || '').trim();
      const subName = (!indNameRaw || isDirectBrokerName(indNameRaw) || indNameRaw.toUpperCase() === 'NO BROKER')
        ? (String(t.supplier || '').trim() || 'DIRECT')
        : indNameRaw;
      const subKey = subName.toUpperCase();
      if (!b.subMap.has(subKey)) {
        b.subMap.set(subKey, {
          name: subName,
          totalPos: 0,
          openPos: 0,
          closedPos: 0,
          contractMt: 0,
          receivedMt: 0,
          openPendingMt: 0,
          excessMt: 0,
          shortClosedMt: 0,
          netBalanceMt: 0,
          transactions: []
        });
      }
      const sub = b.subMap.get(subKey)!;
      sub.totalPos += 1;
      if (open) sub.openPos += 1;
      else sub.closedPos += 1;
      sub.contractMt += contract;
      sub.receivedMt += received;
      sub.openPendingMt += openPending;
      sub.excessMt += excess;
      sub.shortClosedMt += shortClosed;
      sub.netBalanceMt = sub.receivedMt - sub.contractMt;
      sub.transactions.push(ledgerTxn);
    });

    return Array.from(bucketMap.entries())
      .map(([key, b]) => {
        const netBalanceMt = b.receivedMt - b.contractMt;
        const hasPending = b.openPoSet.size > 0 || b.openPendingMt > EPS;
        const hasExcess = b.excessMt > EPS;
        const hasShortClosed = b.shortClosedMt > EPS;

        let statusLabel = 'Balanced / Clear';
        let statusTone: BrokerLedgerRow['statusTone'] = 'clear';
        if (hasPending && hasExcess) {
          statusLabel = 'Pending & Excess';
          statusTone = 'mixed';
        } else if (hasPending) {
          statusLabel = 'Pending Open';
          statusTone = 'pending';
        } else if (hasExcess) {
          statusLabel = 'Excess';
          statusTone = 'excess';
        } else if (hasShortClosed) {
          statusLabel = 'Closed Short';
          statusTone = 'short';
        }

        const associatedBrokers = Array.from(b.subMap.values()).sort(
          (a, z) => z.openPendingMt - a.openPendingMt || z.excessMt - a.excessMt || z.contractMt - a.contractMt
        );

        return {
          key,
          masterBroker: b.masterBroker,
          groupType: b.groupType,
          totalPos: b.poSet.size,
          openPos: b.openPoSet.size,
          closedPos: b.closedPoSet.size,
          pendingPos: b.openPoSet.size,
          excessPos: b.excessPoSet.size,
          shortClosedPos: b.shortClosedPoSet.size,
          contractMt: b.contractMt,
          receivedMt: b.receivedMt,
          openPendingMt: b.openPendingMt,
          excessMt: b.excessMt,
          shortClosedMt: b.shortClosedMt,
          netBalanceMt,
          completionPct: b.contractMt > 0 ? (b.receivedMt / b.contractMt) * 100 : 0,
          purchaseValue: b.purchaseValue,
          statusLabel,
          statusTone,
          allTransactions: b.allTxns,
          openTransactions: b.openTxns,
          closedTransactions: b.closedTxns,
          excessTransactions: b.excessTxns,
          shortClosedTransactions: b.shortClosedTxns,
          associatedBrokers
        };
      })
      .sort((a, z) => z.openPendingMt - a.openPendingMt || z.excessMt - a.excessMt || z.contractMt - a.contractMt);
  }, [dataset.filtered, dataset.brokerGroupMap, getMillInspForTxn]);

  const filteredRows = useMemo(() => {
    switch (filterMode) {
      case 'PENDING':
        return ledgerRows.filter(r => r.openPos > 0 || r.openPendingMt > EPS);
      case 'EXCESS':
        return ledgerRows.filter(r => r.excessMt > EPS);
      case 'BOTH':
        return ledgerRows.filter(r => (r.openPos > 0 || r.openPendingMt > EPS) && r.excessMt > EPS);
      case 'SHORT_CLOSED':
        return ledgerRows.filter(r => r.shortClosedMt > EPS && r.openPos === 0);
      case 'BALANCED':
        return ledgerRows.filter(r => r.openPos === 0 && r.excessMt <= EPS && r.shortClosedMt <= EPS);
      default:
        return ledgerRows;
    }
  }, [ledgerRows, filterMode]);

  const summary = useMemo(() => {
    const totals = ledgerRows.reduce(
      (acc, r) => {
        acc.totalPos += r.totalPos;
        acc.openPos += r.openPos;
        acc.closedPos += r.closedPos;
        acc.excessPos += r.excessPos;
        acc.shortClosedPos += r.shortClosedPos;
        acc.contractMt += r.contractMt;
        acc.receivedMt += r.receivedMt;
        acc.openPendingMt += r.openPendingMt;
        acc.excessMt += r.excessMt;
        acc.shortClosedMt += r.shortClosedMt;
        acc.purchaseValue += r.purchaseValue;
        return acc;
      },
      {
        totalPos: 0,
        openPos: 0,
        closedPos: 0,
        excessPos: 0,
        shortClosedPos: 0,
        contractMt: 0,
        receivedMt: 0,
        openPendingMt: 0,
        excessMt: 0,
        shortClosedMt: 0,
        purchaseValue: 0
      }
    );

    const pendingBrokerCount = ledgerRows.filter(r => r.openPos > 0 || r.openPendingMt > EPS).length;
    const excessBrokerCount = ledgerRows.filter(r => r.excessMt > EPS).length;
    const bothBrokerCount = ledgerRows.filter(r => (r.openPos > 0 || r.openPendingMt > EPS) && r.excessMt > EPS).length;
    const shortClosedBrokerCount = ledgerRows.filter(r => r.shortClosedMt > EPS && r.openPos === 0).length;
    const balancedBrokerCount = ledgerRows.filter(r => r.openPos === 0 && r.excessMt <= EPS && r.shortClosedMt <= EPS).length;

    return {
      ...totals,
      brokerCount: ledgerRows.length,
      pendingBrokerCount,
      excessBrokerCount,
      bothBrokerCount,
      shortClosedBrokerCount,
      balancedBrokerCount,
      netBalanceMt: totals.receivedMt - totals.contractMt,
      allOpenTxns: ledgerRows.flatMap(r => r.openTransactions),
      allExcessTxns: ledgerRows.flatMap(r => r.excessTransactions),
      allShortClosedTxns: ledgerRows.flatMap(r => r.shortClosedTransactions)
    };
  }, [ledgerRows]);

  const toggleExpand = (key: string) => {
    setExpandedKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const allExpanded = filteredRows.length > 0 && filteredRows.every(r => expandedKeys.has(r.key));
  const toggleExpandAll = () => {
    if (allExpanded) setExpandedKeys(new Set());
    else setExpandedKeys(new Set(filteredRows.map(r => r.key)));
  };

  const columns: EnterpriseTableColumn<BrokerLedgerRow>[] = useMemo(
    () => [
      {
        key: 'masterBroker',
        label: 'Master Broker',
        lockedVisible: true,
        totalMode: 'none',
        getValue: r => r.masterBroker,
        clickable: true,
        onClick: r =>
          onOpenDrillDown({
            type: 'transactions',
            title: `${r.masterBroker} — BROKER LEDGER PO REGISTER`,
            reportingPeriod: reportingPeriodLabel,
            records: r.allTransactions
          }),
        renderCell: r => (
          <div className="min-w-[180px]">
            <div className="font-semibold text-[#171717] hover:text-[#D94B5A] transition-colors leading-tight">
              {r.masterBroker}
            </div>
            <div className="text-[10px] text-[#64748B] tabular-nums mt-0.5">
              {r.associatedBrokers.length} {r.associatedBrokers.length === 1 ? 'Broker / Party' : 'Brokers / Parties'}
              {r.groupType === 'MAIN_GROUP' ? ' · Master Group' : ' · Direct / Single'}
            </div>
          </div>
        )
      },
      {
        key: 'totalPos',
        label: 'Total POs',
        type: 'count',
        align: 'right',
        totalMode: 'sum',
        getValue: r => r.totalPos
      },
      {
        key: 'openPos',
        label: 'Open POs',
        type: 'count',
        align: 'right',
        totalMode: 'sum',
        getValue: r => r.openPos,
        clickable: true,
        onClick: r => {
          if (r.openTransactions.length === 0) return;
          onOpenDrillDown({
            type: 'transactions',
            title: `${r.masterBroker} — OPEN PENDING POs`,
            reportingPeriod: reportingPeriodLabel,
            records: r.openTransactions,
            viewMode: 'pending_po'
          });
        },
        renderCell: r => (
          <span className={`tabular-nums font-semibold ${r.openPos > 0 ? 'text-[#92400E] hover:underline' : 'text-[#94A3B8]'}`}>
            {formatCount(r.openPos)}
          </span>
        )
      },
      {
        key: 'closedPos',
        label: 'Closed POs',
        type: 'count',
        align: 'right',
        totalMode: 'sum',
        getValue: r => r.closedPos,
        clickable: true,
        onClick: r => {
          if (r.closedTransactions.length === 0) return;
          onOpenDrillDown({
            type: 'transactions',
            title: `${r.masterBroker} — CLOSED POs`,
            reportingPeriod: reportingPeriodLabel,
            records: r.closedTransactions
          });
        },
        renderCell: r => (
          <span className="tabular-nums text-[#475569] hover:text-[#171717]">
            {formatCount(r.closedPos)}
          </span>
        )
      },
      {
        key: 'contractMt',
        label: 'Contract MT',
        type: 'mt',
        align: 'right',
        totalMode: 'sum',
        getValue: r => r.contractMt
      },
      {
        key: 'receivedMt',
        label: 'Mill Insp. MT',
        type: 'mt',
        align: 'right',
        totalMode: 'sum',
        getValue: r => r.receivedMt
      },
      {
        key: 'openPendingMt',
        label: 'Pending MT (Open)',
        type: 'mt',
        align: 'right',
        totalMode: 'sum',
        getValue: r => r.openPendingMt,
        clickable: true,
        onClick: r => {
          if (r.openTransactions.length === 0) return;
          onOpenDrillDown({
            type: 'transactions',
            title: `${r.masterBroker} — OPEN PENDING MT DETAILS`,
            reportingPeriod: reportingPeriodLabel,
            records: r.openTransactions,
            viewMode: 'pending_po'
          });
        },
        renderCell: r => (
          <span className={`tabular-nums font-semibold ${r.openPendingMt > EPS ? 'text-[#B45309] hover:underline' : 'text-[#94A3B8]'}`}>
            {formatQuantityMT(r.openPendingMt)}
          </span>
        )
      },
      {
        key: 'excessPos',
        label: 'Excess POs',
        type: 'count',
        align: 'right',
        totalMode: 'sum',
        getValue: r => r.excessPos,
        clickable: true,
        onClick: r => {
          if (r.excessTransactions.length === 0) return;
          onOpenDrillDown({
            type: 'transactions',
            title: `${r.masterBroker} — EXCESS RECEIVED POs`,
            reportingPeriod: reportingPeriodLabel,
            records: r.excessTransactions
          });
        },
        renderCell: r => (
          <span className={`tabular-nums font-semibold ${r.excessPos > 0 ? 'text-[#166534] hover:underline' : 'text-[#94A3B8]'}`}>
            {formatCount(r.excessPos)}
          </span>
        )
      },
      {
        key: 'excessMt',
        label: 'Excess MT',
        type: 'mt',
        align: 'right',
        totalMode: 'sum',
        getValue: r => r.excessMt,
        clickable: true,
        onClick: r => {
          if (r.excessTransactions.length === 0) return;
          onOpenDrillDown({
            type: 'transactions',
            title: `${r.masterBroker} — EXCESS MT PO DETAILS`,
            reportingPeriod: reportingPeriodLabel,
            records: r.excessTransactions
          });
        },
        renderCell: r => (
          <span className={`tabular-nums font-semibold ${r.excessMt > EPS ? 'text-[#166534] hover:underline' : 'text-[#94A3B8]'}`}>
            {r.excessMt > EPS ? `+${formatQuantityMT(r.excessMt)}` : '0.000'}
          </span>
        )
      },
      {
        key: 'shortClosedMt',
        label: 'Closed Short MT',
        type: 'mt',
        align: 'right',
        totalMode: 'sum',
        getValue: r => r.shortClosedMt,
        clickable: true,
        onClick: r => {
          if (r.shortClosedTransactions.length === 0) return;
          onOpenDrillDown({
            type: 'transactions',
            title: `${r.masterBroker} — CLOSED SHORTFALL POs`,
            reportingPeriod: reportingPeriodLabel,
            records: r.shortClosedTransactions
          });
        },
        renderCell: r => (
          <span className={`tabular-nums ${r.shortClosedMt > EPS ? 'text-[#B91C1C] font-medium hover:underline' : 'text-[#94A3B8]'}`}>
            {formatQuantityMT(r.shortClosedMt)}
          </span>
        )
      },
      {
        key: 'netBalanceMt',
        label: 'Net Balance MT',
        type: 'mt',
        align: 'right',
        totalMode: 'sum',
        getValue: r => r.netBalanceMt,
        renderCell: r => {
          const v = r.netBalanceMt;
          const color =
            v > EPS ? 'text-[#166534]' : v < -EPS ? 'text-[#DC2626]' : 'text-[#64748B]';
          return (
            <span className={`tabular-nums font-semibold ${color}`}>
              {v > EPS ? `+${formatQuantityMT(v)}` : formatQuantityMT(v)}
            </span>
          );
        }
      },
      {
        key: 'completionPct',
        label: 'Comp. %',
        type: 'percent',
        align: 'right',
        totalMode: 'none',
        grandTotalValue: summary.contractMt > 0 ? (summary.receivedMt / summary.contractMt) * 100 : 0,
        getValue: r => r.completionPct,
        renderCell: r => (
          <span className="tabular-nums text-[#334155]">
            {formatPercent(r.completionPct)}
          </span>
        )
      },
      {
        key: 'purchaseValue',
        label: 'Contract Value',
        type: 'currency',
        align: 'right',
        defaultHidden: true,
        totalMode: 'sum',
        getValue: r => r.purchaseValue
      },
      {
        key: 'statusLabel',
        label: 'Status',
        align: 'left',
        totalMode: 'none',
        getValue: r => r.statusLabel,
        renderCell: r => {
          const dotColor =
            r.statusTone === 'pending'
              ? 'bg-[#D97706]'
              : r.statusTone === 'excess'
                ? 'bg-[#16A34A]'
                : r.statusTone === 'mixed'
                  ? 'bg-[#D94B5A]'
                  : r.statusTone === 'short'
                    ? 'bg-[#DC2626]'
                    : 'bg-[#94A3B8]';
          const textColor =
            r.statusTone === 'pending'
              ? 'text-[#92400E]'
              : r.statusTone === 'excess'
                ? 'text-[#166534]'
                : r.statusTone === 'mixed'
                  ? 'text-[#9F1239]'
                  : r.statusTone === 'short'
                    ? 'text-[#991B1B]'
                    : 'text-[#475569]';
          return (
            <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap ${textColor}`}>
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
              {r.statusLabel}
            </span>
          );
        }
      }
    ],
    [onOpenDrillDown, reportingPeriodLabel, summary.contractMt, summary.receivedMt]
  );

  const exportColumns: ReportExportColumn<BrokerLedgerRow>[] = useMemo(
    () => [
      { key: 'masterBroker', label: 'Master Broker', getValue: r => r.masterBroker },
      { key: 'totalPos', label: 'Total POs', type: 'count', totalMode: 'sum', getValue: r => r.totalPos },
      { key: 'openPos', label: 'Open POs', type: 'count', totalMode: 'sum', getValue: r => r.openPos },
      { key: 'closedPos', label: 'Closed POs', type: 'count', totalMode: 'sum', getValue: r => r.closedPos },
      { key: 'contractMt', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.contractMt },
      { key: 'receivedMt', label: 'Mill Insp. MT', type: 'mt', totalMode: 'sum', getValue: r => r.receivedMt },
      { key: 'openPendingMt', label: 'Pending MT (Open)', type: 'mt', totalMode: 'sum', getValue: r => r.openPendingMt },
      { key: 'excessPos', label: 'Excess POs', type: 'count', totalMode: 'sum', getValue: r => r.excessPos },
      { key: 'excessMt', label: 'Excess MT', type: 'mt', totalMode: 'sum', getValue: r => r.excessMt },
      { key: 'shortClosedMt', label: 'Closed Short MT', type: 'mt', totalMode: 'sum', getValue: r => r.shortClosedMt },
      { key: 'netBalanceMt', label: 'Net Balance MT', type: 'mt', totalMode: 'sum', getValue: r => r.netBalanceMt },
      {
        key: 'completionPct',
        label: 'Completion %',
        type: 'percent',
        grandTotalValue: summary.contractMt > 0 ? (summary.receivedMt / summary.contractMt) * 100 : 0,
        getValue: r => r.completionPct
      },
      { key: 'purchaseValue', label: 'Contract Value', type: 'currency', totalMode: 'sum', getValue: r => r.purchaseValue },
      { key: 'statusLabel', label: 'Status', getValue: r => r.statusLabel }
    ],
    [summary.contractMt, summary.receivedMt]
  );

  useEffect(() => {
    onExportReady({
      filenameBase: 'master_broker_ledger',
      reportName: 'Master Broker Ledger — Pending & Excess Position',
      columns: exportColumns,
      rows: filteredRows
    });
  }, [exportColumns, filteredRows, onExportReady]);

  const filterOptions: Array<{ id: LedgerFilterMode; label: string; count: number }> = [
    { id: 'ALL', label: 'All Brokers', count: summary.brokerCount },
    { id: 'PENDING', label: 'Has Pending (Open)', count: summary.pendingBrokerCount },
    { id: 'EXCESS', label: 'Has Excess', count: summary.excessBrokerCount },
    { id: 'BOTH', label: 'Pending & Excess', count: summary.bothBrokerCount },
    { id: 'SHORT_CLOSED', label: 'Closed Short Only', count: summary.shortClosedBrokerCount },
    { id: 'BALANCED', label: 'Balanced / Clear', count: summary.balancedBrokerCount }
  ];

  return (
    <div className="space-y-3">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
            <span>Master Brokers</span>
            <Users className="w-3.5 h-3.5 text-[#D94B5A]" />
          </div>
          <div className="text-lg font-bold text-[#171717] tabular-nums mt-1">
            {formatCount(summary.brokerCount)}
          </div>
          <div className="text-[10px] text-[#64748B] tabular-nums mt-0.5">
            {formatCount(summary.totalPos)} POs ({formatCount(summary.openPos)} Open · {formatCount(summary.closedPos)} Closed)
          </div>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
            <span>Contract MT</span>
            <Scale className="w-3.5 h-3.5 text-[#D94B5A]" />
          </div>
          <div className="text-lg font-bold text-[#171717] tabular-nums mt-1">
            {formatQuantityMT(summary.contractMt)} MT
          </div>
          <div className="text-[10px] text-[#64748B] tabular-nums mt-0.5">
            {formatCurrencyINR(summary.purchaseValue, financialUnit)}
          </div>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
            <span>Mill Insp. MT</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A]" />
          </div>
          <div className="text-lg font-bold text-[#171717] tabular-nums mt-1">
            {formatQuantityMT(summary.receivedMt)} MT
          </div>
          <div className="text-[10px] text-[#64748B] tabular-nums mt-0.5">
            {summary.contractMt > 0 ? formatPercent((summary.receivedMt / summary.contractMt) * 100) : '0.0%'} Received
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (summary.allOpenTxns.length === 0) return;
            onOpenDrillDown({
              type: 'transactions',
              title: 'BROKER LEDGER — ALL OPEN PENDING POs',
              reportingPeriod: reportingPeriodLabel,
              records: summary.allOpenTxns,
              viewMode: 'pending_po'
            });
          }}
          className="bg-[#FFFFFF] border border-[#E5E7EB] hover:border-[#D97706] rounded-xl p-3 text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#92400E]">
            <span>Open Pending MT</span>
            <Clock className="w-3.5 h-3.5 text-[#D97706]" />
          </div>
          <div className="text-lg font-bold text-[#B45309] tabular-nums mt-1">
            {formatQuantityMT(summary.openPendingMt)} MT
          </div>
          <div className="text-[10px] text-[#64748B] tabular-nums mt-0.5">
            {formatCount(summary.openPos)} Open POs · {formatCount(summary.pendingBrokerCount)} Brokers
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            if (summary.allExcessTxns.length === 0) return;
            onOpenDrillDown({
              type: 'transactions',
              title: 'BROKER LEDGER — ALL EXCESS POs',
              reportingPeriod: reportingPeriodLabel,
              records: summary.allExcessTxns
            });
          }}
          className="bg-[#FFFFFF] border border-[#E5E7EB] hover:border-[#16A34A] rounded-xl p-3 text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#166534]">
            <span>Excess MT</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#16A34A]" />
          </div>
          <div className="text-lg font-bold text-[#166534] tabular-nums mt-1">
            +{formatQuantityMT(summary.excessMt)} MT
          </div>
          <div className="text-[10px] text-[#64748B] tabular-nums mt-0.5">
            {formatCount(summary.excessPos)} Excess POs · {formatCount(summary.excessBrokerCount)} Brokers
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            if (summary.allShortClosedTxns.length === 0) return;
            onOpenDrillDown({
              type: 'transactions',
              title: 'BROKER LEDGER — CLOSED SHORTFALL POs',
              reportingPeriod: reportingPeriodLabel,
              records: summary.allShortClosedTxns
            });
          }}
          className="bg-[#FFFFFF] border border-[#E5E7EB] hover:border-[#DC2626] rounded-xl p-3 text-left transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#991B1B]">
            <span>Closed Short MT</span>
            <AlertTriangle className="w-3.5 h-3.5 text-[#DC2626]" />
          </div>
          <div className="text-lg font-bold text-[#B91C1C] tabular-nums mt-1">
            {formatQuantityMT(summary.shortClosedMt)} MT
          </div>
          <div className="text-[10px] text-[#64748B] tabular-nums mt-0.5">
            {formatCount(summary.shortClosedPos)} Short Closed POs
          </div>
        </button>

        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
            <span>Net Balance MT</span>
            {summary.netBalanceMt >= 0 ? (
              <ArrowUpRight className="w-3.5 h-3.5 text-[#16A34A]" />
            ) : (
              <ArrowDownRight className="w-3.5 h-3.5 text-[#DC2626]" />
            )}
          </div>
          <div
            className={`text-lg font-bold tabular-nums mt-1 ${
              summary.netBalanceMt > EPS
                ? 'text-[#166534]'
                : summary.netBalanceMt < -EPS
                  ? 'text-[#DC2626]'
                  : 'text-[#171717]'
            }`}
          >
            {summary.netBalanceMt > EPS ? `+${formatQuantityMT(summary.netBalanceMt)}` : formatQuantityMT(summary.netBalanceMt)} MT
          </div>
          <div className="text-[10px] text-[#64748B] mt-0.5">
            Received minus Contract
          </div>
        </div>
      </div>

      {/* Main Broker Ledger Table */}
      <EnterpriseDataTable<BrokerLedgerRow>
        title="Master Broker Ledger (Open Pending vs Excess)"
        columns={columns}
        rows={filteredRows}
        financialUnit={financialUnit}
        exportFileName="master_broker_ledger"
        exportColumns={exportColumns}
        exportMeta={{
          reportName: 'Master Broker Ledger — Pending & Excess Position',
          reportingPeriod: reportingPeriodLabel,
          orientation: 'landscape'
        }}
        defaultSortKey="openPendingMt"
        defaultSortDir="desc"
        defaultPageSize={50}
        getRowKey={r => r.key}
        expandedRowKeys={expandedKeys}
        onToggleExpandRow={toggleExpand}
        isRowExpandable={r => r.allTransactions.length > 0}
        emptyMessage="No brokers match the selected ledger filter."
        toolbarExtra={
          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="flex items-center gap-1 overflow-x-auto">
              {filterOptions.map(opt => {
                const active = filterMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFilterMode(opt.id)}
                    className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                      active
                        ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                        : 'bg-[#FFFFFF] text-[#334155] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:border-[#FBCFCB] hover:text-[#D94B5A]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className={`tabular-nums text-[10px] ${active ? 'text-white/85' : 'text-[#64748B]'}`}>
                      {formatCount(opt.count)}
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={toggleExpandAll}
              className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] text-[#334155] hover:bg-[#F8FAFC] whitespace-nowrap shrink-0 inline-flex items-center gap-1 cursor-pointer"
              title={allExpanded ? 'Collapse all broker breakdowns' : 'Expand all broker breakdowns'}
            >
              {allExpanded ? <ChevronsDownUp className="w-3.5 h-3.5" /> : <ChevronsUpDown className="w-3.5 h-3.5" />}
              <span>{allExpanded ? 'Collapse All' : 'Expand All'}</span>
            </button>
          </div>
        }
        renderExpandedRow={r => {
          const activeTab: ExpandTabMode = expandViewByKey[r.key] || 'PO_BREAKDOWN';
          const poFilter = poTabFilterByKey[r.key] || 'ALL';
          const detailTxns =
            poFilter === 'OPEN'
              ? r.openTransactions
              : poFilter === 'EXCESS'
                ? r.excessTransactions
                : poFilter === 'SHORT_CLOSED'
                  ? r.shortClosedTransactions
                  : r.allTransactions;

          return (
            <div className="bg-[#FFFCFB] border-y border-[#E5E7EB] px-4 py-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setExpandViewByKey(prev => ({ ...prev, [r.key]: 'PO_BREAKDOWN' }))}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border whitespace-nowrap cursor-pointer ${
                      activeTab === 'PO_BREAKDOWN'
                        ? 'bg-[#171717] text-white border-[#171717]'
                        : 'bg-white text-[#475569] border-[#E5E7EB] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    PO Breakdown ({formatCount(r.allTransactions.length)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpandViewByKey(prev => ({ ...prev, [r.key]: 'ASSOCIATED_BROKERS' }))}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border whitespace-nowrap cursor-pointer ${
                      activeTab === 'ASSOCIATED_BROKERS'
                        ? 'bg-[#171717] text-white border-[#171717]'
                        : 'bg-white text-[#475569] border-[#E5E7EB] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    Associated Brokers / Parties ({formatCount(r.associatedBrokers.length)})
                  </button>
                </div>

                {activeTab === 'PO_BREAKDOWN' && (
                  <div className="flex items-center gap-1">
                    {([
                      { id: 'ALL', label: `All (${r.allTransactions.length})` },
                      { id: 'OPEN', label: `Open (${r.openTransactions.length})` },
                      { id: 'EXCESS', label: `Excess (${r.excessTransactions.length})` },
                      { id: 'SHORT_CLOSED', label: `Closed Short (${r.shortClosedTransactions.length})` }
                    ] as const).map(f => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setPoTabFilterByKey(prev => ({ ...prev, [r.key]: f.id }))}
                        className={`px-2 py-0.5 text-[10px] font-semibold rounded border whitespace-nowrap cursor-pointer ${
                          poFilter === f.id
                            ? 'bg-[#FDE7E6] text-[#D94B5A] border-[#FBCFCB]'
                            : 'bg-white text-[#64748B] border-[#E5E7EB] hover:text-[#171717]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {activeTab === 'ASSOCIATED_BROKERS' ? (
                <div className="overflow-x-auto border border-[#E5E7EB] rounded-lg bg-white">
                  <table className="w-full text-[11px]">
                    <thead className="bg-[#F8FAFC] border-b border-[#E5E7EB] text-[#475569]">
                      <tr>
                        <th className="text-left px-3 py-2 font-semibold">Associated Broker / Party</th>
                        <th className="text-right px-2.5 py-2 font-semibold">POs</th>
                        <th className="text-right px-2.5 py-2 font-semibold">Open</th>
                        <th className="text-right px-2.5 py-2 font-semibold">Closed</th>
                        <th className="text-right px-2.5 py-2 font-semibold">Contract MT</th>
                        <th className="text-right px-2.5 py-2 font-semibold">Received MT</th>
                        <th className="text-right px-2.5 py-2 font-semibold">Open Pending MT</th>
                        <th className="text-right px-2.5 py-2 font-semibold">Excess MT</th>
                        <th className="text-right px-2.5 py-2 font-semibold">Closed Short MT</th>
                        <th className="text-right px-3 py-2 font-semibold">Net MT</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {r.associatedBrokers.map(sub => (
                        <tr
                          key={sub.name}
                          onClick={() =>
                            onOpenDrillDown({
                              type: 'transactions',
                              title: `${sub.name} (${r.masterBroker}) — PO DETAILS`,
                              reportingPeriod: reportingPeriodLabel,
                              records: sub.transactions
                            })
                          }
                          className="hover:bg-[#FFF5F5] cursor-pointer transition-colors"
                        >
                          <td className="px-3 py-1.5 font-medium text-[#171717]">{sub.name}</td>
                          <td className="px-2.5 py-1.5 text-right tabular-nums">{formatCount(sub.totalPos)}</td>
                          <td className={`px-2.5 py-1.5 text-right tabular-nums font-semibold ${sub.openPos > 0 ? 'text-[#B45309]' : 'text-[#94A3B8]'}`}>
                            {formatCount(sub.openPos)}
                          </td>
                          <td className="px-2.5 py-1.5 text-right tabular-nums text-[#64748B]">{formatCount(sub.closedPos)}</td>
                          <td className="px-2.5 py-1.5 text-right tabular-nums">{formatQuantityMT(sub.contractMt)}</td>
                          <td className="px-2.5 py-1.5 text-right tabular-nums">{formatQuantityMT(sub.receivedMt)}</td>
                          <td className={`px-2.5 py-1.5 text-right tabular-nums font-semibold ${sub.openPendingMt > EPS ? 'text-[#B45309]' : 'text-[#94A3B8]'}`}>
                            {formatQuantityMT(sub.openPendingMt)}
                          </td>
                          <td className={`px-2.5 py-1.5 text-right tabular-nums font-semibold ${sub.excessMt > EPS ? 'text-[#166534]' : 'text-[#94A3B8]'}`}>
                            {sub.excessMt > EPS ? `+${formatQuantityMT(sub.excessMt)}` : '0.000'}
                          </td>
                          <td className={`px-2.5 py-1.5 text-right tabular-nums ${sub.shortClosedMt > EPS ? 'text-[#B91C1C]' : 'text-[#94A3B8]'}`}>
                            {formatQuantityMT(sub.shortClosedMt)}
                          </td>
                          <td className={`px-3 py-1.5 text-right tabular-nums font-semibold ${sub.netBalanceMt > EPS ? 'text-[#166534]' : sub.netBalanceMt < -EPS ? 'text-[#DC2626]' : 'text-[#64748B]'}`}>
                            {sub.netBalanceMt > EPS ? `+${formatQuantityMT(sub.netBalanceMt)}` : formatQuantityMT(sub.netBalanceMt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="overflow-x-auto border border-[#E5E7EB] rounded-lg bg-white max-h-[300px] overflow-y-auto">
                  <table className="w-full text-[11px]">
                    <thead className="bg-[#F8FAFC] border-b border-[#E5E7EB] text-[#475569] sticky top-0">
                      <tr>
                        <th className="text-left px-3 py-2 font-semibold">PO No</th>
                        <th className="text-left px-2.5 py-2 font-semibold">PO Date</th>
                        <th className="text-left px-2.5 py-2 font-semibold">Supplier</th>
                        <th className="text-left px-2.5 py-2 font-semibold">Area</th>
                        <th className="text-left px-2.5 py-2 font-semibold">Grade</th>
                        <th className="text-right px-2.5 py-2 font-semibold">Contract MT</th>
                        <th className="text-right px-2.5 py-2 font-semibold">Mill Insp. MT</th>
                        <th className="text-right px-2.5 py-2 font-semibold">Open Pending</th>
                        <th className="text-right px-2.5 py-2 font-semibold">Excess MT</th>
                        <th className="text-right px-2.5 py-2 font-semibold">Closed Short</th>
                        <th className="text-left px-3 py-2 font-semibold">Lorry Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {detailTxns.slice(0, 100).map(t => {
                        const open = isTxnOpen(t);
                        const millInsp = getMillInspForTxn(t);
                        const openPend = getTxnOpenPendingMt(open, Number(t.quantityMT || 0), millInsp);
                        const exc = getTxnMillExcessMt(Number(t.quantityMT || 0), millInsp);
                        const shrt = getTxnMillShortClosedMt(open, Number(t.quantityMT || 0), millInsp);
                        return (
                          <tr key={t.txnId} className="hover:bg-[#FFF5F5]">
                            <td className="px-3 py-1.5 font-semibold text-[#D94B5A] whitespace-nowrap">{t.poNo}</td>
                            <td className="px-2.5 py-1.5 text-[#475569] tabular-nums whitespace-nowrap">{formatDisplayDate(t.date)}</td>
                            <td className="px-2.5 py-1.5 text-[#171717] max-w-[180px] truncate">{t.supplier}</td>
                            <td className="px-2.5 py-1.5 text-[#475569]">{t.area || '-'}</td>
                            <td className="px-2.5 py-1.5 text-[#475569]">{t.grade || '-'}</td>
                            <td className="px-2.5 py-1.5 text-right tabular-nums">{formatQuantityMT(t.quantityMT)}</td>
                            <td className="px-2.5 py-1.5 text-right tabular-nums">{formatQuantityMT(millInsp.receivedMt)}</td>
                            <td className={`px-2.5 py-1.5 text-right tabular-nums font-semibold ${openPend > EPS ? 'text-[#B45309]' : 'text-[#94A3B8]'}`}>
                              {formatQuantityMT(openPend)}
                            </td>
                            <td className={`px-2.5 py-1.5 text-right tabular-nums font-semibold ${exc > EPS ? 'text-[#166534]' : 'text-[#94A3B8]'}`}>
                              {exc > EPS ? `+${formatQuantityMT(exc)}` : '0.000'}
                            </td>
                            <td className={`px-2.5 py-1.5 text-right tabular-nums ${shrt > EPS ? 'text-[#B91C1C]' : 'text-[#94A3B8]'}`}>
                              {formatQuantityMT(shrt)}
                            </td>
                            <td className="px-3 py-1.5 whitespace-nowrap">
                              <span className={`inline-flex items-center gap-1 text-[10px] font-semibold ${open ? 'text-[#92400E]' : 'text-[#475569]'}`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${open ? 'bg-[#D97706]' : 'bg-[#64748B]'}`} />
                                {open ? 'Open' : 'Closed'}
                                {t.contractLorries ? ` (${millInsp.mrCount}/${t.contractLorries})` : ''}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                      {detailTxns.length === 0 && (
                        <tr>
                          <td colSpan={11} className="px-3 py-6 text-center text-[#64748B]">
                            No POs match this breakdown filter.
                          </td>
                        </tr>
                      )}
                      {detailTxns.length > 100 && (
                        <tr>
                          <td colSpan={11} className="px-3 py-2 text-center text-[10px] text-[#64748B] bg-[#F8FAFC]">
                            Showing first 100 of {formatCount(detailTxns.length)} POs. Click the Master Broker name above to open all records.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        }}
      />
    </div>
  );
};
