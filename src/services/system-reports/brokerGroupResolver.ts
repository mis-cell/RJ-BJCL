export interface BrokerGroupRow {
  id?: number | string;
  main_broker_name?: string;
  sub_broker_name?: string;
  supp_name?: string;
  MAIN_BROKER_NAME?: string;
  SUB_BROKER_NAME?: string;
  SUPP_NAME?: string;
}

export interface BrokerGroupResolver {
  resolveBroker: (rawBroker?: string | null, rawSupplier?: string | null, defaultValue?: string) => string;
  hasGroups: boolean;
  mainBrokers: string[];
}

const DIRECT_BROKER_VALUES = new Set([
  '',
  '-',
  '--',
  'N/A',
  'NA',
  'NONE',
  'NIL',
  'DIRECT',
  'DIRECT PURCHASE',
  'DIRECT / UNASSIGNED',
  'DIRECT/UNASSIGNED',
  'UNASSIGNED',
  'SELF',
]);

const PLACEHOLDER_SUPPLIER_VALUES = new Set([
  '',
  '-',
  '--',
  'N/A',
  'NA',
  'NONE',
  'NIL',
  'DIRECT',
  'DIRECT SUPPLIER',
  'UNASSIGNED',
  'UNASSIGNED SUPPLIER',
  'UNKNOWN',
]);

const normalizeExactKey = (value?: string | null): string =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();

const normalizeCanonKey = (value?: string | null): string =>
  String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

export function isDirectBrokerName(value?: string | null): boolean {
  const exact = normalizeExactKey(value);
  return DIRECT_BROKER_VALUES.has(exact);
}

export function isValidSupplierForDirectFallback(supplier?: string | null): boolean {
  const exact = normalizeExactKey(supplier);
  return exact !== '' && !PLACEHOLDER_SUPPLIER_VALUES.has(exact);
}

/**
 * Business & Dimensions special rule:
 * When Broker is "Direct" (or unassigned/empty), use the Supplier name instead.
 */
export function resolveBusinessDimensionBroker(
  broker?: string | null,
  supplier?: string | null
): string {
  const cleanBroker = String(broker || '').trim();
  if (isDirectBrokerName(cleanBroker)) {
    const cleanSupplier = String(supplier || '').trim();
    if (isValidSupplierForDirectFallback(cleanSupplier)) {
      return cleanSupplier;
    }
    return 'Direct';
  }
  return cleanBroker;
}

export function createBrokerGroupResolver(rows: BrokerGroupRow[] = []): BrokerGroupResolver {
  const pairExactMap = new Map<string, string>();
  const pairCanonMap = new Map<string, string>();
  const subExactMap = new Map<string, string>();
  const subCanonMap = new Map<string, string>();
  const mainExactMap = new Map<string, string>();
  const mainCanonMap = new Map<string, string>();

  // Track supplier -> set of main brokers so unambiguous supplier-as-broker names can map cleanly
  const suppExactMains = new Map<string, Set<string>>();
  const suppCanonMains = new Map<string, Set<string>>();
  const mainBrokersSet = new Map<string, string>();

  for (const row of rows || []) {
    if (!row) continue;
    const mainRaw = String(row.main_broker_name ?? row.MAIN_BROKER_NAME ?? '').trim();
    const subRaw = String(row.sub_broker_name ?? row.SUB_BROKER_NAME ?? '').trim();
    const suppRaw = String(row.supp_name ?? row.SUPP_NAME ?? '').trim();
    if (!mainRaw) continue;

    const mainExact = normalizeExactKey(mainRaw);
    const mainCanon = normalizeCanonKey(mainRaw);

    if (!mainBrokersSet.has(mainExact)) {
      mainBrokersSet.set(mainExact, mainRaw);
    }
    const canonicalMainDisplay = mainBrokersSet.get(mainExact) || mainRaw;

    if (!mainExactMap.has(mainExact)) mainExactMap.set(mainExact, canonicalMainDisplay);
    if (mainCanon && !mainCanonMap.has(mainCanon)) mainCanonMap.set(mainCanon, canonicalMainDisplay);

    const subExact = normalizeExactKey(subRaw);
    const subCanon = normalizeCanonKey(subRaw);
    const suppExact = normalizeExactKey(suppRaw);
    const suppCanon = normalizeCanonKey(suppRaw);

    if (subExact && suppExact) {
      const pExact = `${subExact}|||${suppExact}`;
      if (!pairExactMap.has(pExact)) pairExactMap.set(pExact, canonicalMainDisplay);
    }
    if (subCanon && suppCanon) {
      const pCanon = `${subCanon}|||${suppCanon}`;
      if (!pairCanonMap.has(pCanon)) pairCanonMap.set(pCanon, canonicalMainDisplay);
    }

    if (subExact && subExact !== 'NO BROKER') {
      if (!subExactMap.has(subExact)) subExactMap.set(subExact, canonicalMainDisplay);
      if (subCanon && !subCanonMap.has(subCanon)) subCanonMap.set(subCanon, canonicalMainDisplay);
    }

    if (suppExact) {
      if (!suppExactMains.has(suppExact)) suppExactMains.set(suppExact, new Set());
      suppExactMains.get(suppExact)!.add(canonicalMainDisplay);
    }
    if (suppCanon) {
      if (!suppCanonMains.has(suppCanon)) suppCanonMains.set(suppCanon, new Set());
      suppCanonMains.get(suppCanon)!.add(canonicalMainDisplay);
    }
  }

  const uniqueSuppExactMap = new Map<string, string>();
  suppExactMains.forEach((mains, suppKey) => {
    if (mains.size === 1) {
      uniqueSuppExactMap.set(suppKey, Array.from(mains)[0]);
    }
  });

  const uniqueSuppCanonMap = new Map<string, string>();
  suppCanonMains.forEach((mains, suppKey) => {
    if (mains.size === 1) {
      uniqueSuppCanonMap.set(suppKey, Array.from(mains)[0]);
    }
  });

  const hasGroups = mainBrokersSet.size > 0;

  const resolveBroker = (
    rawBroker?: string | null,
    rawSupplier?: string | null,
    defaultValue: string = 'Direct'
  ): string => {
    const cleanBroker = String(rawBroker || '').trim();
    if (isDirectBrokerName(cleanBroker)) {
      return defaultValue;
    }

    if (!hasGroups) {
      return cleanBroker;
    }

    const brkExact = normalizeExactKey(cleanBroker);
    const brkCanon = normalizeCanonKey(cleanBroker);
    const suppExact = normalizeExactKey(rawSupplier);
    const suppCanon = normalizeCanonKey(rawSupplier);

    // Priority 1: Exact or canonical match on (sub_broker_name, supp_name)
    if (suppExact) {
      const exactPair = pairExactMap.get(`${brkExact}|||${suppExact}`);
      if (exactPair) return exactPair;
    }
    if (brkCanon && suppCanon) {
      const canonPair = pairCanonMap.get(`${brkCanon}|||${suppCanon}`);
      if (canonPair) return canonPair;
    }

    // Priority 2: Exact or canonical match on sub_broker_name (except 'NO BROKER')
    if (brkExact !== 'NO BROKER') {
      const exactSub = subExactMap.get(brkExact);
      if (exactSub) return exactSub;
      if (brkCanon) {
        const canonSub = subCanonMap.get(brkCanon);
        if (canonSub) return canonSub;
      }
    }

    // Priority 3: Exact or canonical match on main_broker_name (includes 'NO BROKER')
    const exactMain = mainExactMap.get(brkExact);
    if (exactMain) return exactMain;
    if (brkCanon) {
      const canonMain = mainCanonMap.get(brkCanon);
      if (canonMain) return canonMain;
    }

    // Priority 4: If broker field holds a supplier name that maps unambiguously to a single main_broker_name
    const uniqueSuppExact = uniqueSuppExactMap.get(brkExact);
    if (uniqueSuppExact) return uniqueSuppExact;
    if (brkCanon) {
      const uniqueSuppCanon = uniqueSuppCanonMap.get(brkCanon);
      if (uniqueSuppCanon) return uniqueSuppCanon;
    }

    // Fallback: keep original trimmed broker name
    return cleanBroker;
  };

  return {
    resolveBroker,
    hasGroups,
    mainBrokers: Array.from(mainBrokersSet.values()).sort(),
  };
}
