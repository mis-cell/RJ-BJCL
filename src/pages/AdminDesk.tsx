import React, { useEffect, useMemo, useState } from 'react';
import { LogEntry } from '../components/admin-desk/adminDeskTypes';
import { useAdminDeskData } from '../components/admin-desk/useAdminDeskData';
import { AdminDeskLoginModal } from '../components/admin-desk/AdminDeskLoginModal';
import { AdminDeskRowEditorModal } from '../components/admin-desk/AdminDeskRowEditorModal';
import { AdminDeskClassicLayout } from '../components/admin-desk/AdminDeskClassicLayout';
import {
  hasTableAccess,
  hasAnyExplicitTablePermission,
  getCurrentUserContext,
  normalizeAllowedModules
} from '../lib/permissions';

interface AdminDeskProps {
  isAdmin?: boolean;
  systemLogs?: LogEntry[];
  onClearLogs?: () => void;
  onClose?: () => void;
  onLogin?: () => void;
  onNavigate?: (page: any) => Promise<any> | void;
}

export default function AdminDesk({
  isAdmin = false,
  onClose
}: AdminDeskProps) {
  const [permTick, setPermTick] = useState(0);
  const [adminOverride, setAdminOverride] = useState(false);
  const [overrideAllowedModules, setOverrideAllowedModules] = useState<string[] | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState(
    () => isAdmin || hasAnyExplicitTablePermission()
  );

  useEffect(() => {
    const onPermUpdated = () => setPermTick((t) => t + 1);
    window.addEventListener('bally-permissions-updated', onPermUpdated);
    return () => window.removeEventListener('bally-permissions-updated', onPermUpdated);
  }, []);

  const isFullAdmin = useMemo(() => {
    if (adminOverride) return true;
    const ctx = getCurrentUserContext();
    const role = String(ctx?.userRole || (ctx as any)?.role || '').trim().toUpperCase();
    const level = String(ctx?.userLevel || (ctx as any)?.level || '').trim().toUpperCase();
    const username = String(ctx?.username || ctx?.userName || (ctx as any)?.userId || '').trim().toUpperCase();
    const activeMods = overrideAllowedModules ?? normalizeAllowedModules(ctx?.allowedModules || []);
    return (
      activeMods.includes('*') ||
      role === 'ADMIN' ||
      role === 'ADMINISTRATOR' ||
      role === 'SUPER_ADMIN' ||
      level === 'ADMIN' ||
      level === 'MAX' ||
      username === 'ADMIN' ||
      isAdmin
    );
  }, [adminOverride, isAdmin, overrideAllowedModules, permTick]);

  const canAccessTable = React.useCallback(
    (tableName: string) => {
      if (isFullAdmin) return true;
      const ctx = getCurrentUserContext();
      const activeMods = overrideAllowedModules ?? ctx.allowedModules;
      return hasTableAccess(tableName, activeMods, false);
    },
    [isFullAdmin, overrideAllowedModules, permTick]
  );

  // Data & Master Hook
  const {
    tables,
    selectedTable,
    setSelectedTable,
    data,
    loading,
    searchTerm,
    setSearchTerm,
    editingRow,
    setEditingRow,
    isNewRow,
    setIsNewRow,
    currentColumns,
    editorColumns,
    fetchData,
    handleSave,
    handleDelete,
    handleCsvImport,
    handleDatabaseExport,
    isExporting
  } = useAdminDeskData({ isAuthenticated, canAccessTable });

  const visibleTables = useMemo(() => {
    if (isFullAdmin) return tables;
    const ctx = getCurrentUserContext();
    const activeMods = overrideAllowedModules ?? ctx.allowedModules;
    return tables.filter((t) =>
      hasTableAccess(t.name, activeMods, false)
    );
  }, [tables, isFullAdmin, overrideAllowedModules, permTick]);

  // Keep selectedTable strictly inside the user's allowed tables
  useEffect(() => {
    if (!isAuthenticated) return;
    if (visibleTables.length === 0) {
      if (selectedTable !== null) setSelectedTable(null);
      return;
    }
    if (!selectedTable || !visibleTables.some((t) => t.name === selectedTable.name)) {
      setSelectedTable(visibleTables[0]);
    }
  }, [isAuthenticated, visibleTables, selectedTable, setSelectedTable]);

  // Authentication Guard
  if (!isAuthenticated) {
    return (
      <AdminDeskLoginModal
        onSuccess={(fullAdminFlag, matchedAllowedMods) => {
          if (fullAdminFlag) {
            setAdminOverride(true);
            setOverrideAllowedModules(['*']);
          } else if (matchedAllowedMods !== undefined) {
            setOverrideAllowedModules(normalizeAllowedModules(matchedAllowedMods));
          }
          setIsAuthenticated(true);
        }}
      />
    );
  }

  return (
    <div className="w-full h-full font-sans text-slate-800 flex flex-col overflow-hidden">
      {/* 1. Row Editor Modal Overlay */}
      {editingRow && (
        <AdminDeskRowEditorModal
          editingRow={editingRow}
          setEditingRow={setEditingRow}
          isNewRow={isNewRow}
          selectedTable={selectedTable}
          editorColumns={editorColumns}
          currentColumns={currentColumns}
          data={data}
          loading={loading}
          onSave={handleSave}
          onClose={() => setEditingRow(null)}
          allTables={tables}
        />
      )}

      {/* 2. Main Row Data Browser Console */}
      <AdminDeskClassicLayout
        tables={visibleTables}
        selectedTable={selectedTable}
        setSelectedTable={setSelectedTable}
        data={selectedTable && visibleTables.some((t) => t.name === selectedTable.name) ? data : []}
        loading={loading}
        searchTerm={searchTerm}
        setSearchTerm={setSearchTerm}
        currentColumns={currentColumns}
        editorColumns={editorColumns}
        setEditingRow={setEditingRow}
        setIsNewRow={setIsNewRow}
        handleDelete={handleDelete}
        handleCsvImport={handleCsvImport}
        handleDatabaseExport={handleDatabaseExport}
        isExporting={isExporting}
        fetchData={fetchData}
        onClose={onClose}
        isFullAdmin={isFullAdmin}
      />
    </div>
  );
}
