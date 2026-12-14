import React, { useState } from 'react';
import { RotateCcw, ChevronDown, ChevronUp, Layers, Search, X } from 'lucide-react';
import {
  QuickDatePreset,
  ReportFilterCriteria,
  ReportGroupDimension,
  SystemReportDataset,
  resolveQuickDateRange
} from '../../services/systemReportEngine';
import { FilterFieldKey, GROUP_DIMENSION_LABELS } from './reportCatalog';

interface ReportGlobalFilterBarProps {
  filters: ReportFilterCriteria;
  masterLists: SystemReportDataset['masterLists'];
  allowedFilterKeys: FilterFieldKey[];
  allowedGroupBy: ReportGroupDimension[];
  activeGroupBy: ReportGroupDimension;
  onFilterChange: (next: ReportFilterCriteria) => void;
  onGroupByChange: (dim: ReportGroupDimension) => void;
  onReset: () => void;
}

const QUICK_PRESETS: Array<{ id: QuickDatePreset; label: string }> = [
  { id: 'ALL', label: 'All Dates' },
  { id: 'TODAY', label: 'Today' },
  { id: 'YESTERDAY', label: 'Yesterday' },
  { id: 'THIS_WEEK', label: 'This Week' },
  { id: 'PREV_WEEK', label: 'Prev Week' },
  { id: 'THIS_MONTH', label: 'This Month' },
  { id: 'PREV_MONTH', label: 'Prev Month' },
  { id: 'THIS_QUARTER', label: 'This Quarter' },
  { id: 'THIS_FY', label: 'This FY' },
  { id: 'PREV_FY', label: 'Prev FY' },
  { id: 'CUSTOM', label: 'Custom' }
];

export const ReportGlobalFilterBar: React.FC<ReportGlobalFilterBarProps> = ({
  filters,
  masterLists,
  allowedFilterKeys,
  allowedGroupBy,
  activeGroupBy,
  onFilterChange,
  onGroupByChange,
  onReset
}) => {
  const [showAdvanced, setShowAdvanced] = useState(false);

  const hasKey = (k: FilterFieldKey) => allowedFilterKeys.includes(k);

  const applyPreset = (preset: QuickDatePreset) => {
    if (preset === 'ALL') {
      onFilterChange({
        ...filters,
        quickDatePreset: 'ALL',
        dateFrom: undefined,
        dateTo: undefined,
        month: undefined,
        financialYear: undefined
      });
      return;
    }
    if (preset === 'CUSTOM') {
      onFilterChange({ ...filters, quickDatePreset: 'CUSTOM' });
      return;
    }
    const resolved = resolveQuickDateRange(preset);
    onFilterChange({
      ...filters,
      quickDatePreset: preset,
      dateFrom: resolved.dateFrom,
      dateTo: resolved.dateTo,
      month: undefined,
      financialYear: resolved.financialYear
    });
  };

  const activePreset = filters.quickDatePreset || (filters.dateFrom || filters.dateTo ? 'CUSTOM' : 'ALL');

  const advancedKeysPresent = [
    'individualBroker',
    'area',
    'agency',
    'grade',
    'sauda',
    'po',
    'mrNo',
    'voucherNo',
    'arrivalStatus',
    'inspectionStatus',
    'paymentStatus',
    'settlementStatus',
    'deductionType',
    'rating'
  ].some(k => hasKey(k as FilterFieldKey));

  const activeFilterCount = Object.entries(filters).filter(
    ([k, v]) => k !== 'quickDatePreset' && v !== undefined && v !== '' && (!Array.isArray(v) || v.length > 0)
  ).length;

  return (
    <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-3.5 space-y-3 shadow-xs">
      {/* Row 1: Quick Date Presets + Group By */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
        {hasKey('dateRange') || hasKey('financialYear') ? (
          <div className="flex flex-wrap items-center gap-1">
            {QUICK_PRESETS.map(p => {
              const active = activePreset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                    active
                      ? 'bg-[#D94B5A] text-white border-[#D94B5A]'
                      : 'bg-[#FFFCFB] text-[#404040] border-[#E5E7EB] hover:bg-[#FDE7E6] hover:border-[#FBCFCB] hover:text-[#D94B5A]'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        ) : (
          <div />
        )}

        {allowedGroupBy.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#404040]">
              <Layers className="w-3.5 h-3.5 text-[#D94B5A]" />
              <span>Group By:</span>
            </span>
            <select
              value={activeGroupBy}
              onChange={e => onGroupByChange(e.target.value as ReportGroupDimension)}
              className="px-2.5 py-1.5 text-xs font-semibold border border-[#FBCFCB] rounded-lg bg-[#FDE7E6] text-[#D94B5A] cursor-pointer"
            >
              {allowedGroupBy.map(dim => (
                <option key={dim} value={dim}>
                  {GROUP_DIMENSION_LABELS[dim]}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Row 2: Primary Contextual Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
        <div>
          <label className="block text-[11px] font-semibold text-[#404040] mb-1">Search</label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filters.searchQuery || ''}
              onChange={e => onFilterChange({ ...filters, searchQuery: e.target.value || undefined })}
              placeholder="Broker, Supplier, PO, MR..."
              className="w-full pl-8 pr-7 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
            />
            {filters.searchQuery && (
              <button
                type="button"
                onClick={() => onFilterChange({ ...filters, searchQuery: undefined })}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#D94B5A] cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {hasKey('financialYear') && (
          <div>
            <label className="block text-[11px] font-semibold text-[#404040] mb-1">Financial Year</label>
            <select
              value={filters.financialYear || ''}
              onChange={e =>
                onFilterChange({
                  ...filters,
                  quickDatePreset: 'CUSTOM',
                  financialYear: e.target.value || undefined
                })
              }
              className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
            >
              <option value="">All Financial Years</option>
              {masterLists.financialYears.map(fy => (
                <option key={fy} value={fy}>
                  FY {fy}
                </option>
              ))}
            </select>
          </div>
        )}

        {hasKey('dateRange') && (
          <>
            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">From Date</label>
              <input
                type="date"
                value={filters.dateFrom || ''}
                onChange={e =>
                  onFilterChange({
                    ...filters,
                    quickDatePreset: 'CUSTOM',
                    dateFrom: e.target.value || undefined
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">To Date</label>
              <input
                type="date"
                value={filters.dateTo || ''}
                onChange={e =>
                  onFilterChange({
                    ...filters,
                    quickDatePreset: 'CUSTOM',
                    dateTo: e.target.value || undefined
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
              />
            </div>
          </>
        )}

        {hasKey('broker') && (
          <div>
            <label className="block text-[11px] font-semibold text-[#404040] mb-1">Master Broker</label>
            <select
              value={filters.broker || ''}
              onChange={e => onFilterChange({ ...filters, broker: e.target.value || undefined })}
              className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
            >
              <option value="">All Master Brokers ({masterLists.brokers.length})</option>
              {masterLists.brokers.map(b => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </div>
        )}

        {hasKey('supplier') && (
          <div>
            <label className="block text-[11px] font-semibold text-[#404040] mb-1">Supplier</label>
            <select
              value={filters.supplier || ''}
              onChange={e => onFilterChange({ ...filters, supplier: e.target.value || undefined })}
              className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
            >
              <option value="">All Suppliers ({masterLists.suppliers.length})</option>
              {masterLists.suppliers.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Row 3: Advanced Toggle & Reset */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#E5E7EB]">
        <div className="flex flex-wrap items-center gap-2">
          {advancedKeysPresent && (
            <button
              type="button"
              onClick={() => setShowAdvanced(s => !s)}
              className="px-2.5 py-1 text-xs font-semibold text-[#D94B5A] bg-[#FDE7E6] border border-[#FBCFCB] hover:bg-[#FBCFCB] rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <span>More Business Filters</span>
              {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={onReset}
              className="px-2.5 py-1 text-xs font-semibold text-[#991B1B] bg-[#FEE2E2] hover:bg-[#FECACA] rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Filters ({activeFilterCount})</span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Advanced Filters */}
      {showAdvanced && advancedKeysPresent && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-[#E5E7EB]">
          {hasKey('individualBroker') && (
            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">Associated Broker</label>
              <select
                value={filters.individualBroker || ''}
                onChange={e => onFilterChange({ ...filters, individualBroker: e.target.value || undefined })}
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
              >
                <option value="">All Associated Brokers</option>
                {(masterLists.individualBrokers || []).map(ib => (
                  <option key={ib} value={ib}>{ib}</option>
                ))}
              </select>
            </div>
          )}

          {hasKey('area') && (
            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">Area</label>
              <select
                value={filters.area || ''}
                onChange={e => onFilterChange({ ...filters, area: e.target.value || undefined })}
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
              >
                <option value="">All Areas ({masterLists.areas.length})</option>
                {masterLists.areas.map(a => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
            </div>
          )}

          {hasKey('agency') && (
            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">Agency</label>
              <select
                value={filters.agency || ''}
                onChange={e => onFilterChange({ ...filters, agency: e.target.value || undefined })}
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
              >
                <option value="">All Agencies ({masterLists.agencies.length})</option>
                {masterLists.agencies.map(a => (
                  <option key={a} value={a}>{a}</option>
                ))}
              </select>
            </div>
          )}

          {hasKey('grade') && (
            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">Grade</label>
              <select
                value={filters.grade || ''}
                onChange={e => onFilterChange({ ...filters, grade: e.target.value || undefined })}
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
              >
                <option value="">All Grades ({masterLists.grades.length})</option>
                {masterLists.grades.map(g => (
                  <option key={g} value={g}>{g}</option>
                ))}
              </select>
            </div>
          )}

          {hasKey('sauda') && (
            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">Sauda No</label>
              <input
                type="text"
                value={filters.sauda || ''}
                onChange={e => onFilterChange({ ...filters, sauda: e.target.value || undefined })}
                placeholder="Filter Sauda No..."
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
              />
            </div>
          )}

          {hasKey('po') && (
            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">PO Number</label>
              <input
                type="text"
                value={filters.po || ''}
                onChange={e => onFilterChange({ ...filters, po: e.target.value || undefined })}
                placeholder="Filter PO No..."
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
              />
            </div>
          )}

          {hasKey('mrNo') && (
            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">MR Number</label>
              <input
                type="text"
                value={filters.mrNo || ''}
                onChange={e => onFilterChange({ ...filters, mrNo: e.target.value || undefined })}
                placeholder="Filter MR No..."
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
              />
            </div>
          )}

          {hasKey('voucherNo') && (
            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">Voucher No</label>
              <input
                type="text"
                value={filters.voucherNo || ''}
                onChange={e => onFilterChange({ ...filters, voucherNo: e.target.value || undefined })}
                placeholder="Filter Voucher..."
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
              />
            </div>
          )}

          {hasKey('paymentStatus') && (
            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">Payment Status</label>
              <select
                value={filters.paymentStatus || ''}
                onChange={e => onFilterChange({ ...filters, paymentStatus: e.target.value || undefined })}
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
              >
                <option value="">All Payment Statuses</option>
                <option value="PAID">Paid</option>
                <option value="PARTIAL">Partial</option>
                <option value="PENDING">Pending</option>
              </select>
            </div>
          )}

          {hasKey('settlementStatus') && (
            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">Settlement Status</label>
              <select
                value={filters.settlementStatus || ''}
                onChange={e => onFilterChange({ ...filters, settlementStatus: e.target.value || undefined })}
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
              >
                <option value="">All Settlement Statuses</option>
                <option value="SETTLED">Settled</option>
                <option value="PENDING">Pending</option>
              </select>
            </div>
          )}

          {hasKey('deductionType') && (
            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">Deduction Type</label>
              <select
                value={filters.deductionType || ''}
                onChange={e => onFilterChange({ ...filters, deductionType: e.target.value || undefined })}
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
              >
                <option value="">All Deduction Types</option>
                <option value="Moisture">Moisture</option>
                <option value="Grade Down">Grade Down</option>
                <option value="Dust">Dust</option>
                <option value="NCV">NCV</option>
                <option value="Habijabi">Habijabi / Chatta / Rope</option>
                <option value="CT">CT</option>
              </select>
            </div>
          )}

          {hasKey('rating') && (
            <div>
              <label className="block text-[11px] font-semibold text-[#404040] mb-1">Rating Tier</label>
              <select
                value={filters.rating || ''}
                onChange={e => onFilterChange({ ...filters, rating: e.target.value || undefined })}
                className="w-full px-2.5 py-1.5 text-xs border border-[#CBD5E1] rounded-lg bg-[#FFFFFF] text-[#111111]"
              >
                <option value="">All Ratings</option>
                <option value="Excellent">Excellent (85+)</option>
                <option value="Good">Good (70–84.99)</option>
                <option value="Watch">Watch (50–69.99)</option>
                <option value="Poor">Poor (&lt;50)</option>
              </select>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
