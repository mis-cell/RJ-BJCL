import React, { useEffect } from 'react';
import { Droplets } from 'lucide-react';
import { CustomExportHandlers } from './ArrivalReportView';

interface MoistureReportViewProps {
  onRegisterCustomExport: (handlers: CustomExportHandlers | null) => void;
}

/**
 * Operations Row Moisture Report Tab Skeleton (§23).
 * Intentionally keeps only the clean layout container matching the Report Dashboard theme,
 * with zero assumed formulas, moisture calculations, deductions, premiums, or DB mappings.
 */
export const MoistureReportView: React.FC<MoistureReportViewProps> = ({
  onRegisterCustomExport
}) => {
  useEffect(() => {
    onRegisterCustomExport({
      onExcel: () => {},
      onPDF: () => {},
      onPrint: () => {}
    });
    return () => onRegisterCustomExport(null);
  }, [onRegisterCustomExport]);

  return (
    <div className="bg-[#FFFFFF] border border-[#E5E7EB] rounded-xl p-10 text-center shadow-xs">
      <div className="w-12 h-12 rounded-xl bg-[#FDE7E6] border border-[#FBCFCB] text-[#D94B5A] flex items-center justify-center mx-auto mb-3">
        <Droplets className="w-6 h-6" />
      </div>
      <h2 className="text-base font-bold text-[#102A43]">Moisture Report</h2>
      <p className="text-xs text-[#64748B] max-w-md mx-auto mt-1.5 leading-relaxed">
        Moisture Report container is ready. Report columns, calculations, and database mappings will
        be configured once moisture reporting specifications are finalized.
      </p>
    </div>
  );
};
