import { supabase } from './supabase';
import { canEditSettledMr } from './permissions';

export interface SettledMrIdentifiers {
  mrNo?: string | null;
  finalArrivalNo?: string | null;
  arrivalNo?: string | null;
  temporaryArrivalNo?: string | null;
  amadNo?: string | null;
}

export interface SettledMrRegistry {
  /** Normalized canonical MR numbers settled in mr_settlement_master / m_r_settlement */
  settledMrSet: Set<string>;
  /** Maps normalized temporary arrival / amad / arrival nos to their settled MR No */
  settledTempToMrMap: Map<string, string>;
  /** Checks whether a record or identifier bundle belongs to a settled MR */
  isSettled: (identifiers: SettledMrIdentifiers) => { isSettled: boolean; settledMrNo: string };
}

export interface SettledMrAccessCheckResult {
  isSettled: boolean;
  settledMrNo: string;
  canEdit: boolean;
  message: string;
}

/**
 * Normalizes MR/Arrival numbers consistently (e.g. "MR/26-27/01370", "#MR01370", "AR01371")
 * while keeping canonical alphanumeric forms for exact matching.
 */
export function normalizeSettledIdentifier(val: unknown): string {
  return String(val || '')
    .trim()
    .replace(/^#+/, '')
    .toUpperCase()
    .replace(/\s+/g, '');
}

/**
 * Extracts digit-suffix canonical keys too (e.g. "MR/26-27/01370" -> ["MR/26-27/01370", "MR01370", "01370"])
 * Wait: keep MR vs AR prefix distinct so AR01370 does not collide with MR01370!
 */
export function expandMrVariants(val: unknown): string[] {
  const clean = normalizeSettledIdentifier(val);
  if (!clean) return [];
  const variants = new Set<string>([clean]);

  // Collapse slash-formatted MR like MR/2026-27/01370 -> MR01370
  if (clean.includes('/')) {
    const parts = clean.split('/').filter(Boolean);
    const prefix = parts[0] || '';
    const last = parts[parts.length - 1] || '';
    if (prefix && last) {
      variants.add(`${prefix}${last}`);
    }
  }

  return Array.from(variants);
}

const buildEmptyRegistry = (): SettledMrRegistry => ({
  settledMrSet: new Set<string>(),
  settledTempToMrMap: new Map<string, string>(),
  isSettled: () => ({ isSettled: false, settledMrNo: '' }),
});

/**
 * Fetches all settled MR identifiers from `mr_settlement_master` & `m_r_settlement`,
 * plus linkage from `final_arrival`, `mill_inspection_master`, and `material_inspection`
 * so Temporary Arrival (`AR...` / `amad_no`) can also resolve cleanly to its settled MR.
 */
export async function fetchSettledMrRegistry(): Promise<SettledMrRegistry> {
  if (!supabase) return buildEmptyRegistry();

  try {
    const [
      settlementMasterRes,
      legacySettlementRes,
      finalArrivalRes,
      millInspRes,
      matInspRes,
    ] = await Promise.all([
      supabase.from('mr_settlement_master').select('mr_no, arrival_no, po_no'),
      supabase.from('m_r_settlement').select('mr_no, po_no'),
      supabase.from('final_arrival').select('final_arrival_no, mr_no, temporary_arrival_no, arrival_no, amad_no, status'),
      supabase.from('mill_inspection_master').select('mr_no, arrival_no, temporary_arrival_no, status'),
      supabase.from('material_inspection').select('mr_no, arrival_no, status'),
    ]);

    const settledMrSet = new Set<string>();
    const settledDisplayMap = new Map<string, string>();
    const settledTempToMrMap = new Map<string, string>();

    const registerSettledMr = (rawMr: unknown) => {
      const display = String(rawMr || '').trim().replace(/^#+/, '');
      if (!display) return;
      for (const variant of expandMrVariants(display)) {
        settledMrSet.add(variant);
        if (!settledDisplayMap.has(variant)) {
          settledDisplayMap.set(variant, display);
        }
      }
    };

    const linkTempToSettledMr = (rawTemp: unknown, settledMrDisplay: string) => {
      for (const variant of expandMrVariants(rawTemp)) {
        if (!settledTempToMrMap.has(variant)) {
          settledTempToMrMap.set(variant, settledMrDisplay);
        }
      }
    };

    (settlementMasterRes.data || []).forEach((row: any) => {
      if (row?.mr_no) {
        registerSettledMr(row.mr_no);
        const mrDisplay = String(row.mr_no).trim().replace(/^#+/, '');
        if (row?.arrival_no) {
          linkTempToSettledMr(row.arrival_no, mrDisplay);
        }
      }
    });

    (legacySettlementRes.data || []).forEach((row: any) => {
      if (row?.mr_no) {
        registerSettledMr(row.mr_no);
      }
    });

    const checkAnySettledVariant = (raw: unknown): string => {
      for (const variant of expandMrVariants(raw)) {
        if (settledMrSet.has(variant)) {
          return settledDisplayMap.get(variant) || String(raw || '').trim();
        }
      }
      return '';
    };

    (finalArrivalRes.data || []).forEach((fa: any) => {
      const matchedMr =
        checkAnySettledVariant(fa?.final_arrival_no) ||
        checkAnySettledVariant(fa?.mr_no) ||
        checkAnySettledVariant(fa?.arrival_no);
      if (matchedMr) {
        [fa?.temporary_arrival_no, fa?.amad_no, fa?.arrival_no, fa?.final_arrival_no, fa?.mr_no].forEach((k) => {
          if (k) linkTempToSettledMr(k, matchedMr);
        });
      }
    });

    (millInspRes.data || []).forEach((insp: any) => {
      const matchedMr = checkAnySettledVariant(insp?.mr_no) || checkAnySettledVariant(insp?.arrival_no);
      if (matchedMr) {
        [insp?.arrival_no, insp?.temporary_arrival_no, insp?.mr_no].forEach((k) => {
          if (k) linkTempToSettledMr(k, matchedMr);
        });
      }
    });

    (matInspRes.data || []).forEach((insp: any) => {
      const matchedMr = checkAnySettledVariant(insp?.mr_no) || checkAnySettledVariant(insp?.arrival_no);
      if (matchedMr) {
        [insp?.arrival_no, insp?.mr_no].forEach((k) => {
          if (k) linkTempToSettledMr(k, matchedMr);
        });
      }
    });

    const isSettled = (identifiers: SettledMrIdentifiers) => {
      const candidates = [
        identifiers.mrNo,
        identifiers.finalArrivalNo,
        identifiers.arrivalNo,
        identifiers.temporaryArrivalNo,
        identifiers.amadNo,
      ];

      for (const raw of candidates) {
        if (!raw) continue;
        for (const variant of expandMrVariants(raw)) {
          if (settledMrSet.has(variant)) {
            return {
              isSettled: true,
              settledMrNo: settledDisplayMap.get(variant) || String(raw).trim(),
            };
          }
          if (settledTempToMrMap.has(variant)) {
            return {
              isSettled: true,
              settledMrNo: settledTempToMrMap.get(variant) || String(raw).trim(),
            };
          }
        }
      }
      return { isSettled: false, settledMrNo: '' };
    };

    return {
      settledMrSet,
      settledTempToMrMap,
      isSettled,
    };
  } catch (err) {
    console.warn('Error building settled MR registry:', err);
    return buildEmptyRegistry();
  }
}

/**
 * Live database check verifying whether any of the provided MR / Arrival identifiers
 * belong to a completed Settlement, and whether the current user is allowed to edit it.
 */
export async function checkSettledMrEditAccess(
  identifiers: SettledMrIdentifiers,
  actionName: string = 'edit'
): Promise<SettledMrAccessCheckResult> {
  const canOverride = canEditSettledMr();
  const hasAnyId = Boolean(
    identifiers.mrNo ||
    identifiers.finalArrivalNo ||
    identifiers.arrivalNo ||
    identifiers.temporaryArrivalNo ||
    identifiers.amadNo
  );

  if (!hasAnyId) {
    return { isSettled: false, settledMrNo: '', canEdit: true, message: '' };
  }

  const registry = await fetchSettledMrRegistry();
  const match = registry.isSettled(identifiers);

  if (!match.isSettled) {
    return { isSettled: false, settledMrNo: '', canEdit: true, message: '' };
  }

  if (canOverride) {
    return { isSettled: true, settledMrNo: match.settledMrNo, canEdit: true, message: '' };
  }

  const verb = actionName.toLowerCase();
  return {
    isSettled: true,
    settledMrNo: match.settledMrNo,
    canEdit: false,
    message: `Locked: M.R. ${match.settledMrNo} has already been completed in Settlement.\n\nOnly an Administrator or a user explicitly granted "Edit Settled MR" rights by Admin can ${verb} this record.`,
  };
}

/**
 * Async enforcement helper for Edit / Delete / Save actions across Payment, Mill Inspection,
 * Final MR, and Temporary Arrival. Shows an alert and returns false if locked & unauthorized.
 */
export async function enforceSettledMrEditPermission(
  identifiers: SettledMrIdentifiers,
  actionName: string = 'edit'
): Promise<boolean> {
  const result = await checkSettledMrEditAccess(identifiers, actionName);
  if (result.isSettled && !result.canEdit) {
    if (typeof window !== 'undefined' && window.alert) {
      alert(result.message);
    }
    return false;
  }
  return true;
}
