import React, { useEffect, useMemo, useState } from 'react';
import { LogEntry } from '../components/admin-desk/adminDeskTypes';
import { useAdminDeskData } from '../components/admin-desk/useAdminDeskData';
import { AdminDeskLoginModal } from '../components/admin-desk/AdminDeskLoginModal';
import { AdminDeskRowEditorModal } from '../components/admin-desk/AdminDeskRowEditorModal';
import { AdminDeskClassicLayout } from '../components/admin-desk/AdminDeskClassicLayout';
import {
  hasTableAccess,
  hasAnyExplicitTablePermission,
  getCurrentUserContext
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
  const [isAuthenticated, setIsAuthenticated] = useState(
    () => isAdmin || hasAnyExplicitTablePermission()
  );

  useEffect(() => {
    const onPermUpdated = () => setPermTick((t) => t + 1);
    window.addEventListener('bally-permissions-updated', onPermUpdated);
    return () => window.removeEventListener('bally-permissions-updated', onPermUpdated);
  }, []);

  const canAccessTable = React.useCallback(
    (tableName: string) => {
      if (adminOverride) return true;
      const ctx = getCurrentUserContext();
      return hasTableAccess(tableName, ctx.allowedModules, isAdmin);
    },
    [adminOverride, isAdmin, permTick]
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
    if (adminOverride) return tables;
    const ctx = getCurrentUserContext();
    return tables.filter((t) =>
      hasTableAccess(t.name, ctx.allowedModules, isAdmin)
    );
  }, [tables, isAdmin, adminOverride, permTick]);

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
        onSuccess={(isFullAdmin) => {
          if (isFullAdmin) setAdminOverride(true);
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
        data={selectedTable ? data : []}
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
      />
    </div>
  );
}
