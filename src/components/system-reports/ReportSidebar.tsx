import React, { useMemo, useState } from 'react';
import {
  Search,
  ChevronDown,
  ChevronRight,
  Star,
  Clock,
  PanelLeftClose,
  PanelLeftOpen,
  X
} from 'lucide-react';
import {
  ALL_REPORTS_FLAT,
  REPORT_CATEGORIES,
  ReportDefinition
} from './reportCatalog';

interface ReportSidebarProps {
  activeReportId: string;
  favourites: string[];
  recentlyViewed: string[];
  collapsed: boolean;
  mobileOpen: boolean;
  onSelectReport: (reportId: string) => void;
  onToggleFavourite: (reportId: string) => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
}

export const ReportSidebar: React.FC<ReportSidebarProps> = ({
  activeReportId,
  favourites,
  recentlyViewed,
  collapsed,
  mobileOpen,
  onSelectReport,
  onToggleFavourite,
  onToggleCollapse,
  onCloseMobile
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedCats, setExpandedCats] = useState<Set<string>>(() => {
    const active = ALL_REPORTS_FLAT.find(r => r.id === activeReportId);
    return new Set(['management', 'broker', active?.categoryId || 'management']);
  });

  const toggleCategory = (catId: string) => {
    setExpandedCats(prev => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId);
      else next.add(catId);
      return next;
    });
  };

  const favouriteReports = useMemo(
    () => favourites.map(id => ALL_REPORTS_FLAT.find(r => r.id === id)).filter(Boolean) as ReportDefinition[],
    [favourites]
  );

  const recentReports = useMemo(
    () =>
      recentlyViewed
        .map(id => ALL_REPORTS_FLAT.find(r => r.id === id))
        .filter(Boolean)
        .slice(0, 6) as ReportDefinition[],
    [recentlyViewed]
  );

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return REPORT_CATEGORIES;
    return REPORT_CATEGORIES.map(cat => ({
      ...cat,
      reports: cat.reports.filter(
        r => r.title.toLowerCase().includes(q) || cat.label.toLowerCase().includes(q)
      )
    })).filter(cat => cat.reports.length > 0);
  }, [searchQuery]);

  const handlePick = (id: string) => {
    onSelectReport(id);
    const rep = ALL_REPORTS_FLAT.find(r => r.id === id);
    if (rep) {
      setExpandedCats(prev => {
        const next = new Set(prev);
        next.add(rep.categoryId);
        return next;
      });
    }
    onCloseMobile();
  };

  const sidebarBody = (
    <div className="h-full flex flex-col bg-[#FFFFFF] border-r border-[#E2E8F0] select-none">
      {/* Top Bar */}
      <div className="px-3 py-2.5 border-b border-[#E2E8F0] flex items-center justify-between gap-2">
        {!collapsed && (
          <span className="text-xs font-bold uppercase tracking-wider text-[#102A43] truncate">
            Report Directory
          </span>
        )}
        <div className="flex items-center gap-1 ml-auto">
          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden lg:inline-flex p-1.5 rounded-lg text-[#64748B] hover:text-[#102A43] hover:bg-[#F5F7FB] cursor-pointer"
            title={collapsed ? 'Expand menu' : 'Collapse menu'}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-lg text-[#64748B] hover:text-[#102A43] cursor-pointer"
            title="Close menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {collapsed ? (
        <div className="flex-1 overflow-y-auto py-2 px-1.5 space-y-1.5">
          {REPORT_CATEGORIES.map(cat => {
            const hasActive = cat.reports.some(r => r.id === activeReportId);
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  onToggleCollapse();
                  setExpandedCats(prev => new Set(prev).add(cat.id));
                }}
                title={`${cat.code}. ${cat.label}`}
                className={`w-full py-2 rounded-lg text-xs font-bold text-center transition-colors cursor-pointer ${
                  hasActive
                    ? 'bg-[#E8F5F3] text-[#0F766E] border border-[#0F766E]'
                    : 'text-[#64748B] hover:bg-[#F5F7FB] hover:text-[#102A43]'
                }`}
              >
                {cat.code}
              </button>
            );
          })}
        </div>
      ) : (
        <>
          {/* Search Input */}
          <div className="p-2.5 border-b border-[#E2E8F0]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search reports..."
                className="w-full pl-8 pr-7 py-1.5 text-xs border border-[#E2E8F0] rounded-lg bg-[#F5F7FB] text-[#172B4D]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#172B4D] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-3">
            {/* Favourites */}
            {!searchQuery && favouriteReports.length > 0 && (
              <div className="space-y-1">
                <div className="px-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                  <Star className="w-3 h-3 text-[#D97706] fill-[#D97706]" />
                  <span>Favourites</span>
                </div>
                {favouriteReports.map(rep => {
                  const isActive = rep.id === activeReportId;
                  return (
                    <div
                      key={`fav-${rep.id}`}
                      className={`group flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-[#E8F5F3] text-[#0F766E] font-semibold border border-[#0F766E]/30'
                          : 'text-[#172B4D] hover:bg-[#F5F7FB]'
                      }`}
                      onClick={() => handlePick(rep.id)}
                    >
                      <span className="truncate">{rep.title}</span>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onToggleFavourite(rep.id);
                        }}
                        className="text-[#D97706] shrink-0 cursor-pointer"
                        title="Remove from favourites"
                      >
                        <Star className="w-3 h-3 fill-[#D97706]" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Recently Viewed */}
            {!searchQuery && recentReports.length > 0 && (
              <div className="space-y-1">
                <div className="px-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                  <Clock className="w-3 h-3" />
                  <span>Recently Viewed</span>
                </div>
                {recentReports.map(rep => {
                  const isActive = rep.id === activeReportId;
                  return (
                    <button
                      key={`rec-${rep.id}`}
                      type="button"
                      onClick={() => handlePick(rep.id)}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs truncate cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-[#E8F5F3] text-[#0F766E] font-semibold'
                          : 'text-[#64748B] hover:bg-[#F5F7FB] hover:text-[#172B4D]'
                      }`}
                    >
                      {rep.title}
                    </button>
                  );
                })}
              </div>
            )}

            {/* 11 Expandable Categories */}
            <div className="space-y-1">
              {filteredCategories.map(cat => {
                const isOpen = Boolean(searchQuery) || expandedCats.has(cat.id);
                const hasActive = cat.reports.some(r => r.id === activeReportId);
                return (
                  <div key={cat.id} className="border-b border-[#E2E8F0]/60 pb-1 last:border-b-0">
                    <button
                      type="button"
                      onClick={() => toggleCategory(cat.id)}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                        hasActive
                          ? 'text-[#0F766E] bg-[#F5F7FB]'
                          : 'text-[#102A43] hover:bg-[#F5F7FB]'
                      }`}
                    >
                      <span className="truncate text-left">
                        {cat.code}. {cat.label}
                      </span>
                      {isOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[#64748B]" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[#64748B]" />
                      )}
                    </button>

                    {isOpen && (
                      <div className="mt-0.5 pl-2 space-y-0.5">
                        {cat.reports.map(rep => {
                          const isActive = rep.id === activeReportId;
                          const isFav = favourites.includes(rep.id);
                          return (
                            <div
                              key={rep.id}
                              onClick={() => handlePick(rep.id)}
                              className={`group flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
                                isActive
                                  ? 'bg-[#E8F5F3] text-[#0F766E] font-semibold border border-[#0F766E]/30'
                                  : 'text-[#172B4D] hover:bg-[#F5F7FB]'
                              }`}
                            >
                              <span className="truncate">{rep.title}</span>
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation();
                                  onToggleFavourite(rep.id);
                                }}
                                className={`shrink-0 cursor-pointer transition-opacity ${
                                  isFav
                                    ? 'text-[#D97706] opacity-100'
                                    : 'text-[#CBD5E1] opacity-0 group-hover:opacity-100 hover:text-[#D97706]'
                                }`}
                                title={isFav ? 'Remove favourite' : 'Add to favourites'}
                              >
                                <Star className={`w-3 h-3 ${isFav ? 'fill-[#D97706]' : ''}`} />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-200 ${
          collapsed ? 'w-14' : 'w-[268px]'
        }`}
      >
        <div className="sticky top-2 h-[calc(100vh-120px)] rounded-xl overflow-hidden border border-[#E2E8F0]">
          {sidebarBody}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 lg:hidden flex"
          onClick={onCloseMobile}
        >
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] h-full bg-[#FFFFFF]" onClick={e => e.stopPropagation()}>
            {sidebarBody}
          </div>
        </div>
      )}
    </>
  );
};
