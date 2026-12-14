import React, { useEffect, useMemo, useState } from 'react';
import { History, RefreshCcw } from 'lucide-react';
import {
  AuditExceptionCategory,
  FinancialUnit,
  SystemReportDataset,
  formatCount,
  formatCurrencyINR,
  formatDisplayDate,
  formatQuantityMT
} from '../../services/systemReportEngine';
import { fetchAppAuditLogs, AppAuditLogEntry } from '../../services/auditLogService';
import {
  FullDatasetVerticalColumnChart,
  MatrixHeatmapGrid,
  ModernDoughnutChart
} from './EnterpriseCharts';
import { EnterpriseDataTable, EnterpriseTableColumn } from './EnterpriseDataTable';
import { DrillDownNode } from './EnterpriseDrillDownModal';
import { ActiveReportExportPayload } from './ExecutiveOverviewView';
import { ReportDefinition } from './reportCatalog';

interface ExceptionAuditWorkspaceProps {
  report: ReportDefinition;
  dataset: SystemReportDataset;
  financialUnit: FinancialUnit;
  reportingPeriodLabel: string;
  onOpenDrillDown: (node: DrillDownNode) => void;
  onExportReady: (payload: ActiveReportExportPayload) => void;
}

const CATEGORY_LABELS: Record<AuditExceptionCategory, string> = {
  rate_mismatch: 'Rate Mismatch',
  qty_mismatch: 'Quantity Mismatch',
  payment_mismatch: 'Payment Mismatch',
  settlement_mismatch: 'Settlement Mismatch',
  duplicate_txn: 'Duplicate Transactions',
  missing_txn: 'Missing Transactions',
  unlinked_po: 'Unlinked POs',
  unlinked_mr: 'Unlinked MRs'
};

export const ExceptionAuditWorkspace: React.FC<ExceptionAuditWorkspaceProps> = ({
  report,
  dataset,
  financialUnit,
  reportingPeriodLabel,
  onOpenDrillDown,
  onExportReady
}) => {
  const sk = report.subjectKey;
  const allExceptions = dataset.filteredAuditExceptions || [];
  const txns = dataset.filtered;

  // System Change Log state
  const [auditLogs, setAuditLogs] = useState<AppAuditLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [logModuleFilter, setLogModuleFilter] = useState('ALL');
  const [logUserFilter, setLogUserFilter] = useState('ALL');
  const [barMode, setBarMode] = useState<'section' | 'user'>('section');

  useEffect(() => {
    if (sk !== 'system_change_log') return;
    let mounted = true;
    const load = async () => {
      setLoadingLogs(true);
      try {
        const res = await fetchAppAuditLogs({ limit: 1500 });
        if (mounted) setAuditLogs(res || []);
      } catch (e) {
        console.warn('Could not load system audit logs:', e);
        if (mounted) setAuditLogs([]);
      } finally {
        if (mounted) setLoadingLogs(false);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [sk]);

  // 1. SYSTEM CHANGE LOG VIEW (Vertical Columns + Heatmap + Searchable Ledger)
  const filteredAuditLogs = useMemo(() => {
    return auditLogs.filter(l => {
      if (logModuleFilter !== 'ALL' && (l.module || 'General') !== logModuleFilter) return false;
      if (logUserFilter !== 'ALL' && (l.user_name || 'System') !== logUserFilter) return false;
      return true;
    });
  }, [auditLogs, logModuleFilter, logUserFilter]);

  const dailyAuditCols = useMemo(() => {
    const map = new Map<string, number>();
    filteredAuditLogs.forEach(l => {
      const dk = String(l.timestamp || l.created_at || '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(dk)) {
        map.set(dk, (map.get(dk) || 0) + 1);
      }
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-45)
      .map(([date, edits]) => ({ name: formatDisplayDate(date), value: edits, label: formatCount(edits) }));
  }, [filteredAuditLogs]);

  const entityAuditCols = useMemo(() => {
    const map = new Map<string, number>();
    filteredAuditLogs.forEach(l => {
      const k = barMode === 'section' ? (l.module || 'General') : (l.user_name || 'System');
      map.set(k, (map.get(k) || 0) + 1);
    });
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, val]) => ({ name, value: val, label: formatCount(val) }));
  }, [filteredAuditLogs, barMode]);

  const auditHeatmap = useMemo(() => {
    const dateSet = new Set<string>();
    const rowSet = new Set<string>();
    const countMap = new Map<string, number>();
    filteredAuditLogs.forEach(l => {
      const dk = String(l.timestamp || l.created_at || '').slice(0, 10);
      const mod = l.module || 'General';
      if (/^\d{4}-\d{2}-\d{2}$/.test(dk)) {
        dateSet.add(dk);
        rowSet.add(mod);
        const key = `${mod}__${dk}`;
        countMap.set(key, (countMap.get(key) || 0) + 1);
      }
    });
    const cols = Array.from(dateSet).sort().slice(-12);
    const cells: Array<{ row: string; col: string; value: number; display: string }> = [];
    countMap.forEach((val, key) => {
      const [row, col] = key.split('__');
      if (cols.includes(col)) cells.push({ row, col, value: val, display: formatCount(val) });
    });
    return { rows: Array.from(rowSet).sort(), cols, cells };
  }, [filteredAuditLogs]);

  // 2. AUDIT EXCEPTION CATEGORIES & TRANSACTION HISTORY
  const filteredExceptions = useMemo(() => {
    if (sk === 'abnormal_summary') return allExceptions;
    if (
      [
        'rate_mismatch',
        'qty_mismatch',
        'payment_mismatch',
        'settlement_mismatch',
        'duplicate_txn',
        'missing_txn',
        'unlinked_po',
        'unlinked_mr'
      ].includes(sk)
    ) {
      return allExceptions.filter(e => e.category === sk);
    }
    return allExceptions;
  }, [allExceptions, sk]);

  // Register export for active view
  useEffect(() => {
    if (sk === 'system_change_log') {
      onExportReady({
        filenameBase: 'system_change_log',
        reportName: 'System Change Log',
        columns: [
          { key: 'user_name', label: 'Operator', getValue: r => r.user_name || 'System' },
          { key: 'timestamp', label: 'Timestamp', getValue: r => r.timestamp || r.created_at || '' },
          { key: 'module', label: 'Module', getValue: r => r.module || 'General' },
          { key: 'record_id', label: 'Record Ref', getValue: r => r.record_id || '-' },
          { key: 'field_label', label: 'Field', getValue: r => r.field_label || r.field_name || '-' },
          { key: 'old_value', label: 'Previous Value', getValue: r => String(r.old_value ?? '—') },
          { key: 'new_value', label: 'New Value', getValue: r => String(r.new_value ?? '—') }
        ],
        rows: filteredAuditLogs
      });
    } else if (sk === 'txn_history') {
      onExportReady({
        filenameBase: 'transaction_history',
        reportName: 'Transaction History Ledger',
        columns: [
          { key: 'date', label: 'Date', type: 'date', getValue: r => r.date },
          { key: 'poNo', label: 'PO No', getValue: r => r.poNo },
          { key: 'saudaNo', label: 'Sauda No', getValue: r => r.saudaNo },
          { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
          { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
          { key: 'grade', label: 'Grade', getValue: r => r.grade },
          { key: 'quantityMT', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.quantityMT },
          { key: 'arrivedWeightMT', label: 'Arrived MT', type: 'mt', totalMode: 'sum', getValue: r => r.arrivedWeightMT },
          { key: 'grossPurchaseValue', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => r.grossPurchaseValue },
          { key: 'paidAmount', label: 'Paid', type: 'currency', totalMode: 'sum', getValue: r => r.paidAmount }
        ],
        rows: txns
      });
    } else {
      onExportReady({
        filenameBase: sk,
        reportName: report.title,
        columns: [
          { key: 'category', label: 'Category', getValue: r => CATEGORY_LABELS[r.category as AuditExceptionCategory] || r.category },
          { key: 'recordRef', label: 'Record Ref', getValue: r => r.recordRef },
          { key: 'poNo', label: 'PO No', getValue: r => r.poNo },
          { key: 'mrNo', label: 'MR No', getValue: r => r.mrNo },
          { key: 'date', label: 'Date', type: 'date', getValue: r => r.date },
          { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
          { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
          { key: 'amount', label: 'Impact Amount', type: 'currency', totalMode: 'sum', getValue: r => r.amount },
          { key: 'description', label: 'Exception Details', getValue: r => r.description }
        ],
        rows: filteredExceptions
      });
    }
  }, [sk, report.title, filteredAuditLogs, txns, filteredExceptions, onExportReady]);

  if (sk === 'system_change_log') {
    const sections = Array.from(new Set(auditLogs.map(l => l.module || 'General'))).sort();
    const users = Array.from(new Set(auditLogs.map(l => l.user_name || 'System'))).sort();

    const cols: EnterpriseTableColumn<AppAuditLogEntry>[] = [
      { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
      { key: 'user_name', label: 'Operator', getValue: r => r.user_name || 'System' },
      { key: 'timestamp', label: 'Time', getValue: r => (r.timestamp || r.created_at || '').replace('T', ' ').slice(0, 16) },
      { key: 'module', label: 'Section', getValue: r => r.module || 'General' },
      { key: 'record_id', label: 'Record Ref', getValue: r => r.record_id || '-' },
      { key: 'field', label: 'Field Modified', getValue: r => r.field_label || r.field_name || '-' },
      { key: 'old_value', label: 'Previous Value', getValue: r => String(r.old_value ?? '—') },
      { key: 'new_value', label: 'New Value', getValue: r => String(r.new_value ?? '—') }
    ];

    return (
      <div className="space-y-4">
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#D94B5A]" />
            <span className="text-sm font-bold text-[#171717] uppercase">System Edit & Audit Log</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={logModuleFilter}
              onChange={e => setLogModuleFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-[#E5E7EB] rounded-lg bg-[#FFFFFF] text-[#111111]"
            >
              <option value="ALL">All Sections ({sections.length})</option>
              {sections.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select
              value={logUserFilter}
              onChange={e => setLogUserFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-[#E5E7EB] rounded-lg bg-[#FFFFFF] text-[#111111]"
            >
              <option value="ALL">All Operators ({users.length})</option>
              {users.map(u => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setLoadingLogs(true);
                fetchAppAuditLogs({ limit: 1500 }).then(r => setAuditLogs(r || [])).finally(() => setLoadingLogs(false));
              }}
              className="px-3 py-1.5 text-xs font-semibold border border-[#E5E7EB] rounded-lg bg-[#FFFCFB] hover:bg-[#FFF2CC] hover:border-[#F5B942] text-[#262626] inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCcw className={`w-3.5 h-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
              <span>Reload Logs</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5">
            <div className="text-xs text-[#64748B]">Total Logged Updates</div>
            <div className="text-2xl font-bold text-[#171717] tabular-nums mt-1">{formatCount(filteredAuditLogs.length)}</div>
          </div>
          <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5">
            <div className="text-xs text-[#64748B]">Active Operators</div>
            <div className="text-2xl font-bold text-[#D94B5A] tabular-nums mt-1">{formatCount(new Set(filteredAuditLogs.map(l => l.user_name || 'System')).size)}</div>
          </div>
          <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5">
            <div className="text-xs text-[#64748B]">Modules Modified</div>
            <div className="text-2xl font-bold text-[#D69E18] tabular-nums mt-1">{formatCount(new Set(filteredAuditLogs.map(l => l.module || 'General')).size)}</div>
          </div>
          <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5">
            <div className="text-xs text-[#64748B]">Distinct Records Touched</div>
            <div className="text-2xl font-bold text-[#171717] tabular-nums mt-1">{formatCount(new Set(filteredAuditLogs.map(l => l.record_id).filter(Boolean)).size)}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <FullDatasetVerticalColumnChart
            title="Daily Edit Activity Volume"
            data={dailyAuditCols}
            valueFormatter={v => `${formatCount(v)} Edits`}
            primaryColor="#D94B5A"
            enableTreemapToggle={false}
          />
          <div className="space-y-2">
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setBarMode('section')}
                className={`px-2.5 py-1 text-xs font-semibold rounded border cursor-pointer ${barMode === 'section' ? 'bg-[#D94B5A] text-white border-[#D94B5A]' : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#404040] hover:bg-[#FFF2CC]'}`}
              >
                By Section
              </button>
              <button
                type="button"
                onClick={() => setBarMode('user')}
                className={`px-2.5 py-1 text-xs font-semibold rounded border cursor-pointer ${barMode === 'user' ? 'bg-[#D94B5A] text-white border-[#D94B5A]' : 'bg-[#FFFFFF] border-[#E5E7EB] text-[#404040] hover:bg-[#FFF2CC]'}`}
              >
                By Operator
              </button>
            </div>
            <FullDatasetVerticalColumnChart
              title={barMode === 'section' ? 'Changes by Module / Section' : 'Changes by Operator'}
              data={entityAuditCols}
              valueFormatter={v => `${formatCount(v)} Edits`}
              primaryColor="#D69E18"
            />
          </div>
        </div>

        <MatrixHeatmapGrid
          title="Section × Date Edit Activity Matrix"
          rows={auditHeatmap.rows}
          cols={auditHeatmap.cols}
          cells={auditHeatmap.cells}
        />

        <EnterpriseDataTable
          title="Audit Change Log Register"
          columns={cols}
          rows={filteredAuditLogs}
          financialUnit={financialUnit}
          exportFileName="system_change_log"
        />
      </div>
    );
  }

  if (sk === 'txn_history') {
    const columns: EnterpriseTableColumn<typeof txns[number]>[] = [
      { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
      { key: 'date', label: 'PO Date', type: 'date', getValue: r => r.date },
      { key: 'poNo', label: 'PO No', clickable: true, onClick: r => onOpenDrillDown({ type: 'po_detail', title: `PO ${r.poNo} — DETAILS`, poNo: r.poNo }), getValue: r => r.poNo },
      { key: 'saudaNo', label: 'Sauda No', getValue: r => r.saudaNo },
      { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
      { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
      { key: 'area', label: 'Area', getValue: r => r.area },
      { key: 'grade', label: 'Grade', getValue: r => r.grade },
      { key: 'quantityMT', label: 'Contract MT', type: 'mt', totalMode: 'sum', getValue: r => r.quantityMT },
      { key: 'arrivedWeightMT', label: 'Received MT', type: 'mt', totalMode: 'sum', getValue: r => r.arrivedWeightMT },
      { key: 'grossPurchaseValue', label: 'Purchase Value', type: 'currency', totalMode: 'sum', getValue: r => r.grossPurchaseValue },
      { key: 'paidAmount', label: 'Paid Amount', type: 'currency', totalMode: 'sum', getValue: r => r.paidAmount }
    ];
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5">
            <div className="text-xs text-[#64748B]">Total Transactions</div>
            <div className="text-2xl font-bold text-[#171717] tabular-nums mt-1">{formatCount(txns.length)}</div>
          </div>
          <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5">
            <div className="text-xs text-[#64748B]">Contract Quantity MT</div>
            <div className="text-2xl font-bold text-[#D94B5A] tabular-nums mt-1">{formatQuantityMT(txns.reduce((s, t) => s + t.quantityMT, 0))} MT</div>
          </div>
          <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5">
            <div className="text-xs text-[#64748B]">Received Quantity MT</div>
            <div className="text-2xl font-bold text-[#16A34A] tabular-nums mt-1">{formatQuantityMT(txns.reduce((s, t) => s + t.arrivedWeightMT, 0))} MT</div>
          </div>
          <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5">
            <div className="text-xs text-[#64748B]">Purchase Value</div>
            <div className="text-2xl font-bold text-[#171717] tabular-nums mt-1">{formatCurrencyINR(txns.reduce((s, t) => s + t.grossPurchaseValue, 0), financialUnit)}</div>
          </div>
        </div>
        <EnterpriseDataTable
          title="Complete Transaction History"
          columns={columns}
          rows={txns}
          financialUnit={financialUnit}
          exportFileName="transaction_history"
          onRowClick={r => onOpenDrillDown({ type: 'po_detail', title: `PO ${r.poNo} — TRACEABILITY`, poNo: r.poNo, reportingPeriod: reportingPeriodLabel })}
        />
      </div>
    );
  }

  // AUDIT EXCEPTION WORKSPACE
  const categoryBreakdown = useMemo(() => {
    const map = new Map<AuditExceptionCategory, { cat: AuditExceptionCategory; count: number; amount: number; list: typeof allExceptions }>();
    allExceptions.forEach(e => {
      if (!map.has(e.category)) map.set(e.category, { cat: e.category, count: 0, amount: 0, list: [] });
      const b = map.get(e.category)!;
      b.count += 1;
      b.amount += e.amount;
      b.list.push(e);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [allExceptions]);

  const brokerExceptions = useMemo(() => {
    const map = new Map<string, { name: string; count: number; list: typeof filteredExceptions }>();
    filteredExceptions.forEach(e => {
      const k = e.broker || 'Direct';
      if (!map.has(k)) map.set(k, { name: k, count: 0, list: [] });
      const b = map.get(k)!;
      b.count += 1;
      b.list.push(e);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [filteredExceptions]);

  const columns: EnterpriseTableColumn<typeof filteredExceptions[number]>[] = [
    { key: 'sl', label: '#', align: 'center', getValue: (_, i) => i + 1 },
    { key: 'category', label: 'Exception Type', getValue: r => CATEGORY_LABELS[r.category] || r.category },
    { key: 'recordRef', label: 'Record Ref', getValue: r => r.recordRef },
    {
      key: 'poNo',
      label: 'PO No',
      clickable: true,
      onClick: r => r.poNo !== '-' && onOpenDrillDown({ type: 'po_detail', title: `PO ${r.poNo} — DETAILS`, poNo: r.poNo }),
      getValue: r => r.poNo
    },
    {
      key: 'mrNo',
      label: 'MR No',
      clickable: true,
      onClick: r => r.mrNo !== '-' && onOpenDrillDown({ type: 'mr_lifecycle', title: `MR ${r.mrNo} — DETAILS`, mrNo: r.mrNo, poNo: r.poNo }),
      getValue: r => r.mrNo
    },
    { key: 'date', label: 'Date', type: 'date', getValue: r => r.date },
    { key: 'broker', label: 'Master Broker', getValue: r => r.broker },
    { key: 'supplier', label: 'Supplier', getValue: r => r.supplier },
    { key: 'amount', label: 'Financial Impact', type: 'currency', totalMode: 'sum', getValue: r => r.amount },
    { key: 'description', label: 'Details', getValue: r => r.description }
  ];

  const COLORS = ['#D94B5A', '#D69E18', '#16A34A', '#F06D6C', '#F5B942', '#334155', '#DC2626', '#92400E'];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onOpenDrillDown({ type: 'audit_exceptions', title: report.title.toUpperCase(), reportingPeriod: reportingPeriodLabel, records: filteredExceptions })}
          className="bg-[#FFFFFF] border border-[#E5E7EB] hover:border-[#D94B5A] rounded-xl p-3.5 text-left cursor-pointer transition-colors"
        >
          <div className="text-xs text-[#64748B]">Matching Exceptions</div>
          <div className="text-2xl font-bold text-[#DC2626] tabular-nums mt-1">{formatCount(filteredExceptions.length)}</div>
        </button>
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5">
          <div className="text-xs text-[#64748B]">Rate & Qty Mismatches</div>
          <div className="text-2xl font-bold text-[#D69E18] tabular-nums mt-1">
            {formatCount(allExceptions.filter(e => e.category === 'rate_mismatch' || e.category === 'qty_mismatch').length)}
          </div>
        </div>
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5">
          <div className="text-xs text-[#64748B]">Unlinked POs & MRs</div>
          <div className="text-2xl font-bold text-[#D94B5A] tabular-nums mt-1">
            {formatCount(allExceptions.filter(e => e.category === 'unlinked_po' || e.category === 'unlinked_mr').length)}
          </div>
        </div>
        <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5">
          <div className="text-xs text-[#64748B]">Exposure / Impact Value</div>
          <div className="text-2xl font-bold text-[#171717] tabular-nums mt-1">
            {formatCurrencyINR(filteredExceptions.reduce((s, e) => s + e.amount, 0), financialUnit)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <FullDatasetVerticalColumnChart
            title="Master Broker Wise Exception Count"
            data={brokerExceptions.map(b => ({ name: b.name, value: b.count, label: formatCount(b.count), payload: b.list }))}
            valueFormatter={v => `${formatCount(v)} Exceptions`}
            primaryColor="#D94B5A"
            onBarClick={item =>
              onOpenDrillDown({
                type: 'audit_exceptions',
                title: `${item.name} — AUDIT EXCEPTIONS`,
                reportingPeriod: reportingPeriodLabel,
                records: item.payload || []
              })
            }
          />
        </div>
        <ModernDoughnutChart
          title="Exception Category Mix"
          slices={categoryBreakdown.map((c, idx) => ({
            name: CATEGORY_LABELS[c.cat] || c.cat,
            value: c.count,
            color: COLORS[idx % COLORS.length],
            payload: c.list
          }))}
          centerValue={formatCount(allExceptions.length)}
          centerLabel="Exceptions"
          valueFormatter={v => `${formatCount(v)} Issues`}
          onSliceClick={sl =>
            onOpenDrillDown({
              type: 'audit_exceptions',
              title: `${sl.name.toUpperCase()} DETAILS`,
              reportingPeriod: reportingPeriodLabel,
              records: sl.payload || []
            })
          }
        />
      </div>

      <EnterpriseDataTable
        title={`${report.title} (${formatCount(filteredExceptions.length)})`}
        columns={columns}
        rows={filteredExceptions}
        financialUnit={financialUnit}
        exportFileName={sk}
        exportMeta={{ reportName: report.title, reportingPeriod: reportingPeriodLabel }}
      />
    </div>
  );
};
