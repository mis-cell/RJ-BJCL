import { BrokerGroupAssociation } from '../../types/systemReport.types';

export interface BrokerGroupRow {
  id?: number | string;
  main_broker_name?: string;
  sub_broker_name?: string;
  supp_name?: string;
  MAIN_BROKER_NAME?: string;
  SUB_BROKER_NAME?: string;
  SUPP_NAME?: string;
  master_broker_name?: string;
  master_broker?: string;
  main_broker?: string;
  broker_group?: string;
  broker_group_name?: string;
  group_name?: string;
  parent_broker?: string;
  parent_broker_name?: string;
  sub_broker?: string;
  broker_name?: string;
  brok_name?: string;
  child_broker?: string;
  child_broker_name?: string;
  associated_broker?: string;
  broker?: string;
  supplier_name?: string;
  supplier?: string;
  supply_name?: string;
  party_name?: string;
  [key: string]: any;
}

export const UNGROUPED_BROKER_GROUP_LABEL = 'UNGROUPED / UNASSIGNED BROKERS';

export interface BrokerGroupResolver {
  resolveBroker: (rawBroker?: string | null, rawSupplier?: string | null, defaultValue?: string) => string;
  isMainBroker: (name?: string | null) => boolean;
  isGrouped: (rawBroker?: string | null, rawSupplier?: string | null) => boolean;
  hasGroups: boolean;
  mainBrokers: string[];
  getGroupAssociations: () => Record<string, BrokerGroupAssociation>;
}

const DIRECT_BROKER_VALUES = new Set([
  '',
  '-',
  '--',
  'N/A',
  'NA',
  'NONE',
  'NIL',
  'NO BROKER',
  'DIRECT',
  'DIRECT PURCHASE',
  'DIRECT / UNASSIGNED',
  'DIRECT/UNASSIGNED',
  'UNASSIGNED',
  'SELF',
]);

export const DEFAULT_BROKER_GROPU_ROWS: BrokerGroupRow[] = [
  { id: 1, main_broker_name: 'ATUL DOOGAR', sub_broker_name: 'KRISHNA JUTE CO.', supp_name: 'KRISHNA JUTE COMPANY.' },
  { id: 2, main_broker_name: 'B.R.BAID', sub_broker_name: 'B.R.BAID', supp_name: 'B.R.BAID & COMPANY' },
  { id: 3, main_broker_name: 'BANGLADESH ACCOUNT', sub_broker_name: 'ABDUR RAZZAQUE LTD.', supp_name: 'ABDUR RAZZAQUE LTD.' },
  { id: 4, main_broker_name: 'BANGLADESH ACCOUNT', sub_broker_name: 'F.R.JUTE TRADING CO. LTD.', supp_name: 'F R JUTE TRADING CO.' },
  { id: 5, main_broker_name: 'BANGLADESH ACCOUNT', sub_broker_name: 'AKUNZEE BROTHERS', supp_name: 'AKUNZEE BROTHERS' },
  { id: 6, main_broker_name: 'BIJAY SINGH BERMECHA', sub_broker_name: 'VIJAY JUTE SUPPLY', supp_name: 'VIJAY JUTE SUPPLY.' },
  { id: 7, main_broker_name: 'BIJAY SINGH BOTHRA', sub_broker_name: 'BIJAY SINGH BOTHRA', supp_name: 'RAM DEV BABA TRADING CO.' },
  { id: 8, main_broker_name: 'BIMAL FULFAGAR', sub_broker_name: 'RAJAT COMMERCIAL', supp_name: 'RAJAT COMMERCIAL' },
  { id: 9, main_broker_name: 'BIMAL FULFAGAR', sub_broker_name: 'SAURAV LOHIA & CO.', supp_name: 'HINDUSTHAN RICE MILLS' },
  { id: 10, main_broker_name: 'BIMAL FULFAGAR', sub_broker_name: 'SAURAV LOHIA & CO.', supp_name: 'BEE JAY ENTERPRISES' },
  { id: 11, main_broker_name: 'BIMAL FULFAGAR', sub_broker_name: 'SAURAV LOHIA & CO.', supp_name: 'SAURAV LOHIA & CO.' },
  { id: 12, main_broker_name: 'BIMAL KUMAR JHANWAR', sub_broker_name: 'BIMAL KUMAR JHANWAR', supp_name: 'BIMAL KUMAR JHANWAR' },
  { id: 13, main_broker_name: 'BIMAL KUMAR JHANWAR', sub_broker_name: 'BIMAL KUMAR JHANWAR', supp_name: 'MOHANLALL BIMAL KUMAR' },
  { id: 14, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'SHIVAM ENTERPRISES.' },
  { id: 15, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'RISHABH UDYOG' },
  { id: 16, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'GOURI SHANKAR SHIW RATAN' },
  { id: 17, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'KARNI FIBRE' },
  { id: 18, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'NARENDRA KUMAR TAPARIA (HUF)' },
  { id: 19, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'DAULAT RAJ SANDEEP KUMAR' },
  { id: 20, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'KAVINDAR RANKA' },
  { id: 21, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'BIMAL SINGH BHUTORIA (H.U.F)' },
  { id: 22, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'SANVI TRADING CO.' },
  { id: 23, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'MANGILAL BENGANI' },
  { id: 24, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'MUKAT LAL AGRAWALA' },
  { id: 25, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'SUBHSAGAR MERCANTILES PVT. LTD.' },
  { id: 26, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'MMB IMPEX (P) LTD.' },
  { id: 27, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'LACHHIRAM NATHMULL' },
  { id: 28, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'CHORARIA ENTERPRISES.' },
  { id: 29, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'C. JHAWAR & COMPANY' },
  { id: 30, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'M.K.ENTERPRISES' },
  { id: 31, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'CHETAN BAID' },
  { id: 32, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'BALAJEE TRADERS' },
  { id: 33, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'B.L.MEHESWARI.' },
  { id: 34, main_broker_name: 'BIMAL SINGH BHUTORIA', sub_broker_name: 'BIMAL SINGH BHUTORIA', supp_name: 'BIMAL SINGH BHUTORIA.' },
  { id: 35, main_broker_name: 'COMILLA JUTE TRADERS', sub_broker_name: 'COMILLA JUTE TRADERS', supp_name: 'COMILLA JUTE TRADERS' },
  { id: 36, main_broker_name: 'DHARAM CHANDJI RAKECHA', sub_broker_name: 'RAKHECHA ENTERPRISES.', supp_name: 'RAKHECHA ENTERPRISE' },
  { id: 37, main_broker_name: 'DINESH KUMAR BANGUR', sub_broker_name: 'VEEKAY ENTERPRISE', supp_name: 'RAJ KUMAR SETHIA' },
  { id: 38, main_broker_name: 'DINESH KUMAR BANGUR', sub_broker_name: 'VEEKAY ENTERPRISE', supp_name: 'RAKESHMAL SURANA' },
  { id: 39, main_broker_name: 'DULICHAND AGARWAL', sub_broker_name: 'DULICHAND AGARWAL', supp_name: 'DULICHAND AGARWAL' },
  { id: 40, main_broker_name: 'DULICHAND AGARWAL', sub_broker_name: 'DULICHAND AGARWAL', supp_name: 'BEGRAJ BHAGIRATH' },
  { id: 41, main_broker_name: "FIBER 'N FIBRE", sub_broker_name: "FIBER 'N FIBRE", supp_name: "FIBER'N FIBRE" },
  { id: 42, main_broker_name: 'G.M.TRADING CO.', sub_broker_name: 'G.M.TRADING CO.', supp_name: 'G.M.TRADING CO.' },
  { id: 43, main_broker_name: 'JAI KUMAR KOCHAR', sub_broker_name: 'JAI KUMAR KOCHAR', supp_name: 'SANAT BISWAS' },
  { id: 44, main_broker_name: 'JAI KUMAR KOCHAR', sub_broker_name: 'JAI KUMAR KOCHAR', supp_name: 'MUKTARAM DAS' },
  { id: 45, main_broker_name: 'JAI KUMAR KOCHAR', sub_broker_name: 'JAI KUMAR KOCHAR', supp_name: 'DIWAKAR GAGGAR' },
  { id: 46, main_broker_name: 'JAI KUMAR KOCHAR', sub_broker_name: 'JAI KUMAR KOCHAR', supp_name: 'GIRDHARILAL KRISHNA GOPAL' },
  { id: 47, main_broker_name: 'JAI KUMAR KOCHAR', sub_broker_name: 'JAI KUMAR KOCHAR', supp_name: 'RIDDHI COMMERCIAL' },
  { id: 48, main_broker_name: 'JASKARANJI BHUTORIA', sub_broker_name: 'ADITYA JUTE UDYOG PVT LTD', supp_name: 'ADITYA JUTE UDYOG (P) LTD.' },
  { id: 49, main_broker_name: 'JASKARANJI BHUTORIA', sub_broker_name: 'SOHANLALL CHANDANMULL & CO.', supp_name: 'BHUTORIA TRADING CORP.' },
  { id: 50, main_broker_name: 'JASKARANJI BHUTORIA', sub_broker_name: 'SOHANLALL CHANDANMULL & CO.', supp_name: 'SOHANLALL CHANDANMULL & CO.' },
  { id: 51, main_broker_name: 'JASKARANJI BHUTORIA', sub_broker_name: 'BHUTORIA TRADING CORPORATION', supp_name: 'BHUTORIA TRADING CORP.' },
  { id: 52, main_broker_name: 'K.C DUGAR', sub_broker_name: 'KABINDRA CHAND DUGAR & OTHERS.', supp_name: 'KESHRI CHAND LALIT CHAND (H U F )' },
  { id: 53, main_broker_name: 'K.C DUGAR', sub_broker_name: 'KABINDRA CHAND DUGAR & OTHERS.', supp_name: 'KABINDRA CHAND DUGAR & OTHERS.' },
  { id: 54, main_broker_name: 'KESHARMALL SUNDAR KUMAR', sub_broker_name: 'KESHARMALL SUNDAR KUMAR', supp_name: 'KESHARMALL SNDAR KUMAR' },
  { id: 55, main_broker_name: 'KESHARMALL SUNDAR KUMAR', sub_broker_name: 'KESHARMALL SUNDAR KUMAR', supp_name: 'KESHAR MALL SUNDAR KUMAR' },
  { id: 56, main_broker_name: 'KESHARMALL SUNDAR KUMAR', sub_broker_name: 'KESHARMALL SUNDAR KUMAR', supp_name: 'RAKESH KUMAR JAIN' },
  { id: 57, main_broker_name: 'KUTHARI & CO.', sub_broker_name: 'J.KUTHARI', supp_name: 'J.KUTHARI' },
  { id: 58, main_broker_name: 'LALIT CHOUDHARY', sub_broker_name: 'LALIT CHOUDHARY', supp_name: 'MAHESH JUTE SUPPLY' },
  { id: 59, main_broker_name: 'MAHENDRAJI CHORARIA', sub_broker_name: 'GOLDEN FIBRES', supp_name: 'GOLDEN FIBRES' },
  { id: 60, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'HONEYWELL COMMERCIAL PVT. LTD.' },
  { id: 61, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'GOUTAM KUNDU' },
  { id: 62, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'SAIDUL ISLAM' },
  { id: 63, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'PRAKASH BHAGAT' },
  { id: 64, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'PAWAN KUMAR RUNGTA & SON' },
  { id: 65, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'TARA KOCHAR' },
  { id: 66, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'CHOPRA CORPORATION' },
  { id: 67, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'CHAMELI KUNDU' },
  { id: 68, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'BROJA GOPAL KUNDU' },
  { id: 69, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'RICHA AGARWALA' },
  { id: 70, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'KUNDU ENTERPRISE' },
  { id: 71, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'KHETULAL PUGALIA & SONS (HUF)' },
  { id: 72, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'DILIP KUMAR & CO.' },
  { id: 73, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'SAGAR TRADERS' },
  { id: 74, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'SANMATI TRADERS' },
  { id: 75, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'ABHAY KUMAR JAIN (H.U.F.)' },
  { id: 76, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'ALAUDDIN HAQUE' },
  { id: 77, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'BHAWAR LAL KOCHAR' },
  { id: 78, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'TAPAS MAJUMDAR' },
  { id: 79, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'GYANCHAND PATNI' },
  { id: 80, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'PROLAY BHATTACHARYA' },
  { id: 81, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'RAJ KUMAR KEDIA' },
  { id: 82, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'ASHOK KUMAR JAIN' },
  { id: 83, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'DEBASISH DAS' },
  { id: 84, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'DIPAK KUNDU' },
  { id: 85, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'PRASANTA KUMAR BALL' },
  { id: 86, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'S.K.ENTERPRISE.' },
  { id: 87, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'MDB ENTERPRISE' },
  { id: 88, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'NARAYAN AGARWALA' },
  { id: 89, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'ABHISHEK KUMAR CHURIWAL' },
  { id: 90, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'FRIENDS JUTE' },
  { id: 91, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'MAHABIR PRASAD JAIN' },
  { id: 92, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'ALAUDDIN BISWAS' },
  { id: 93, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'RAKHI JAIN' },
  { id: 94, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'SUSHIL KUMAR JAIN (HUF)' },
  { id: 95, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'M/S.A.K.FAZLUL HAQUE' },
  { id: 96, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'KUBER ENTERPRISE' },
  { id: 97, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'DULICHAND KUNDANMAL' },
  { id: 98, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'ASHOK JUTE COMPANY.' },
  { id: 99, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'SIKHA DEVI JAIN' },
  { id: 100, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'M/S. IQUEBAL HOSSAIN' },
  { id: 101, main_broker_name: 'MAKHANN LAL JAIN', sub_broker_name: 'MAKHANN LAL JAIN', supp_name: 'A.V.SALES CORPORATION' },
  { id: 102, main_broker_name: 'MANIK CHAND CHAJJAR', sub_broker_name: 'C.S.ENTERPRISES', supp_name: 'M.M.ENTERPRISES' },
  { id: 103, main_broker_name: 'MAYER JUTE COMPANY', sub_broker_name: 'MAYER JUTE COMPANY', supp_name: 'MAYER JUTE COMPANY' },
  { id: 104, main_broker_name: 'MOHANLALL BAID', sub_broker_name: 'MOHAN LALL BAID (HUF)', supp_name: 'SOHANLALL CHANDANMULL & CO.' },
  { id: 105, main_broker_name: 'MOHANLALL BAID', sub_broker_name: 'MOHAN LALL BAID (HUF)', supp_name: 'MOHAN LALL BAID (HUF)' },
  { id: 106, main_broker_name: 'MUKESH BAJAJ', sub_broker_name: 'HARIHAR TRADES PRIVATE LIMITED', supp_name: 'RAMESHWAR JUTE SUPPLY' },
  { id: 107, main_broker_name: 'MUKESH BAJAJ', sub_broker_name: 'HARIHAR TRADES PRIVATE LIMITED', supp_name: 'HARIHAR TRADES PVT.LTD.' },
  { id: 108, main_broker_name: 'MYMCO JUTE PRESS LIMITED', sub_broker_name: 'MYMCO JUTE PRESS LIMITED', supp_name: 'MYMCO JUTE PRESS LIMITED' },
  { id: 109, main_broker_name: 'NARAYAN CHAND CHOPRA', sub_broker_name: 'CHOPRA CORPORATION', supp_name: 'CHOPRA CORPORATION' },
  { id: 110, main_broker_name: 'NARAYAN CHAND CHOPRA', sub_broker_name: 'CHOPRA TRADING CO. PVT. LTD.', supp_name: 'CHOPRA TRADING CO. PVT. LTD.' },
  { id: 111, main_broker_name: 'NAV RATAN DUGAR', sub_broker_name: 'NAV RATAN DUGAR', supp_name: 'NAVARATAN DUGAR' },
  { id: 112, main_broker_name: 'NEM KUMAR JAIN', sub_broker_name: 'SHREE AGARWAL TRADING CO.', supp_name: 'SHREE AGARWAL TRADING CO.' },
  { id: 113, main_broker_name: 'NITESH LOHIA', sub_broker_name: 'NITESH LOHIA', supp_name: 'RADHEY JUTE SUPPLY' },
  { id: 114, main_broker_name: 'NITESH LOHIA', sub_broker_name: 'NITESH LOHIA', supp_name: 'CHANDRA PRAKASH LOHIA' },
  { id: 115, main_broker_name: 'NO BROKER', sub_broker_name: 'NO BROKER', supp_name: 'SHARIF JUTE TRADING' },
  { id: 116, main_broker_name: 'NO BROKER', sub_broker_name: 'SATTAR JUTE & FIBRES LTD', supp_name: 'SATTAR JUTE & FIBRES LTD.' },
  { id: 117, main_broker_name: 'NO BROKER', sub_broker_name: 'B.L.RATHI', supp_name: 'BAJRANGLAL AMITKUMAR (H.U.F.)' },
  { id: 118, main_broker_name: 'NO BROKER', sub_broker_name: 'SHARMIN JUTE TRADERS', supp_name: 'SHARMIN JUTE TRADERS.' },
  { id: 119, main_broker_name: 'NO BROKER', sub_broker_name: 'B.L.BISHNOI', supp_name: 'HONEYWELL COMMERCIAL PVT. LTD.' },
  { id: 120, main_broker_name: 'NO BROKER', sub_broker_name: 'YASIN BROTHERS', supp_name: 'YASIN BROTHERS' },
  { id: 121, main_broker_name: 'NO BROKER', sub_broker_name: 'THE JUTE CORP.OF INDIA LTD.', supp_name: 'THE JUTE CORPORATION OF INDIA LTD' },
  { id: 122, main_broker_name: 'NO BROKER', sub_broker_name: 'B.L.RATHI', supp_name: 'RAMESHWAR LAL NAND LAL RATHI (HUF)' },
  { id: 123, main_broker_name: 'NO BROKER', sub_broker_name: 'HEROK JUTE INTERNATIONAL', supp_name: 'HEROK JUTE INTERNATIONAL' },
  { id: 124, main_broker_name: 'NO BROKER', sub_broker_name: 'HEMANT KANKARIA', supp_name: 'S.K.ENTERPRISE.' },
  { id: 125, main_broker_name: 'NO BROKER', sub_broker_name: 'SHARIT JUTE TRADING', supp_name: 'SHARIF JUTE TRADING' },
  { id: 126, main_broker_name: 'NO BROKER', sub_broker_name: 'S.K.PATWARI ENTERPRISE', supp_name: 'S.K.PATWARI ENTERPRISE' },
  { id: 127, main_broker_name: 'NO BROKER', sub_broker_name: 'PROGOTI JUTE SUPPLY', supp_name: 'PROGOTI JUTE SUPPLY' },
  { id: 128, main_broker_name: 'NO BROKER', sub_broker_name: 'NOKHA JUTE UDYOG PVT.LTD.', supp_name: 'NOKHA JUTE UDYOG PVT.LTD.' },
  { id: 129, main_broker_name: 'NO BROKER', sub_broker_name: 'HEMANT KANKARIA', supp_name: 'S.K.ENTERPRISE' },
  { id: 130, main_broker_name: 'NO BROKER', sub_broker_name: 'NO BROKER', supp_name: 'CHANDRA PRAKASH LOHIA' },
  { id: 131, main_broker_name: 'NO BROKER', sub_broker_name: 'GAJANAND TAPARIA', supp_name: 'GAJANAND TAPARIA' },
  { id: 132, main_broker_name: 'NO BROKER', sub_broker_name: 'AGRANI PAT SANGSTHA', supp_name: 'AGRANI PAT SANGSTHA.' },
  { id: 133, main_broker_name: 'NO BROKER', sub_broker_name: 'THE JUTE CORP.OF INDIA LTD.', supp_name: 'THE JUTE CORP.OF INDIA LTD.' },
  { id: 134, main_broker_name: 'NO BROKER', sub_broker_name: 'SUNNY JUTE TRADERS', supp_name: 'SUNNY JUTE TRADERS' },
  { id: 135, main_broker_name: 'NO BROKER', sub_broker_name: 'NO BROKER', supp_name: 'A.R.M. JUTE BALING' },
  { id: 136, main_broker_name: 'NO BROKER', sub_broker_name: 'POPULAR JUTE EXCHANGE LTD.', supp_name: 'POPULAR JUTE EXCHANGE LTD.' },
  { id: 137, main_broker_name: 'NO BROKER', sub_broker_name: 'B.L.RATHI', supp_name: 'COMMAND NETWORK PVT. LTD.' },
  { id: 138, main_broker_name: 'NO BROKER', sub_broker_name: 'NEW PEOPLES JUTE FIBRES', supp_name: 'NEW PEOPLES JUTE FIBRES' },
  { id: 139, main_broker_name: 'OM SONI', sub_broker_name: 'ROHIT TRADERS', supp_name: 'RAJ AGENCY' },
  { id: 140, main_broker_name: 'OM SONI', sub_broker_name: 'ROHIT TRADERS', supp_name: 'RUCHIKA VINIMAY PVT. LTD.' },
  { id: 194, main_broker_name: 'PANNALALJI SARAWAGI', sub_broker_name: 'PRAVIN JAIN (HUF)', supp_name: 'PRAVIN  JAIN.(HUF)' },
  { id: 195, main_broker_name: 'PHULCHAND ABHISEK KUMAR', sub_broker_name: 'PHUL CHAND ABHISEK KUMAR', supp_name: 'ADINATH FIN TRADE PVT. LTD.' },
  { id: 196, main_broker_name: 'PHULCHAND ABHISEK KUMAR', sub_broker_name: 'ADINATH FIN TRADE PVT. LTD.', supp_name: 'ADINATH FIN TRADE PVT. LTD.' },
  { id: 197, main_broker_name: 'PRAKASH NAHAR', sub_broker_name: 'PRAKASH NAHAR', supp_name: 'ARIJIT CHOWDHURY' },
  { id: 198, main_broker_name: 'PRAKASH NAHAR', sub_broker_name: 'PRAKASH NAHAR', supp_name: 'RAJESH AGARWALA' },
  { id: 199, main_broker_name: 'PRAKASH NAHAR', sub_broker_name: 'PRAKASH NAHAR', supp_name: 'SATYANARAYAN CHETLANGIA & BROS.' },
  { id: 200, main_broker_name: 'PRAKASH NAHAR', sub_broker_name: 'PRAKASH NAHAR', supp_name: 'BIKASH MONDAL' },
  { id: 201, main_broker_name: 'PRAVIN CHAND DUGAR', sub_broker_name: 'PRAVIN CHAND DUGAR', supp_name: 'DIBYA SURANA' },
  { id: 202, main_broker_name: 'RAJU MORE', sub_broker_name: 'A.MORE & CO.', supp_name: 'SURAJMAL RAMPRASAD' },
  { id: 203, main_broker_name: 'RAJU MORE', sub_broker_name: 'A.MORE & CO.', supp_name: 'KAVINDAR RANKA' },
  { id: 204, main_broker_name: 'RAJU MORE', sub_broker_name: 'A.MORE & CO.', supp_name: 'SURAJMAL DHARAMCHAND' },
  { id: 205, main_broker_name: 'RAJU MORE', sub_broker_name: 'A.MORE & CO.', supp_name: 'A.MORE & CO.' },
  { id: 206, main_broker_name: 'RAKESH KUMAR BAID', sub_broker_name: 'RAKESH KUMAR BAID', supp_name: 'RAKESH KUMAR BAID.' },
  { id: 207, main_broker_name: 'RAMGOPAL JHANWAR', sub_broker_name: 'RAMGOPAL JHANWAR', supp_name: 'RAMGOPAL JHAWAR (HUF)' },
  { id: 208, main_broker_name: 'S.K.PODDAR', sub_broker_name: 'S.K.PODDAR', supp_name: 'SUVRADIP TRADERS' },
  { id: 209, main_broker_name: 'SANTOSH KUMAR JAIN', sub_broker_name: 'SANTOSH KUMAR JAIN', supp_name: 'MAHABIR JUTE SUPPLY' },
  { id: 210, main_broker_name: 'SANTOSH KUMAR JAIN', sub_broker_name: 'SANTOSH KUMAR JAIN', supp_name: 'AMBEY JUTE SUPPLY' },
  { id: 211, main_broker_name: 'SHIBDA SAHA', sub_broker_name: 'NARAYANI TRADING', supp_name: 'NARAYANI TRADING.' },
  { id: 212, main_broker_name: 'SINGHI COMMERCIAL (P) LTD', sub_broker_name: 'SINGHI COMMERCIAL (P) LTD', supp_name: 'SINGHI COMMERCIAL PVT.LTD.' },
  { id: 213, main_broker_name: 'SURAJMALJI DUDHANI', sub_broker_name: 'SURAJMALLJI DUDHANI', supp_name: 'SURAJMAL DUDHANI & SON\'S' },
  { id: 214, main_broker_name: 'SURAJMALJI DUDHANI', sub_broker_name: 'SURAJMALLJI DUDHANI', supp_name: 'JETHMALL SURAJMALL' },
  { id: 215, main_broker_name: 'SURAJMALJI DUDHANI', sub_broker_name: 'SURAJMALLJI DUDHANI', supp_name: 'DUDHANI TRADING CO.' },
  { id: 216, main_broker_name: 'SUSHIL KUMAR RAIJADA', sub_broker_name: 'SUSHIL KUMAR RAIJADA', supp_name: 'PANNALAL JAIN' },
  { id: 217, main_broker_name: 'SUSHIL KUMAR RAIJADA', sub_broker_name: 'SUSHIL KUMAR RAIJADA', supp_name: 'MURSHIDABAD GOLDEN FIBRE' },
  { id: 218, main_broker_name: 'SUSHIL KUMAR RAIJADA', sub_broker_name: 'SUSHIL KUMAR RAIJADA', supp_name: 'TULSHI SAHA' },
  { id: 219, main_broker_name: 'SUSHIL KUMAR RAIJADA', sub_broker_name: 'SUSHIL KUMAR RAIJADA', supp_name: 'PANMALL BOTHRA & CO.' },
  { id: 220, main_broker_name: 'SUSHIL KUMAR RAIJADA', sub_broker_name: 'SUSHIL KUMAR RAIJADA', supp_name: 'COSSIMBAZAR JUTE ENTERPRISE' },
  { id: 221, main_broker_name: 'SUSHIL RAIJADA', sub_broker_name: 'SUSHIL RAIJADA', supp_name: 'PARES JAIN' },
  { id: 222, main_broker_name: 'SUSHIL RAIJADA', sub_broker_name: 'SUSHIL RAIJADA', supp_name: 'PANNALAL JAIN' },
  { id: 223, main_broker_name: 'SUSHIL RAIJADA', sub_broker_name: 'SUSHIL RAIJADA', supp_name: 'TOLARAM (INDIA) LTD.' },
  { id: 224, main_broker_name: 'SUSHIL RAIJADA', sub_broker_name: 'SUSHIL RAIJADA', supp_name: 'HEMRAJ JAIN' },
  { id: 225, main_broker_name: 'SUSHIL RAIJADA', sub_broker_name: 'SUSHIL RAIJADA', supp_name: 'SHOVA JAIN' },
  { id: 226, main_broker_name: 'VISHWANATH & CO.', sub_broker_name: 'VISHWANATH & CO.', supp_name: 'AVIMA EXPORTS (P) LTD.' },
];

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
    .replace(/\bPRIVATE\s+LIMITED\b/g, 'PVTLTD')
    .replace(/\bPVT\.?\s*LTD\.?\b/g, 'PVTLTD')
    .replace(/\bP\.?\s*LTD\.?\b/g, 'PVTLTD')
    .replace(/\bCOMPANY\b/g, 'CO')
    .replace(/\bLIMITED\b/g, 'LTD')
    .replace(/[^A-Z0-9]/g, '');

export function isDirectBrokerName(value?: string | null): boolean {
  const exact = normalizeExactKey(value);
  return DIRECT_BROKER_VALUES.has(exact);
}

export function isValidSupplierForDirectFallback(supplier?: string | null): boolean {
  const exact = normalizeExactKey(supplier);
  return exact !== '' && !PLACEHOLDER_SUPPLIER_VALUES.has(exact);
}

export function resolveBusinessDimensionBroker(
  broker?: string | null,
  supplier?: string | null
): string {
  const cleanBroker = String(broker || '').trim();
  if (isDirectBrokerName(cleanBroker) || normalizeExactKey(cleanBroker) === 'NO BROKER') {
    const cleanSupplier = String(supplier || '').trim();
    if (isValidSupplierForDirectFallback(cleanSupplier)) {
      return cleanSupplier;
    }
    return 'Direct';
  }
  return cleanBroker;
}

export function resolveConsolidatedBrokerBucket(params: {
  broker?: string | null;
  individualBroker?: string | null;
  supplier?: string | null;
  mainBrokerByUpper: Map<string, string>;
  groupMode?: 'master' | 'associated';
}): {
  key: string;
  name: string;
  groupType: 'MAIN_GROUP' | 'UNGROUPED';
  ungroupedSource?: 'SUB_BROKER' | 'DIRECT_SUPPLIER';
} {
  const indClean = String(params.individualBroker || '').trim();
  const cleanMain = String(params.broker || '').trim();

  if (params.groupMode === 'associated') {
    if (indClean && !isDirectBrokerName(indClean) && normalizeExactKey(indClean) !== 'NO BROKER') {
      return {
        key: indClean.toUpperCase(),
        name: indClean,
        groupType: 'MAIN_GROUP'
      };
    }
    if (!indClean && cleanMain && !isDirectBrokerName(cleanMain) && normalizeExactKey(cleanMain) !== 'NO BROKER') {
      return {
        key: cleanMain.toUpperCase(),
        name: cleanMain,
        groupType: 'MAIN_GROUP'
      };
    }
    const supplierWise = resolveBusinessDimensionBroker('Direct', params.supplier);
    return {
      key: supplierWise.toUpperCase(),
      name: supplierWise,
      groupType: 'UNGROUPED',
      ungroupedSource: 'DIRECT_SUPPLIER'
    };
  }

  const mappedMain =
    cleanMain && !isDirectBrokerName(cleanMain) && normalizeExactKey(cleanMain) !== 'NO BROKER'
      ? params.mainBrokerByUpper.get(cleanMain.toUpperCase())
      : undefined;
  if (mappedMain) {
    return {
      key: mappedMain.toUpperCase(),
      name: mappedMain,
      groupType: 'MAIN_GROUP'
    };
  }

  if (indClean && !isDirectBrokerName(indClean) && normalizeExactKey(indClean) !== 'NO BROKER') {
    return {
      key: indClean.toUpperCase(),
      name: indClean,
      groupType: 'UNGROUPED',
      ungroupedSource: 'SUB_BROKER'
    };
  }

  if (cleanMain && !isDirectBrokerName(cleanMain) && normalizeExactKey(cleanMain) !== 'NO BROKER') {
    return {
      key: cleanMain.toUpperCase(),
      name: cleanMain,
      groupType: 'UNGROUPED',
      ungroupedSource: 'SUB_BROKER'
    };
  }

  const supplierWise = resolveBusinessDimensionBroker('Direct', params.supplier);
  return {
    key: supplierWise.toUpperCase(),
    name: supplierWise,
    groupType: 'UNGROUPED',
    ungroupedSource: 'DIRECT_SUPPLIER'
  };
}

export function createBrokerGroupResolver(rows: BrokerGroupRow[] = []): BrokerGroupResolver {
  const effectiveRows = Array.isArray(rows) && rows.length > 0 ? rows : DEFAULT_BROKER_GROPU_ROWS;
  const pairExactMap = new Map<string, string>();
  const pairCanonMap = new Map<string, string>();
  const subExactMap = new Map<string, string>();
  const subCanonMap = new Map<string, string>();
  const mainExactMap = new Map<string, string>();
  const mainCanonMap = new Map<string, string>();

  const suppExactMains = new Map<string, Set<string>>();
  const suppCanonMains = new Map<string, Set<string>>();
  const mainBrokersSet = new Map<string, string>();

  const assocMap = new Map<string, { mainBroker: string; subBrokers: Set<string>; suppliers: Set<string> }>();

  const pickRowField = (row: Record<string, any>, candidates: string[]): string => {
    for (const key of candidates) {
      if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') {
        return String(row[key]).trim();
      }
    }
    const lowerMap = new Map<string, any>();
    for (const k of Object.keys(row)) {
      lowerMap.set(k.toLowerCase(), row[k]);
    }
    for (const key of candidates) {
      const val = lowerMap.get(key.toLowerCase());
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return String(val).trim();
      }
    }
    return '';
  };

  for (const row of effectiveRows) {
    if (!row) continue;
    const mainRaw = pickRowField(row, [
      'main_broker_name',
      'master_broker_name',
      'master_broker',
      'main_broker',
      'broker_group_name',
      'broker_group',
      'group_name',
      'parent_broker_name',
      'parent_broker'
    ]);
    const subRaw = pickRowField(row, [
      'sub_broker_name',
      'sub_broker',
      'broker_name',
      'brok_name',
      'child_broker_name',
      'child_broker',
      'associated_broker',
      'broker'
    ]);
    const suppRaw = pickRowField(row, [
      'supp_name',
      'supplier_name',
      'supplier',
      'supply_name',
      'party_name'
    ]);
    if (!mainRaw || isDirectBrokerName(mainRaw) || normalizeExactKey(mainRaw) === 'NO BROKER') continue;

    const mainExact = normalizeExactKey(mainRaw);
    const mainCanon = normalizeCanonKey(mainRaw);

    if (!mainBrokersSet.has(mainExact)) {
      mainBrokersSet.set(mainExact, mainRaw);
    }
    const canonicalMainDisplay = mainBrokersSet.get(mainExact) || mainRaw;

    if (!assocMap.has(mainExact)) {
      assocMap.set(mainExact, {
        mainBroker: canonicalMainDisplay,
        subBrokers: new Set<string>(),
        suppliers: new Set<string>()
      });
    }
    const assoc = assocMap.get(mainExact)!;
    if (subRaw && subRaw !== '-') assoc.subBrokers.add(subRaw);
    if (suppRaw && suppRaw !== '-') assoc.suppliers.add(suppRaw);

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

  const isMainBroker = (name?: string | null): boolean => {
    const exact = normalizeExactKey(name);
    if (!exact) return false;
    if (mainExactMap.has(exact)) return true;
    const canon = normalizeCanonKey(name);
    return Boolean(canon && mainCanonMap.has(canon));
  };

  const resolveBroker = (
    rawBroker?: string | null,
    rawSupplier?: string | null,
    defaultValue: string = 'Direct'
  ): string => {
    const cleanBroker = String(rawBroker || '').trim();
    const suppExact = normalizeExactKey(rawSupplier);
    const suppCanon = normalizeCanonKey(rawSupplier);

    if (isDirectBrokerName(cleanBroker)) {
      if (hasGroups && suppExact) {
        const noBrkPair = pairExactMap.get(`NO BROKER|||${suppExact}`);
        if (noBrkPair) return noBrkPair;
        const noBrkPairCanon = suppCanon ? pairCanonMap.get(`NOBROKER|||${suppCanon}`) : undefined;
        if (noBrkPairCanon) return noBrkPairCanon;
        const bySupp = uniqueSuppExactMap.get(suppExact) || (suppCanon ? uniqueSuppCanonMap.get(suppCanon) : undefined);
        if (bySupp) return bySupp;
      }
      return defaultValue;
    }

    if (!hasGroups) {
      return cleanBroker;
    }

    const brkExact = normalizeExactKey(cleanBroker);
    const brkCanon = normalizeCanonKey(cleanBroker);

    if (suppExact) {
      const exactPair = pairExactMap.get(`${brkExact}|||${suppExact}`);
      if (exactPair) return exactPair;
    }
    if (brkCanon && suppCanon) {
      const canonPair = pairCanonMap.get(`${brkCanon}|||${suppCanon}`);
      if (canonPair) return canonPair;
    }

    if (brkExact !== 'NO BROKER') {
      const exactSub = subExactMap.get(brkExact);
      if (exactSub) return exactSub;
      if (brkCanon) {
        const canonSub = subCanonMap.get(brkCanon);
        if (canonSub) return canonSub;
      }
    }

    const exactMain = mainExactMap.get(brkExact);
    if (exactMain) return exactMain;
    if (brkCanon) {
      const canonMain = mainCanonMap.get(brkCanon);
      if (canonMain) return canonMain;
    }

    // Only allow supplier-based lookup when the broker itself is blank, Direct, or explicitly NO BROKER.
    // An explicit named broker not listed in broker_gropu must remain ungrouped rather than being reassigned via supplier!
    if (brkExact === 'NO BROKER') {
      if (suppExact) {
        const bySuppExact = uniqueSuppExactMap.get(suppExact);
        if (bySuppExact && normalizeExactKey(bySuppExact) !== 'NO BROKER') return bySuppExact;
      }
      if (suppCanon) {
        const bySuppCanon = uniqueSuppCanonMap.get(suppCanon);
        if (bySuppCanon && normalizeExactKey(bySuppCanon) !== 'NO BROKER') return bySuppCanon;
      }
    }

    const uniqueSuppExact = uniqueSuppExactMap.get(brkExact);
    if (uniqueSuppExact) return uniqueSuppExact;
    if (brkCanon) {
      const uniqueSuppCanon = uniqueSuppCanonMap.get(brkCanon);
      if (uniqueSuppCanon) return uniqueSuppCanon;
    }

    return cleanBroker;
  };

  const isGrouped = (rawBroker?: string | null, rawSupplier?: string | null): boolean => {
    const resolved = resolveBroker(rawBroker, rawSupplier, '');
    return isMainBroker(resolved);
  };

  const getGroupAssociations = (): Record<string, BrokerGroupAssociation> => {
    const out: Record<string, BrokerGroupAssociation> = {};
    assocMap.forEach((val, key) => {
      out[key] = {
        mainBroker: val.mainBroker,
        subBrokers: Array.from(val.subBrokers).sort(),
        suppliers: Array.from(val.suppliers).sort()
      };
    });
    return out;
  };

  return {
    resolveBroker,
    isMainBroker,
    isGrouped,
    hasGroups,
    mainBrokers: Array.from(mainBrokersSet.values()).sort(),
    getGroupAssociations
  };
}
