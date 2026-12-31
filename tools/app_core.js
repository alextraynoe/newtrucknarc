
/* ============================== CONFIG ============================== */
const DEFAULTS = {
  pubId: '',
  gids: {
    atnyc: '161715193',
    at: '1809279047',
    mbt: '1576428771',
    requested: '879915234',
    paid: '1900607470',
    disqreasons: '476493654',
    selfpursue: '1766977092'
  },
  vendors: {
    at:    { code:'', name:'', address:'' },
    atnyc: { code:'', name:'', address:'' },
    mbt:   { code:'', name:'', address:'' }
  },
  mapMid: '',
  enrich: 'on',
  portalProxy: '',
};
const LS_CFG = 'truckNarcSettings';
const LS_DATA = 'truckNarcData';
const LS_CFG_OLD = 'cacpTrackerSettings'; // migrated on first run, then left alone

function loadConfig(){
  try{
    let saved = JSON.parse(localStorage.getItem(LS_CFG) || 'null');
    if(!saved){
      // one-time migration from the pre-rename settings key (sheet IDs + enrich toggle carry over)
      const old = JSON.parse(localStorage.getItem(LS_CFG_OLD) || 'null');
      if(old) saved = { pubId: old.pubId, gids: old.gids, enrich: old.enrich };
    }
    if(!saved) return JSON.parse(JSON.stringify(DEFAULTS));
    return {
      pubId: saved.pubId || DEFAULTS.pubId,
      gids: Object.assign({}, DEFAULTS.gids, saved.gids || {}),
      vendors: {
        at:    Object.assign({}, DEFAULTS.vendors.at,    (saved.vendors||{}).at    || {}),
        atnyc: Object.assign({}, DEFAULTS.vendors.atnyc, (saved.vendors||{}).atnyc || {}),
        mbt:   Object.assign({}, DEFAULTS.vendors.mbt,   (saved.vendors||{}).mbt   || {})
      },
      mapMid: saved.mapMid || DEFAULTS.mapMid,
      enrich: saved.enrich || DEFAULTS.enrich,
      portalProxy: saved.portalProxy === 'off' ? '' : (saved.portalProxy || DEFAULTS.portalProxy),
      draftToken: saved.draftToken || '',
      phone: saved.phone || ''
    };
  }catch(e){ return JSON.parse(JSON.stringify(DEFAULTS)); }
}
function saveConfig(cfg){ localStorage.setItem(LS_CFG, JSON.stringify(cfg)); }

let CFG = loadConfig();

/* ============================== COMPANY NAME STANDARDIZATION ============================== */
/* Recovered verbatim from the earlier version of this app — maps every known messy
   spelling variant to one canonical name so company-level views/search don't fragment. */
const companyNameMapping = {
    'A&L CESSPOOL SERVICE CORP': 'AL CESSPOOL SERVICE',
    'A.B.R. PLUMBING': 'ABR PLUMBING',
    'AB ONE': 'AB ONE',
    'ABBEY LOCKSMITHS': 'ABBEY LOCKSMITHS',
    'ABBEY LOCKSMITHS INC.': 'ABBEY LOCKSMITHS',
    'ABR PLUMBING': 'ABR PLUMBING',
    'ACV ENVIRONMENTAL SERVICES INC': 'ACV ENVIRONMENTAL SERVICES',
    'ADVANCE': 'ADVANCE',
    'ADVANCED ELECTRONIC SOLUTIONS INC': 'ADVANCED ELECTRONIC SOLUTIONS',
    'ADVANCED ELECTRONIC SOLUTIONS INC.': 'ADVANCED ELECTRONIC SOLUTIONS',
    'AGILITY CABLE': 'AGILITY CABLE',
    'AGILITY CABLE INC': 'AGILITY CABLE',
    'AINSWORTH': 'AINSWORTH',
    'AINSWORTH INC': 'AINSWORTH',
    'ALL CITY METAL': 'ALL CITY METAL',
    'ALL CITY METAL INC': 'ALL CITY METAL',
    'ALLNET TECHNOLOGY SOLUTION CORP': 'ALLNET TECHNOLOGY SOLUTION',
    'ALLNET TECHNOLOGY SOLUTION CORP.': 'ALLNET TECHNOLOGY SOLUTION',
    'AMAZON LOGISTICS INC': 'AMAZON LOGISTICS',
    'AMAZON LOGISTICS INC.': 'AMAZON LOGISTICS',
    'AMERICOLD': 'AMERICOLD',
    'AMERICOLD INC': 'AMERICOLD',
    'BALDOR EXPRESS TRANSPORTATION CO': 'BALDOR EXPRESS TRANSPORTATION',
    'BALDOR EXPRESS TRANSPORTATION CO LLC': 'BALDOR EXPRESS TRANSPORTATION',
    'BARN RENTALS': 'BARN RENTALS',
    'BELLA BUS CORP': 'BELLA BUS',
    'BELLA BUS CORP.': 'BELLA BUS',
    'BLUETRITON BRANDS INC': 'BLUETRITON BRANDS',
    'BLUETRITON BRANDS INC.': 'BLUETRITON BRANDS',
    'BROADWAY PARTY RENTALS': 'BROADWAY PARTY RENTALS',
    'BUCKMILLER AUTOMATIC SPRINKLER CORP': 'BUCKMILLER AUTOMATIC SPRINKLER',
    'C & J XPRESS CORP': 'C J XPRESS',
    'C & J XPRESS CORP.': 'C J XPRESS',
    'C.C. RENTAL': 'CC RENTAL',
    'CC RENTAL': 'CC RENTAL',
    'COURIER CAR RENTAL': 'CC RENTAL',
    'COURIER CAR RENTAL INC': 'CC RENTAL',
    'COURIER CAR RENTAL INC.': 'CC RENTAL',
    'CDM TRUCKING CORP': 'CDM TRUCKING',
    'CENTURY ELEVATOR': 'CENTURY ELEVATOR',
    'CHAMPION ELEVATOR': 'CHAMPION ELEVATOR',
    'CHARTER COMMUNICATIONS LLC': 'CHARTER COMMUNICATIONS',
    'CITIWAVE TRADING INC': 'CITIWAVE TRADING',
    'CITIWAVE TRADING INC.': 'CITIWAVE TRADING',
    'CLANCY MOVING SYSTEMS INC': 'CLANCY MOVING SYSTEMS',
    'CLEAN AIR GROUP': 'CLEAN AIR GROUP',
    'CLEAN AIR GROUP INC': 'CLEAN AIR GROUP',
    'CONSOLIDATED EDISON COMPANY OF NEW YORK INC': 'CON EDISON',
    'CONSOLIDATED EDISON COMPANY OF NEW YORK INC.': 'CON EDISON',
    'CONSOLIDATED EDISON COMPANY OF NEW YORK, INC.': 'CON EDISON',
    'CONSOLIDATED EDISON COMPANY OF NY INC': 'CON EDISON',
    'CONSOLIDATED EDISON COMPANY OF NY INC.': 'CON EDISON',
    'CONSOLIDATED EDISON': 'CON EDISON',
    'CON EDISON': 'CON EDISON',
    'CON ED': 'CON EDISON',
    'CONED': 'CON EDISON',
    'CORNERSTONE CONTRACTING INC': 'CORNERSTONE CONTRACTING',
    'CORNERSTONE CONTRACTING, INC': 'CORNERSTONE CONTRACTING',
    'CORPORATE COFFEE SYSTEMS': 'CORPORATE COFFEE SYSTEMS',
    'CREATIVE GRAIN': 'CREATIVE GRAIN',
    'CREATIVE GRAIN LLC': 'CREATIVE GRAIN',
    'CROSS FIRE & SECURITY': 'CROSS FIRE SECURITY',
    'CROSS FIRE & SECURITY CO INC.': 'CROSS FIRE SECURITY',
    'CYM TRANSPORTATION INC': 'CYM TRANSPORTATION',
    'CYM TRANSPORTATION INC.': 'CYM TRANSPORTATION',
    'DATA-STRUCTION INC': 'DATA-STRUCTION',
    'DATA-STRUCTION INC.': 'DATA-STRUCTION',
    'DEPENDABLE GLASS & MIRROR': 'DEPENDABLE GLASS MIRROR',
    'DONNELLY MECHANICAL': 'DONNELLY MECHANICAL',
    'DONNELLY MECHANICAL CORP': 'DONNELLY MECHANICAL',
    'DONNELLY MECHANICAL INC': 'DONNELLY MECHANICAL',
    'DRAIN KLEEN SEWER SERVICE INC': 'DRAIN KLEEN SEWER SERVICE',
    'EAN HOLDINGS LLC': 'EAN HOLDINGS',
    'EAN HOLDINGS, LLC': 'EAN HOLDINGS',
    'EDGE AUTO INC': 'EDGE AUTO',
    'EDGE AUTO INC.': 'EDGE AUTO',
    'EDGE AUTO RENTAL': 'EDGE AUTO RENTAL',
    'ELDORADO': 'ELDORADO',
    'FEDERAL EXPRESS CORP': 'FEDERAL EXPRESS',
    'FEDERAL EXPRESS CORPORATION': 'FEDERAL EXPRESS',
    'FEDEX': 'FEDEX',
    'FEDEX GROUND PACKAGE SYSTEM INC': 'FEDEX GROUND PACKAGE SYSTEM',
    'FEDEX GROUND PACKAGE SYSTEM INC.': 'FEDEX GROUND PACKAGE SYSTEM',
    'FIRE RESPONSE INC': 'FIRE RESPONSE',
    'FIRE RESPONSE INC.': 'FIRE RESPONSE',
    'FIRSTLINE LOCKSMITH': 'FIRSTLINE LOCKSMITH',
    'FIRSTLINE LOCKSMITH LLC': 'FIRSTLINE LOCKSMITH',
    'GC PLUMBING & HEATING': 'GC PLUMBING HEATING',
    'GO NEW YORK TOURS': 'GO NEW YORK TOURS',
    'GO NEW YORK TOURS INC': 'GO NEW YORK TOURS',
    'GRAND PRIX TRADING CORP': 'GRAND PRIX TRADING',
    'GTSD TRANSPORT LLC': 'GTSD TRANSPORT',
    'HADDAD\'S INC': 'HADDAD\'S',
    'HARVARD MAINTENANCE INC': 'HARVARD MAINTENANCE',
    'HERCULES': 'HERCULES',
    'HERCULES CORP.': 'HERCULES',
    'HIGHBURY CONCRETE': 'HIGHBURY CONCRETE',
    'HJV ENTERPRISE': 'HJV ENTERPRISE',
    'HJV ENTERPRISE INC': 'HJV ENTERPRISE',
    'HUB TRUCK RENTAL': 'HUB TRUCK RENTAL',
    'HUB TRUCK RENTAL CORP': 'HUB TRUCK RENTAL',
    'HUB TRUCK RENTAL INC': 'HUB TRUCK RENTAL',
    'HUGH O\'KANE ELECTRIC CO INC': 'HUGH O\'KANE ELECTRIC',
    'HUGH O\'KANE ELECTRIC CO. INC.': 'HUGH O\'KANE ELECTRIC',
    'INDUSTRIAL COOLING INC': 'INDUSTRIAL COOLING',
    'INDUSTRIAL COOLING, INC': 'INDUSTRIAL COOLING',
    'INDUSTRIAL SOLUTIONS OF NY INC': 'INDUSTRIAL SOLUTIONS OF NY',
    'INDUSTRIAL SOLUTIONS OF NY, INC': 'INDUSTRIAL SOLUTIONS OF NY',
    'INTEGRITY SCAFFOLD SERVICE GROUP': 'INTEGRITY SCAFFOLD SERVICE GROUP',
    'IRON MOUNTAIN INFORMATION MANAGEMENT SERVICES': 'IRON MOUNTAIN INFORMATION MANAGEMENT SERVICES',
    'IRON MOUNTAIN INFORMATION MANAGEMENT SERVICES INC': 'IRON MOUNTAIN INFORMATION MANAGEMENT SERVICES',
    'IRON MOUNTAIN INFORMATION MANAGEMENT SERVICES, INC': 'IRON MOUNTAIN INFORMATION MANAGEMENT SERVICES',
    'JDP MECHANICAL': 'JDP MECHANICAL',
    'JDP MECHANICAL INC': 'JDP MECHANICAL',
    'JEROME ALUMINUM PRODUCTS': 'JEROME ALUMINUM PRODUCTS',
    'JEROME ALUMINUM PRODUCTS CORPORATION': 'JEROME ALUMINUM PRODUCTS',
    'JOVIN DEMO': 'JOVIN DEMO',
    'JOVIN DEMO INCORPORATED': 'JOVIN DEMO',
    'JTC PAINTING & DECORATING CORP': 'JTC PAINTING DECORATING',
    'JTC PAINTING DECORATING CORP': 'JTC PAINTING DECORATING',
    'KONE': 'KONE',
    'KONE INC': 'KONE',
    'KONE INC.': 'KONE',
    'KP MEC INC': 'KP MEC',
    'LEARDON BOILER WORKS INC': 'LEARDON BOILER WORKS',
    'LEYVA TRANSPORTATION CORP': 'LEYVA TRANSPORTATION',
    'LEYVA TRANSPORTATION CORP.': 'LEYVA TRANSPORTATION',
    'LIDO STONE WORKS': 'LIDO STONE WORKS',
    'LIDO STONE WORKS LLC': 'LIDO STONE WORKS',
    'MAK-STAR LLC': 'MAK-STAR',
    'MAQUETTE FINE ART SERVICES': 'MAQUETTE FINE ART SERVICES',
    'MAQUETTE FINE ART SERVICES LLC': 'MAQUETTE FINE ART SERVICES',
    'MARCELL TRANSPORT LLC': 'MARCELL TRANSPORT',
    'MERCHANTS AUTOMOTIVE GROUP INC': 'MERCHANTS AUTOMOTIVE GROUP',
    'MERCHANTS AUTOMOTIVE GROUP INC.': 'MERCHANTS AUTOMOTIVE GROUP',
    'MJJ SERVICE INC': 'MJJ SERVICE',
    'MJJ SERVICE, INC.': 'MJJ SERVICE',
    'MTLR CORP': 'MTLR',
    'NEPTUNE MACHINE': 'NEPTUNE MACHINE',
    'NEPTUNE MACHINE INC': 'NEPTUNE MACHINE',
    'NOUVEAU ELEVATOR': 'NOUVEAU ELEVATOR',
    'PENSKE LEASING & RENTAL CO': 'PENSKE LEASING RENTAL',
    'PENSKE LEASING & RENTAL CO.': 'PENSKE LEASING RENTAL',
    'PENSKE TRUCK LEASING CORPORATION': 'PENSKE TRUCK LEASING',
    'PIECE OF CAKE MOVING + STORAGE': 'PIECE OF CAKE MOVING + STORAGE',
    'PIECE OF CAKE MOVING + STORAGE LLC': 'PIECE OF CAKE MOVING + STORAGE',
    'PINK PINK TRADING INC': 'PINK PINK TRADING',
    'PRECISION PIPELINE SOLUTIONS': 'PRECISION PIPELINE SOLUTIONS',
    'PRECISION PIPELINE SOLUTIONS, LLC': 'PRECISION PIPELINE SOLUTIONS',
    'PRESTIGIOUS MAINTENANCE': 'PRESTIGIOUS MAINTENANCE',
    'PRESTIGIOUS MAINTENANCE INC': 'PRESTIGIOUS MAINTENANCE',
    'PRIDE & SERVICE ELEVATOR': 'PRIDE SERVICE ELEVATOR',
    'PRIDE & SERVICE ELEVATOR CO INC': 'PRIDE SERVICE ELEVATOR',
    'PRIDE TRANSPORTATION SERVICES INC': 'PRIDE TRANSPORTATION SERVICES',
    'PRO AIR MECHANICAL': 'PRO AIR MECHANICAL',
    'PRO AIR MECHANICAL CORP': 'PRO AIR MECHANICAL',
    'RAEL FIRE PROTECTION': 'RAEL FIRE PROTECTION',
    'RIVIERA PRODUCE': 'RIVIERA PRODUCE',
    'RIVIERA PRODUCE CORP': 'RIVIERA PRODUCE',
    'RX ELECTRIC': 'RX ELECTRIC',
    'RYDER TRUCK RENTAL INC': 'RYDER TRUCK RENTAL',
    'RYDER TRUCK RENTAL INC.': 'RYDER TRUCK RENTAL',
    'RYDER TRUCK RENTAL LTD': 'RYDER TRUCK RENTAL',
    'SAFWAY ATLANTIC': 'SAFWAY ATLANTIC',
    'SAFWAY ATLANTIC LLC': 'SAFWAY ATLANTIC',
    'SALEM TRUCK LEASING INC': 'SALEM TRUCK LEASING',
    'SALEM TRUCK LEASING INC.': 'SALEM TRUCK LEASING',
    'SCHINDLER ELEVATOR': 'SCHINDLER ELEVATOR',
    'SECURITY PRO NY INC': 'SECURITY PRO NY',
    'SECURITY PRO NY INC.': 'SECURITY PRO NY',
    'SOVEREIGN SERVICE': 'SOVEREIGN SERVICE',
    'SOVEREIGN SERVICE CORP': 'SOVEREIGN SERVICE',
    'STAGE CALL CORPORATION': 'STAGE CALL',
    'SUNBELT RENTALS': 'SUNBELT RENTALS',
    'SUNBELT RENTALS INC': 'SUNBELT RENTALS',
    'SUPERIOR PLUMBING HEATING MECHANICAL': 'SUPERIOR PLUMBING HEATING MECHANICAL',
    'SUPERIOR PLUMBING, HEATING & MECHANICAL LLC': 'SUPERIOR PLUMBING HEATING MECHANICAL',
    'SYSTEMS 2000 PLUMBING SERVICE': 'SYSTEMS 2000 PLUMBING SERVICE',
    'SYSTEMS 2000 PLUMBING SERVICE INC': 'SYSTEMS 2000 PLUMBING SERVICE',
    'TAEIL ENTERPRISE INC': 'TAEIL ENTERPRISE',
    'TAEIL ENTERPRISE LLC': 'TAEIL ENTERPRISE',
    'TEAM ELECTRIC': 'TEAM ELECTRIC',
    'TEAM ELECTRIC INC': 'TEAM ELECTRIC',
    'TOUCH UP CLEANING': 'TOUCH UP CLEANING',
    'TRI-STAR PLUMBING & HEATING': 'TRI-STAR PLUMBING HEATING',
    'U-HAUL CO OF NEW YORK AND VERMONT': 'U-HAUL CO OF NEW YORK AND VERMONT',
    'U-HAUL CO OF NEW YORK AND VERMONT INC': 'U-HAUL CO OF NEW YORK AND VERMONT',
    'U-HAUL CO. OF NEW YORK AND VERMONT INC.': 'U-HAUL CO OF NEW YORK AND VERMONT',
    'U-HAUL CO. OF NEW YORK AND VERMONT, INC.': 'U-HAUL CO OF NEW YORK AND VERMONT',
    'U.T.F. TRUCKING INC.': 'UTF TRUCKING',
    'UHAUL': 'UHAUL',
    'UNITED VAN LINES': 'UNITED VAN LINES',
    'UNITED VAN LINES LLC': 'UNITED VAN LINES',
    'UPRIGHT INSTALLATIONS': 'UPRIGHT INSTALLATIONS',
    'UPRIGHT INSTALLATIONS INC': 'UPRIGHT INSTALLATIONS',
    'UTF TRUCKING': 'UTF TRUCKING',
    'VALLE TRANSPORTATION SERVICE': 'VALLE TRANSPORTATION SERVICE',
    'VALLE TRANSPORTATION SERVICE LLC': 'VALLE TRANSPORTATION SERVICE',
    'VERIZON BUSINESS NETWORK SERVICES LLC': 'VERIZON BUSINESS NETWORK SERVICES',
    'VIXXO': 'VIXXO'
};
/* Parent-company rollup: any canonical name starting with one of these collapses into it,
   so "VERIZON BUSINESS NETWORK SERVICES" and "VERIZON" are one company (same for FedEx's
   three spellings, U-Haul, Penske, Ryder, etc.). Longest match wins. */
const PARENT_COMPANIES = ['CON EDISON','FEDERAL EXPRESS','FEDEX','VERIZON','U-HAUL','UHAUL','PENSKE','RYDER',
  'AMAZON','UPS','UNITED PARCEL','SUNBELT','IRON MOUNTAIN','KONE','SCHINDLER','CHARTER COMMUNICATIONS',
  'SAFWAY','HERTZ','ENTERPRISE','BUDGET','AVIS','SYSCO','BALDOR','US FOODS','PEPSI','COCA-COLA'];
const PARENT_ALIASES = { 'FEDERAL EXPRESS':'FEDEX', 'UHAUL':'U-HAUL', 'UNITED PARCEL':'UPS' };
function rollUpParent(norm){
  let best = null;
  for(const p of PARENT_COMPANIES){
    if((norm === p || norm.startsWith(p + ' ')) && (!best || p.length > best.length)) best = p;
  }
  if(!best) return norm;
  return PARENT_ALIASES[best] || best;
}
function normalizeCompanyName(companyName){
    if(!companyName) return 'Unknown';
    const normalized = companyName.toUpperCase().trim();
    const mapped = companyNameMapping[normalized] || normalized;
    return rollUpParent(mapped);
}

/* ============================== COMPANY TIERS: pure logic ==============================
   Ranks respondents by what a summons against them is worth to you, using NYC's own history of
   idling tickets (violation years CT_YEARS, old enough to be mostly resolved). The unit is the same
   one the grand formula uses for open rows: expected bounty per ISSUED summons =
   25% x sum(penalty_imposed of tickets that ended PAID IN FULL) / ALL tickets, so tickets that are
   dismissed, never paid, or stuck in default count as $0, and a respondent who defaults and then
   pays ($1,000+ penalty) counts for more than one who pays on time ($350). Small samples are
   shrunk toward the citywide average (CT_PRIOR_M phantom summonses at the mean) so 3 lucky tickets
   can't make a tier S. */
const CT_YEARS = [2022, 2023, 2024];
const CT_MIN_N = 100;       // summonses before a company is rated at all
const CT_PRIOR_M = 40;      // shrinkage strength (phantom summonses at the citywide average)
const CT_CUTS = [['S', 2.0], ['A', 1.25], ['B', 0.8], ['C', 0.35]]; // x the citywide mean $/summons; below the last = D
const CT_TTL_MS = 14 * 86400000;
/* NYC truncates respondent_last_name at 30 characters ("CONSOLIDATED EDISON OF NEW YOR"), and the
   same company is spelled several ways, so a prefix rule beats an exact-match table. Applied to BOTH
   NYC's names and yours, so the join is always on the same key. */
const CT_ALIASES = [
  [/^CONSOLIDATED EDISON\b/, 'CON EDISON'], [/^CON ?ED(ISON)?\b/, 'CON EDISON'],
  [/^BRINK/, 'BRINKS'], [/^USIC\b/, 'USIC'], [/^LABQ\b/, 'LABQ'],
  [/^HALLEN CONSTRUCTION\b/, 'HALLEN CONSTRUCTION'], [/^HYLAN DATACOM\b/, 'HYLAN DATACOM'],
  [/^HUGH O ?KANE\b/, 'HUGH OKANE ELECTRIC'], [/^MERCHANTS? (S )?(FLEET|AUTOMOTIVE)\b/, 'MERCHANTS FLEET'],
  [/^LOOMIS\b/, 'LOOMIS ARMORED'], [/^HYLAN\b/, 'HYLAN DATACOM'], [/^A ?L CESSPOOL\b/, 'A L CESSPOOL SERVICE'],
  [/^PIECE OF CAKE MOVING\b/, 'PIECE OF CAKE MOVING'], [/^CALL ?A ?HEAD\b/, 'CALL-A-HEAD'], [/^U ?T ?F TRUCKING\b/, 'UTF TRUCKING'],
  [/^(SPECTRUM|CHARTER COMMUNICATIONS)\b/, 'CHARTER COMMUNICATIONS'], [/^EMPIRE CITY SUBWAY\b/, 'EMPIRE CITY SUBWAY'],
  // seen in idling.nyc's curated groups (11/27/2026): typos / spacings of the same big respondents
  [/^CONSO\S* ED\S*/, 'CON EDISON'], [/^CON ED[SI]\S*/, 'CON EDISON'],
  [/^(\d{4} )?U ?-? ?H(AU|UA)L\b/, 'UHAUL'],                 // U-Haul, U HAUL, U-HUAL, "2013 U-HAUL TITLING 2" — idling.nyc groups them all
  [/^(RYDER|R[UI]DER TRUCK)\b/, 'RYDER'], [/^(FED ?-?EX|FEFEDERAL EXPRESS|FEDRAL EXPRESS|FEDERAL EXPRESS)\b/, 'FEDEX']
];
/* NYC cuts names at 30 chars and the cut often lands inside a word ("INCORPO RATED", "TOPV IEW"); rebuild the legal-suffix words
   with an optional space between any two letters so they strip like their whole forms. */
const CT_SPLIT_SUFFIX = ['INCORPORATED', 'CORPORATION', 'COMPANY', 'LIMITED'].map(w => new RegExp('\\b' + w.split('').join(' ?') + '\\b', 'g'));
const CT_DBA = /\s+(DBA|D B A|D\/B\/A|AKA|A K A|A\/K\/A|C\/O|C O)\s.*$/;   // "X DBA Y" / "X c/o Y": the respondent is X
function ctKey(name){
  // the sheet has an encoding glitch: an apostrophe arrives as the three characters ‚Äô ("D‚ÄôONFRIO", "GIO‚ÄôS")
  const base = normalizeCompanyName(name ? String(name).replace(/\u201A\u00C4\u00F4/g, "'") : name);
  if(!base || base === 'Unknown') return '';
  const k = String(base).toUpperCase().replace(/[.,'’]/g, ' ').replace(/[&+]/g, ' AND ')
    .replace(/\bU ?S ?A\b/g, 'USA')   // "U.S.A." / "U S A" → USA (Home Depot U S A vs USA were two rows)
    .replace(/\b(IN C|LL C|COR P)\b/g, ' ');
  let k2 = k; for(const re of CT_SPLIT_SUFFIX) k2 = k2.replace(re, ' ');
  k2 = k2.replace(/\b(LLC|INC|CORP|CO|LTD|LP|LLP|THE)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if(!k2 || /^(UNKNOWN|UNK|NONE|N A|NA|NOT AVAILABLE)$/.test(k2)) return '';   // placeholders, not companies
  for(const [re, to] of CT_ALIASES) if(re.test(k2)) return to;
  const noDba = k2.replace(CT_DBA, '').trim();
  return noDba.length >= 4 ? noDba : k2;
}
/* The join key — stage 1 of de-duplicating company names. Differences that don't change WHO the company is vanish:
   spacing / punctuation / "AND" ("A L CESSPOOL" = "AL CESSPOOL" = "A AND L CESSPOOL"), possessive S ("TONY S" = "TONYS"),
   plurals ("INSTALLATIONS"), generic trailing words (SERVICE(S), GROUP, HOLDINGS, ENTERPRISES, INDUSTRIES, INTERNATIONAL,
   USA, NY / NEW YORK, SOLUTIONS...), ELECTRICAL = ELECTRIC, a trailing roman numeral or sheet-truncated suffix (II, IN, LL),
   and ';' (the sheet's field separator leaks into some names). Industry words (ELECTRIC, MECHANICAL, CONSTRUCTION) are
   deliberately kept: "EPIC ELECTRIC" and "EPIC MECHANICAL" are different companies. If stripping would leave under 6 characters
   it isn't applied ("METRO GROUP" stays distinct from "METRO"). */
const CT_GENERIC = /\b(SERVICES?|SVCS?|GROUP|HOLDINGS?|ENTERPRISES?|INDUSTRIES|INTERNATIONAL|INTL|USA|AMERICA|NYC|NY|NEW YORK|SOLUTIONS|COMPANIES|ASSOCIATES|OF)\b/g;
/* Trailing words that describe the kind of business rather than WHICH business: "HUB TRUCK" = "HUB TRUCK RENTAL" = "HUB TRUCK LEASING"
   (idling.nyc's curated groups merge exactly these). Only stripped from the END and only while 6+ characters remain, so "RYDER TRUCK"
   keeps TRUCK and "HOME DEPOT EQUIPMENT SERVICES" (EQUIPMENT is not a descriptor) stays apart from "HOME DEPOT". */
const CT_DESC = new Set(['RENTAL', 'RENTALS', 'LEASING', 'LEASE', 'LEASES', 'TRUCK', 'TRUCKS', 'TRUCKING', 'TRANSPORT', 'TRANSPORTATION', 'LOGISTICS', 'MOVING', 'STORAGE', 'STORE', 'STORES', 'MAINTENANCE', 'MAINT', 'DELIVERY',
  'HEATING', 'COOLING', 'CONDITIONING',                                   // "ARISTA AIR" = "ARISTA AIR CONDITIONING", "ABR PLUMBING" = "ABR PLUMBING AND HEATING"
  'BROOKLYN', 'QUEENS', 'BRONX', 'MANHATTAN', 'NJ', 'CT', 'CONNECTICUT', 'JERSEY', 'LONG', 'ISLAND', 'NORTH', 'CITY',   // a branch's place name
  'COMP']);                                                                   // sheet/NYC truncation of COMPANY
function ctLoose(k){
  const prep = x => {
    const toks = String(x).replace(/;/g, ' ').replace(/\bAND\b/g, ' ').replace(/\bELECTRICAL\b/g, 'ELECTRIC').replace(/[^A-Z0-9 ]/g, '').split(/\s+/).filter(t => t && t !== 'S');
    while(toks.length > 1 && /^(I|II|III|IV|IN|LL|LP|L|P)$/.test(toks[toks.length - 1])) toks.pop();
    while(toks.length > 1 && CT_DESC.has(toks[toks.length - 1]) && toks.slice(0, -1).join('').length >= 6) toks.pop();
    return toks.map(t => (t.length >= 5 && /[^S]S$/.test(t)) ? t.slice(0, -1) : t).join('');
  };
  const strong = prep(String(k).replace(CT_GENERIC, ' '));
  return strong.length >= 6 ? strong : prep(k);
}
/* Stage 2: typos and truncations that no per-name rule can see ("DONELLY MECHANICAL" ~ "DONNELLY MECHANICAL", "BERGEN MARBLE
   AND GRANTE" ~ "...GRANITE", a name cut off mid-word). Conservative: both keys 10+ chars, same first 3 letters, identical digits
   (so "U-HAUL TITLING 1" and "2" stay apart), and either 1 edit (2 if both are 20+ chars) or the shorter (14+ chars) is a
   prefix of the longer. The heavier key (more tickets / filings) becomes the canonical one. weights: Map key -> weight. */
/* Names several unrelated companies share — never prefix-merged on their own (join-key form). */
const CT_GENERIC_NAMES = new Set(['INDUSTRIAL', 'ENVIRONMENTAL', 'DEPENDABLE', 'DIVERSIFIED', 'SCIENTIFIC', 'FIRSTCLASS', 'BROWNSTONE', 'UNIVERSAL',
  'PREMIER', 'SUPERIOR', 'PRECISION', 'QUALITY', 'CERTIFIED', 'APPROVED', 'NATIONAL', 'AMERICAN', 'CITYWIDE', 'STATEWIDE', 'EMPIRESTATE',
  'ADVANCED', 'ALLAMERICAN', 'ACCURATE', 'PROFESSIONAL', 'COMMERCIAL', 'RESIDENTIAL', 'METROPOLITAN', 'INTERNATIONAL', 'GENERAL', 'ELITE',
  'CONSOLIDATED', 'INDEPENDENT', 'UNITEDSTATES', 'NORTHEAST', 'NORTHEASTERN', 'SOUTHERN', 'WESTERN', 'EASTERN', 'ATLANTIC', 'PACIFIC',
  'STANDARD', 'DELIVERY', 'ABSOLUTE', 'ACTION', 'UNITED', 'CLASSIC', 'PREFERRED', 'MASTER', 'EXPRESS', 'METRO', 'CITY', 'ROYAL', 'GOLDEN', 'GLOBAL', 'ULTIMATE', 'PRIME', 'ALLSTAR', 'DIAMOND']);
function ctLev(a, b, max){   // optimal-string-alignment: a swapped pair of letters counts as ONE typo
  if(Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for(let i = 1; i <= a.length; i++){
    const cur = [i]; let best = i;
    for(let j = 1; j <= b.length; j++){
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if(prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], prev2[j - 2] + 1);
      if(cur[j] < best) best = cur[j];
    }
    if(best > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[b.length];
}
/* idling.nyc's hand-curated "crosswalk" groups (company_crosswalk.json: [[name, name, ...], ...]). Two names in the SAME group are the
   same company, full stop; two names in DIFFERENT groups are never merged by the heuristics below (that's how "HOME DEPOT" and
   "HOME DEPOT EQUIPMENT SERVICES" stay apart). Names not on their site fall back to the heuristics. */
let CT_XW = null;   // join key (ctLoose) -> group index
function ctSetCrosswalk(groups){
  const m = new Map();
  (groups || []).forEach((g, i) => { for(const n of g){ const d = ctKey(n); if(!d) continue; const k = ctLoose(d); if(!m.has(k)) m.set(k, i); } });
  CT_XW = m.size ? m : null;
}
function ctCluster(weights){
  const keys = [...weights.keys()].sort((a, b) => (weights.get(b) - weights.get(a)) || (a < b ? -1 : 1));
  const parent = new Map(keys.map(k => [k, k]));
  const find = k => { while(parent.get(k) !== k){ parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  const xg = k => CT_XW ? CT_XW.get(k) : undefined;
  const sameBlocked = (a, b) => { const x = xg(a), y = xg(b); return x !== undefined && y !== undefined && x !== y; };   // two DIFFERENT curated groups
  if(CT_XW){   // curated groups first: everything in one group becomes one company
    const first = new Map();
    for(const k of keys){ const g = xg(k); if(g === undefined) continue; if(!first.has(g)){ first.set(g, k); continue; }
      const ra = find(first.get(g)), rb = find(k); if(ra !== rb){ if(weights.get(ra) >= weights.get(rb)) parent.set(rb, ra); else parent.set(ra, rb); } }
  }
  const buckets = new Map();
  for(const k of keys) if(k.length >= 7){ const b = k.slice(0, 3); (buckets.get(b) || buckets.set(b, []).get(b)).push(k); }
  const digits = k => k.replace(/[^0-9]/g, '');
  for(const g of buckets.values()) for(let i = 0; i < g.length; i++) for(let j = i + 1; j < g.length; j++){
    const a = g[i], b = g[j];
    if(a.length < 10 || b.length < 10 || digits(a) !== digits(b) || sameBlocked(a, b)) continue;
    const longer = a.length >= b.length ? a : b, shorter = longer === a ? b : a;
    const d = ctLev(a, b, 2);
    if(d <= 1 || (d === 2 && shorter.length >= 20) || (shorter.length >= 14 && longer.startsWith(shorter))){   // "BENFIELD ELECTRIC" = "BENFIELD ELECTRIC SUPPLY" (Alex 11/27/2026)
      const ra = find(a), rb = find(b);
      if(ra !== rb){ if(weights.get(ra) >= weights.get(rb)) parent.set(rb, ra); else parent.set(ra, rb); }
    }
  }
  // Pass 2: a SHORT name (10-13 chars, e.g. "JTC PAINTING") that is the prefix of a longer one ("JTC PAINTING DECORATING").
  // Riskier than the 14+ char rule, so it needs the shorter name to be unambiguous: exactly ONE longer company starts with it
  // (so "DEPENDABLE" -> two different Dependable companies is left alone) and it isn't a generic word several unrelated
  // companies share ("INDUSTRIAL", "ENVIRONMENTAL", "FIRST CLASS"...).
  for(const g of buckets.values()) for(const sh of g){
    if(sh.length >= 14 || sh.length < 7 || CT_GENERIC_NAMES.has(sh)) continue;
    const roots = new Set();
    for(const l of g) if(l !== sh && l.length > sh.length && l.startsWith(sh) && digits(l) === digits(sh) && !sameBlocked(sh, l)) roots.add(find(l));
    if(roots.size !== 1) continue;
    const ra = find(sh), rb = [...roots][0];
    if(ra !== rb){ if(weights.get(ra) >= weights.get(rb)) parent.set(rb, ra); else parent.set(ra, rb); }
  }
  const out = new Map();
  for(const k of keys) out.set(k, find(k));
  return out;
}
function ctTierOf(ratio){ for(const [t, cut] of CT_CUTS) if(ratio >= cut) return t; return 'D'; }
/* data = { rows: [{name,n,pen,paid,dism,dflt,third,second}], total: {n,pen} } as cached from NYC. */
function ctBuild(data, extraKeys){
  const gN = (data.total && data.total.n) || 0;
  const gMean = gN ? CACP_SHARE * data.total.pen / gN : 0;
  const map0 = new Map();
  for(const r of (data.rows || [])){
    const disp = ctKey(r.name);
    if(!disp) continue;
    const k = ctLoose(disp);
    let c = map0.get(k);
    if(!c){ c = { key:k, name:disp, topN:0, n:0, pen:0, paid:0, dism:0, dflt:0, third:0, second:0, spellings:0 }; map0.set(k, c); }
    if((+r.n || 0) > c.topN){ c.topN = +r.n || 0; c.name = disp; }   // show the biggest spelling's rolled-up name
    c.n += +r.n || 0; c.pen += +r.pen || 0; c.paid += +r.paid || 0; c.dism += +r.dism || 0;
    c.dflt += +r.dflt || 0; c.third += +r.third || 0; c.second += +r.second || 0; c.spellings++;
  }
  // stage 2: typos / truncations, clustered across NYC's names AND the keys you pass in (your own filings)
  const weights = new Map();
  for(const [k, c] of map0) weights.set(k, c.n);
  for(const k of (extraKeys || [])) if(!weights.has(k)) weights.set(k, 0.5);
  const canon = ctCluster(weights);
  const map = new Map();
  for(const [k, c0] of map0){
    const rk = canon.get(k) || k; const c = map.get(rk);
    if(!c){ map.set(rk, Object.assign({}, c0, { key: rk })); continue; }
    if(c0.topN > c.topN){ c.topN = c0.topN; c.name = c0.name; }
    for(const f of ['n', 'pen', 'paid', 'dism', 'dflt', 'third', 'second', 'spellings']) c[f] += c0[f];
  }
  const cos = [...map.values()].filter(c => c.n > 0);
  for(const c of cos){
    c.raw = CACP_SHARE * c.pen / c.n;
    c.eb = (CACP_SHARE * c.pen + CT_PRIOR_M * gMean) / (c.n + CT_PRIOR_M);
    c.paidPct = c.paid / c.n; c.dismPct = c.dism / c.n; c.dfltPct = c.dflt / c.n; c.mix = (c.third + c.second) / c.n;
    c.rated = c.n >= CT_MIN_N && gMean > 0;
    c.tier = c.rated ? ctTierOf(c.eb / gMean) : null;
  }
  const rated = cos.filter(c => c.rated).sort((a, b) => b.eb - a.eb);
  rated.forEach((c, i) => { c.rank = i + 1; });
  const byTier = {};
  for(const [t] of CT_CUTS.concat([['D', 0]])) byTier[t] = { companies:0, n:0, bounty:0 };
  let ratedN = 0, ratedBounty = 0;
  for(const c of rated){ const b = byTier[c.tier]; b.companies++; b.n += c.n; b.bounty += CACP_SHARE * c.pen; ratedN += c.n; ratedBounty += CACP_SHARE * c.pen; }
  const cuts = {}; for(const [t, cut] of CT_CUTS) cuts[t] = cut * gMean;
  const byKey = new Map(cos.map(c => [c.key, c]));
  const resolve = k => canon.get(k) || k;   // any of your join keys -> the canonical company key
  return { cos, rated, byTier, gMean, gN, ratedN, ratedBounty, cuts, byKey, resolve };
}

/* ============================== CSV PARSER ============================== */
function parseCSV(text){
  const rows = []; let row = []; let field = ''; let inQuotes = false;
  for(let i=0;i<text.length;i++){
    const c = text[i], next = text[i+1];
    if(inQuotes){
      if(c === '"' && next === '"'){ field+='"'; i++; }
      else if(c === '"'){ inQuotes = false; }
      else field += c;
    } else {
      if(c === '"') inQuotes = true;
      else if(c === ','){ row.push(field); field=''; }
      else if(c === '\n'){ row.push(field); rows.push(row); row=[]; field=''; }
      else if(c === '\r'){ /* skip */ }
      else field += c;
    }
  }
  if(field.length || row.length){ row.push(field); rows.push(row); }
  if(!rows.length) return [];
  const headers = rows[0].map(h => h.trim());
  return rows.slice(1).filter(r => r.some(v => v && v.trim() !== '')).map(r => {
    const obj = {};
    headers.forEach((h,i) => obj[h] = (r[i] !== undefined ? r[i].trim() : ''));
    return obj;
  });
}

const fetchErrors = {}; // tracks which sources failed on the most recent load, for on-screen reporting
const isFileProtocol = (location.protocol === 'file:');

// fetch with a hard timeout so one slow proxy doesn't stall the whole chain
function fetchWithTimeout(url, ms){
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), ms);
  return fetch(url, {cache:'no-store', signal: controller.signal}).finally(() => clearTimeout(t));
}

// Direct fetch is the primary path (works when served over http://localhost — see the
// on-screen warning if opened as file://). Public CORS proxies are last-resort fallbacks only.
async function fetchCSV(gid, label){
  const url = `https://docs.google.com/spreadsheets/d/e/${CFG.pubId}/pub?gid=${gid}&single=true&output=csv`;
  const attempts = [
    {name:'direct', run: () => fetchWithTimeout(url, 9000)},
    {name:'codetabs proxy', run: () => fetchWithTimeout('https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(url), 9000)},
    {name:'corsproxy.io', run: () => fetchWithTimeout('https://corsproxy.io/?url=' + encodeURIComponent(url), 9000)},
    {name:'allorigins', run: () => fetchWithTimeout('https://api.allorigins.win/raw?url=' + encodeURIComponent(url), 9000)}
  ];
  let lastErr = null;
  for(const attempt of attempts){
    try{
      const res = await attempt.run();
      if(!res.ok) throw new Error(attempt.name + ': HTTP ' + res.status);
      const text = await res.text();
      if(!text || text.trim().length === 0) throw new Error(attempt.name + ': empty response');
      // A tab that's valid but genuinely has zero DATA rows (e.g. nothing requested yet) still
      // parses to an empty array here — that's success, not failure. A bad/nonexistent gid
      // already comes back as a non-2xx (caught by res.ok above), so there's nothing left to
      // validate here; treating "0 data rows" as an error used to force a perfectly fine empty
      // tab through the entire slow proxy fallback chain for nothing.
      const rows = parseCSV(text);
      delete fetchErrors[label];
      return rows;
    }catch(e){
      lastErr = (e && e.name === 'AbortError') ? new Error(attempt.name + ': timed out') : e;
    }
  }
  console.warn('CSV fetch failed for', label, '(gid ' + gid + ')', lastErr);
  fetchErrors[label] = lastErr ? lastErr.message : 'unknown error';
  return null;
}

/* ============================== UTIL ============================== */
function parseDate(str){
  if(!str) return null;
  const raw = String(str).trim();
  // A bare ISO date ends in "-07", which the "- #N" suffix strip below used to eat (2026-04-07 read as 3/31).
  const cleaned = /^\d{4}-\d{1,2}-\d{1,2}$/.test(raw) ? raw : raw.replace(/\s*-\s*#?\d+\s*$/,'').trim();
  if(!cleaned) return null;
  // Parse the two formats actually present in this data by hand — M/D/YYYY (year optional,
  // defaults to 2023 for old no-year entries) and ISO YYYY-MM-DD — each optionally followed
  // by a time and AM/PM. Native new Date() parses these leniently on Chrome, but Safari/
  // WebKit is stricter about the comma-separated "date, H:MM:SS AM" hybrid that Google Sheets
  // exports for datetime columns and silently returns Invalid Date there — which zeroed out
  // every requested/paid conversion-date pair on iOS and collapsed the survival model's warp
  // to its no-data fallback (×1.00, then the harsh flat T(age) curve instead of the real
  // time-warped tail). Don't rely on the native parser's cross-browser leniency for formats
  // we already know the shape of.
  const mdy = cleaned.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?:[, T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM|am|pm)?)?/);
  if(mdy){
    let [_, mo, da, yr, hh, mi, ss, ap] = mdy;
    if(!yr) yr = '2023'; // no-year entries line up with each identity's earliest 2023 request batches
    else if(yr.length === 2) yr = '20'+yr;
    hh = hh?+hh:0; mi = mi?+mi:0; ss = ss?+ss:0;
    if(ap){ const isPM = /pm/i.test(ap); if(isPM && hh<12) hh+=12; if(!isPM && hh===12) hh=0; }
    const d = new Date(+yr, +mo-1, +da, hh, mi, ss);
    if(!isNaN(d.getTime())) return d;
  }
  const iso = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[, T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM|am|pm)?)?/);
  if(iso){
    let [_, yr, mo, da, hh, mi, ss, ap] = iso;
    hh = hh?+hh:0; mi = mi?+mi:0; ss = ss?+ss:0;
    if(ap){ const isPM = /pm/i.test(ap); if(isPM && hh<12) hh+=12; if(!isPM && hh===12) hh=0; }
    const d = new Date(+yr, +mo-1, +da, hh, mi, ss);
    if(!isNaN(d.getTime())) return d;
  }
  const d = new Date(cleaned);
  if(!isNaN(d.getTime())) return d;
  return null;
}
function money(n){
  n = Number(n) || 0;
  return '$' + n.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2});
}
function numFrom(v){
  if(v === undefined || v === null) return 0;
  const n = parseFloat(String(v).replace(/[^0-9.\-]/g,''));
  return isNaN(n) ? 0 : n;
}
/* THE PAYOUT RULE (corrected 11/25/2026). Alex receives 25% of the PENALTY NYC imposes — never of the
   late fees — and there is no flat cap: what limits it is the penalty itself. A ticket that is paid
   on its merits carries the normal fine (1st $350 / 2nd $440 / 3rd $600 → $87.50 / $110 / $150); one
   that defaults jumps to the default-judgment penalty (1st $1,000 / 2nd $1,500 / 3rd $2,000 →
   $250 / $375 / $500). Late fees ride on top (e.g. 000922319K: penalty $1,000 + $300 late fees =
   $1,300 paid) and are not shared. The old rule — a flat $250 cap once the amount exceeds $1,000, applied
   to paid_amount — was right only for 1st offenses: it understated every 2nd/3rd-offense default, and
   it valued defaulted rows off the $350 fine instead of the penalty NYC had already imposed.
   Complaints Alex pursues at OATH himself (the Self-Pursue tab) pay 50% of the penalty instead,
   tagged rec._selfPursue by loadAllData. Verified against NYC's own data (jz4z-kudi, 2022-24 idling:
   DEFAULTED penalty_imposed is 1000/1500/2000 on ~99% of tickets) and Alex's Paid log ($375 appears). */
const CACP_SHARE = 0.25;
const SELF_SHARE = 0.5;
const DEFAULT_PENALTY = { 1:1000, 2:1500, 3:2000 };
// The share on a penalty. Callers pass the PENALTY (see penaltyBasis), not paid_amount.
function computePayout(penalty, rec){
  penalty = Number(penalty) || 0;
  if(penalty <= 0) return 0;
  return +(penalty * ((rec && rec._selfPursue) ? SELF_SHARE : CACP_SHARE)).toFixed(2);
}
const STANDARD_PAYOUT = 87.5; // 25% of the standard $350 fine — used only when a requested row has no dollar amount on file yet

/* Repeat-offense fine tiers, detected from the Description column.
   (1st $350, 2nd $440, 3rd $600 — NYC's schedule; confirmed by Alex 11/25/2026.) */
const FINE_BY_OFFENSE = { 1:350, 2:440, 3:600 };
/* Static expected value of ONE ISSUED TICKET, per offense tier, as a penalty (x25% = your share).
   This is the average over ALL tickets NYC issued — including the ones that default and never pay,
   are dismissed, or are still stuck — not just the ones that ended up paid. Tickets that do get paid
   either pay on time (350/440/600) or after defaulting (1000/1500/2000), and about 1 in 4 of them is
   the latter, but a third of 1st-offense tickets never pay at all; the two roughly cancel for 1sts
   and the default penalty wins for 2nds / 3rds.
   Source: NYC OATH jz4z-kudi, DEP idling tickets with violation dates 2022-23 (95,411 / 10,581 /
   18,409 tickets); sum(penalty_imposed where PAID IN FULL) / all tickets = $365.84 / $559.76 / $750.60,
   i.e. $91.46 / $139.94 / $187.65 at 25%. Paid-in-full share was 67% / 76% / 81%.
   Used for OPEN and SCHEDULED rows only, times Q (the share of filings that become tickets at all,
   i.e. aren't disqualified) and, for open rows, T(age). It must NOT be multiplied by the win rate W —
   dismissals and non-payment are already inside it. Backtest on your own filings: late-2022 / early-2023
   cohorts realized $77-83 per filed complaint; this predicts ~$88 (the old on-time x W predicted $78,
   and the "ended up paid" average x W predicted $121, which was far too high).
   Requested / paid-in-full rows are real money, defaulted rows already use the default penalty. */
const EXPECTED_TICKET_PENALTY = { 1:366, 2:560, 3:751 };
function openBasePayout(rec){ return computePayout(EXPECTED_TICKET_PENALTY[rec.offense || 1] || EXPECTED_TICKET_PENALTY[1], rec); }
function isDefaultedRow(rec){ return /DEFAULT/i.test(String(rec.hearingStatus||'')) || /DEFAULT/i.test(String(rec.hearingResult||'')); }
/* The penalty a row's share is computed on:
   - money already collected: the penalty portion of it. paid_amount carries late fees, so cap it at
     penalty_imposed (when NYC's penalty is unknown, at the default penalty for the tier)
   - defaulted, not yet collected: the default-judgment penalty NYC has imposed (the sheet's own
     penalty column can lag, so a sub-$1,000 value on a defaulted row is replaced by the tier's penalty)
   - otherwise: the penalty on the ticket, falling back to the tier's normal fine */
function penaltyBasis(rec){
  const off = rec.offense || 1;
  const pen = Number(rec.penaltyImposed) || 0, paid = Number(rec.paidAmount) || 0, viol = Number(rec.violationAmount) || 0;
  if(paid > 0) return pen > 0 ? Math.min(pen, paid) : Math.min(paid, DEFAULT_PENALTY[off]);
  if(isDefaultedRow(rec)) return pen >= DEFAULT_PENALTY[1] ? pen : DEFAULT_PENALTY[off];
  return pen || viol || FINE_BY_OFFENSE[off];
}
function payoutFor(rec){ return computePayout(penaltyBasis(rec), rec); }
function detectOffense(desc){
  const d = String(desc||'').toLowerCase();
  // matches "3rd offense", "third offense", DEP's standard "3rd or subsequent offense", and the
  // slash form "Possible 3rd/subsequent offense" — but not street names like "3rd Ave" (the only
  // words allowed between are "or"/"/" + "subsequent")
  if(/(3rd|third)(?:(?:[\s,]+or[\s,]+|\s*\/\s*)subsequent)?[\s\-]*offen[cs]e/.test(d)) return 3;
  if(/(2nd|second)(?:(?:[\s,]+or[\s,]+|\s*\/\s*)subsequent)?[\s\-]*offen[cs]e/.test(d)) return 2;
  return 1;
}
/* Offense tier detection, exact-value only. Ranges misfired: defaulted cases carry inflated
   penalty totals that are NOT tier signals. Signals used, strongest first:
   - your own received share (ground truth): $87.50→1st, $110/$112.50→2nd, $150→3rd
   - the base violation amount hitting NYC's exact schedule: $350→1st, $440/$450→2nd, $600→3rd
   - the description text ("2nd offense" etc.) */
const TIER_BY_VIOLATION = { 350:1, 440:2, 450:2, 600:3 };
const TIER_BY_SHARE = { 87.5:1, 110:2, 112.5:2, 150:3, 375:2, 500:3 }; // 375 / 500 = 25% of the 2nd / 3rd-offense DEFAULT penalty ($1,500 / $2,000); 250 is a 1st-offense default
function offenseFor(rec){
  const fromDesc = detectOffense(rec.description);
  const fromShare = TIER_BY_SHARE[rec.paidToMe] || 1;
  const fromAmt = TIER_BY_VIOLATION[rec.violationAmount] || TIER_BY_VIOLATION[rec.paidAmount] || 1;
  return Math.max(fromDesc, fromShare, fromAmt, rec._plateTier || 1);
}

/* ---- Plate-history tier inference (LOCAL data only — no API calls) ----
   Why exact amounts and descriptions undercount 3rds: defaulted cases carry penalty-inflated
   totals that never equal $600, the old flat $250 cap erased the payout signal above $1,000, and the
   description only knows what was typed in the field. The plate's own filing history is the
   real signal. Legal rule (15 RCNY 43-01(5)): a 2nd offense requires one prior FINDING of
   violation (default counts; a paid or requested case implies a finding); the 3-year window
   runs from the first finding's occurrence date; a 3rd needs two priors within that window. */
const PLATE_PLACEHOLDERS = /^(NOPLATES?|NONE|NA|NOTAGS?|UNKNOWN|MISSING|NOPLATEDISPLAYED|X+)$/;
function plateKey(r){
  const p = String(r.licensePlate||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(!p || PLATE_PLACEHOLDERS.test(p)) return null;
  return p + '|' + String(r.licenseState||'').toUpperCase().trim();
}
function isFoundInViolation(rec){
  const result = String(rec.hearingResult||'').toUpperCase();
  const status = String(rec.hearingStatus||'').toUpperCase();
  if(result.includes('NO VIOLATION')) return false;
  return rec._inPaidLog || rec._inReqLog || result.includes('VIOLATION') || result.includes('DEFAULT') ||
         status.includes('DEFAULT') || status.includes('PAID');
}
function applyPlateHistoryTiers(merged){
  const THREE_YEARS = 3 * 365.25 * 86400000;
  const byPlate = new Map();
  for(const r of merged){
    const k = plateKey(r);
    if(!k) continue;
    const inc = incidentDateOf(r);
    if(!inc) continue;
    if(!byPlate.has(k)) byPlate.set(k, []);
    byPlate.get(k).push({ ts: inc.getTime(), found: isFoundInViolation(r), rec: r });
  }
  let upgraded = 0;
  for(const list of byPlate.values()){
    if(list.length < 2) continue;
    list.sort((a,b) => a.ts - b.ts);
    for(let i = 1; i < list.length; i++){
      const cur = list[i];
      const priors = list.slice(0, i).filter(p => p.ts < cur.ts);
      const findings = priors.filter(p => p.found);
      if(!findings.length) continue;
      const first = findings[0].ts;
      const within = priors.filter(p => p.ts >= first && p.ts - first <= THREE_YEARS);
      const tier = within.length >= 2 ? 3 : 2;
      cur.rec._plateTier = tier;
      const newOffense = offenseFor(cur.rec);
      if(newOffense > (cur.rec.offense||1)){ cur.rec.offense = newOffense; cur.rec.payout = payoutFor(cur.rec); upgraded++; }
    }
  }
  if(upgraded) console.log('[offense] plate history upgraded ' + upgraded + ' rows to 2nd/3rd tier');
}
function receivedFor(rec){ return rec._rowType === 'paid' ? (rec.paidToMe || rec.payout || 0) : 0; }

/* "Unknown" means we don't know the company YET — it is not a company and never groups as one. */
function isUnknownCo(norm){ return /^UNKNOWN$/i.test(String(norm||'').trim()); }
/* ---- Block identity from an address (Manhattan-first) ----
   Two forms are handled:
   • Numbered cross-street: "12 W 45th St" → the block of W 45th between the avenues implied
     by the house number (Manhattan's numbered streets run 1–99 between 5th and Madison-ish,
     100s between 5th and 6th, and so on — encoded in AVE_BY_HUNDREDS below).
   • Avenue address: "555 5th Ave" → 5th Ave between the cross-streets implied by the number
     (roughly houseNo/20 + a per-avenue offset; the classic NYC address algorithm).
   Anything that doesn't parse is counted as "unparsed" and reported, never silently dropped. */
// FIXED (was off-by-one): house numbers 0-99 west of 5th are the 5th/6th block, not 5th/Madison —
// Madison is east of 5th and can never bound a WEST-side block. Every entry below was previously
// shifted one avenue too far east; the erroneous 0:['5th','Madison'] row (that's the EAST table's
// row) has been dropped and the rest renumbered to start at 5th/6th. See tests/blocktest.js.
const AVE_BY_HUNDREDS = { 0:['5th','6th'], 1:['6th','7th'], 2:['7th','8th'], 3:['8th','9th'],
  4:['9th','10th'], 5:['10th','11th'], 6:['11th','12th'] };
const AVE_EAST_BY_HUNDREDS = { 0:['5th','Madison'], 1:['Madison','Park'], 2:['Park','Lexington'],
  3:['Lexington','3rd'], 4:['3rd','2nd'], 5:['2nd','1st'], 6:['1st','York'] };
// Full east-to-west avenue order (both tables combined), used for accurate multi-block RANGE
// matching in hotBlockOf below — a hot spot spanning several 100-block segments (e.g. "24th
// between 5th & 7th") needs to match every segment whose two avenues fall inside that range,
// not just segments that happen to touch one of the two named endpoints.
const AVENUE_ORDER = ['12th','11th','10th','9th','8th','7th','6th','5th','madison','park','lexington','3rd','2nd','1st','york'];
function aveIdx(name){ return AVENUE_ORDER.indexOf(String(name||'').toLowerCase()); }
function inAveRange(segFrom, segTo, boundA, boundB){
  const iA = aveIdx(boundA), iB = aveIdx(boundB);
  if(iA < 0 || iB < 0) return false; // bound isn't a grid avenue (e.g. "Vanderbilt") — caller falls back
  const iFrom = aveIdx(segFrom), iTo = aveIdx(segTo);
  if(iFrom < 0 || iTo < 0) return false;
  const lo = Math.min(iA, iB), hi = Math.max(iA, iB);
  return Math.min(iFrom, iTo) >= lo && Math.max(iFrom, iTo) <= hi;
}
/* Real NYC avenue algorithm: drop the last digit of the house number, halve it, then add the
   avenue's offset. 5th Ave and Broadway use range-dependent offsets, so they're functions. */
const AVE_OFFSETS = { '1st':3, '2nd':3, '3rd':10, '6th':-12, '7th':12, '8th':10,
  '9th':13, '10th':14, '11th':15, 'lexington':22, 'madison':26, 'park':35, 'amsterdam':60, 'columbus':60, 'york':4 };
function aveOffset(ave, num){
  if(ave === '5th'){
    if(num <= 200) return 13;
    if(num <= 400) return 16;
    if(num <= 600) return 18;
    if(num <= 775) return 20;
    if(num >= 776 && num <= 1286) return null; // this range uses a different rule; skip rather than guess
    return 20;
  }
  if(ave === 'broadway'){
    if(num <= 754) return null;
    if(num <= 846) return -29;
    if(num <= 953) return -25;
    return -31;
  }
  const v = AVE_OFFSETS[ave];
  return v === undefined ? null : v;
}
function ordinalize(n){
  const v = n % 100;
  if(v >= 11 && v <= 13) return n + 'th';
  return n + ({1:'st',2:'nd',3:'rd'}[n % 10] || 'th');
}
function parseBlock(addr){
  if(!addr) return null;
  const a = String(addr).replace(/\s+/g,' ').trim();
  // avenue form: "555 5TH AVE" / "800 LEXINGTON AVENUE" / "1500 BROADWAY"
  let m = a.match(/^(\d+)\s+(?:E(?:AST)?\.?\s+|W(?:EST)?\.?\s+)?(\d{1,2}(?:ST|ND|RD|TH)|LEXINGTON|MADISON|PARK|BROADWAY|AMSTERDAM|COLUMBUS|YORK|VANDERBILT)(?:\s+(AVE|AVENUE))?\b/i);
  if(m && (m[3] || /^broadway$/i.test(m[2]))){
    const num = +m[1];
    const aveRaw = m[2].toLowerCase();
    const off = aveOffset(aveRaw, num);
    if(off !== null){
      const cross = Math.floor(Math.floor(num/10) / 2) + off; // truncate, per the standard algorithm
      if(cross > 0 && cross < 220){
        const aveName = /broadway/i.test(aveRaw) ? 'Broadway' : aveRaw.replace(/^(\w+?)(st|nd|rd|th)$/i, (x,d,sfx)=>d+sfx);
        const disp = /broadway/i.test(aveRaw) ? 'Broadway' : (aveName.charAt(0).toUpperCase()+aveName.slice(1) + ' Ave');
        return { street: disp, from: ordinalize(cross), to: ordinalize(cross+1), kind:'avenue' };
      }
    }
  }
  // numbered-street form: "12 W 45TH ST" / "230 EAST 22 STREET"
  m = a.match(/^(\d+)\s+(E(?:AST)?|W(?:EST)?)?\.?\s*(\d{1,3})(?:ST|ND|RD|TH)?\s+(ST|STREET)\b/i);
  if(m){
    const num = +m[1], side = (m[2]||'W')[0].toUpperCase(), st = +m[3];
    const table = side === 'E' ? AVE_EAST_BY_HUNDREDS : AVE_BY_HUNDREDS;
    const bounds = table[Math.floor(num/100)];
    if(bounds) return { street: side + ' ' + ordinalize(st) + ' St', from: bounds[0], to: bounds[1], kind:'street' };
  }
  return null;
}
function blockLabel(b){ return b ? `${b.street} between ${b.from} & ${b.to}` : null; }
/* The user's known "Hot Spots" — some are a single numbered-street block, some now span several
   adjacent 100-block segments (matched via inAveRange), and two are named-street groupings in
   Bushwick that parseBlock can't resolve to an avenue pair at all (rawMatch tests the raw
   location string directly, bypassing block-parsing entirely). */
const HOT_BLOCKS = [
  { street:/\b22(ND)? ST\b/i, bounds:['5th','6th'], label:'22nd between 5th & 6th' },
  { street:/\b23(RD)? ST\b/i, bounds:['7th','madison'], label:'23rd between 7th & Madison' },
  { street:/\b24(TH)? ST\b/i, bounds:['5th','7th'], label:'24th between 5th & 7th' },
  { street:/\b33(RD)? ST\b/i, bounds:['5th','6th'], label:'33rd between 5th & 6th' },
  { street:/\b3[5-9](TH)? ST\b/i, bounds:['5th','6th'], label:'35th-39th between 5th & 6th' },
  { street:/\b40(TH)? ST\b/i, bounds:['5th','6th'], label:'40th between 5th & 6th' },
  { street:/\b45(TH)? ST\b/i, bounds:['5th','3rd'], label:'45th between 5th & 3rd' },
  { street:/\b58(TH)? ST\b/i, bounds:['5th','7th'], label:'58th between 5th & 7th' },
  { rawMatch:/\b(?:GARDNER|SCOTT)\s+AVE\b|\b(?:SCHOLES|MESEROLE)\s+ST\b/i, label:'Gardner/Scott/Scholes/Meserole' }
];
function hotBlockOf(b){
  if(!b) return null;
  for(const hb of HOT_BLOCKS){
    if(!hb.street || !hb.street.test(b.street)) continue;
    if(inAveRange(b.from, b.to, hb.bounds[0], hb.bounds[1])) return hb.label;
    // Range match only works when both bounds are real grid avenues. Named cross-streets like
    // "Vanderbilt" aren't in AVENUE_ORDER, so fall back to the old loose substring match for them.
    if(aveIdx(hb.bounds[0]) < 0 || aveIdx(hb.bounds[1]) < 0){
      const lo = String(b.from).toLowerCase(), hi = String(b.to).toLowerCase();
      const want = hb.bounds.map(x=>x.toLowerCase());
      if(want.some(w => lo.includes(w) || hi.includes(w))) return hb.label;
    }
  }
  return null;
}
/* Named-street hot spots that parseBlock can never produce a block for (no avenue-boundary
   concept) — matched directly against the raw location text at merge time. */
function hotBlockRawOf(loc){
  if(!loc) return null;
  for(const hb of HOT_BLOCKS){
    if(hb.rawMatch && hb.rawMatch.test(loc)) return hb.label;
  }
  return null;
}

/* ---- Neighborhood lookup: nearest-centroid match against real NYC neighborhoods ----
   No network call (loadAllData must stay fast and offline-safe — see the removed citywide
   priors lookup in project history), so this is a static table of approximate neighborhood
   centroids rather than a live boundary/geocode service. Good enough to rank "which
   neighborhoods am I filing in most" — not survey-grade, but real geography, not a
   borough/block guess. */
const NYC_NEIGHBORHOODS = [
  ['Battery Park City',40.7115,-74.0161],['Financial District',40.7075,-74.0113],['Tribeca',40.7163,-74.0086],
  ['Chinatown',40.7158,-73.9970],['Two Bridges',40.7115,-73.9950],['Lower East Side',40.7168,-73.9861],
  ['SoHo',40.7233,-74.0030],['Little Italy',40.7191,-73.9973],['Nolita',40.7223,-73.9957],
  ['Greenwich Village',40.7336,-74.0027],['West Village',40.7358,-74.0036],['East Village',40.7265,-73.9815],
  ['Gramercy Park',40.7375,-73.9840],['Kips Bay',40.7420,-73.9790],['Murray Hill',40.7479,-73.9787],
  ['Chelsea',40.7465,-74.0014],['Flatiron District',40.7401,-73.9903],['Union Square',40.7359,-73.9911],
  ['Hell\'s Kitchen',40.7638,-73.9918],['Midtown',40.7549,-73.9840],['Midtown East',40.7550,-73.9707],
  ['Midtown West',40.7614,-73.9885],['Garment District',40.7539,-73.9903],['Theater District',40.7590,-73.9845],
  ['Turtle Bay',40.7527,-73.9679],['Sutton Place',40.7574,-73.9629],['Upper East Side',40.7736,-73.9566],
  ['Upper West Side',40.7870,-73.9754],['Lincoln Square',40.7738,-73.9840],['Yorkville',40.7757,-73.9494],
  ['East Harlem',40.7957,-73.9389],['Harlem',40.8116,-73.9465],['Morningside Heights',40.8081,-73.9619],
  ['Washington Heights',40.8417,-73.9393],['Inwood',40.8677,-73.9212],['Roosevelt Island',40.7614,-73.9497],
  ['Long Island City',40.7447,-73.9485],['Astoria',40.7644,-73.9235],['Sunnyside',40.7433,-73.9196],
  ['Woodside',40.7457,-73.9061],['Jackson Heights',40.7556,-73.8830],['Elmhurst',40.7362,-73.8801],
  ['Corona',40.7449,-73.8648],['Flushing',40.7654,-73.8318],['College Point',40.7893,-73.8407],
  ['Whitestone',40.7965,-73.8154],['Bayside',40.7622,-73.7724],['Forest Hills',40.7196,-73.8448],
  ['Rego Park',40.7258,-73.8613],['Ridgewood',40.7010,-73.9066],['Maspeth',40.7233,-73.9088],
  ['Middle Village',40.7166,-73.8815],['Glendale',40.7013,-73.8790],['Woodhaven',40.6899,-73.8578],
  ['Ozone Park',40.6796,-73.8437],['Jamaica',40.7027,-73.7889],['St. Albans',40.6939,-73.7615],
  ['Bushwick',40.6958,-73.9171],['Williamsburg',40.7081,-73.9571],
  ['Greenpoint',40.7304,-73.9530],['Bedford-Stuyvesant',40.6872,-73.9418],['Bushterminal',40.6519,-74.0134],
  ['Downtown Brooklyn',40.6913,-73.9856],['Brooklyn Heights',40.6960,-73.9936],['DUMBO',40.7033,-73.9887],
  ['Fort Greene',40.6896,-73.9736],['Clinton Hill',40.6889,-73.9639],['Park Slope',40.6710,-73.9814],
  ['Prospect Heights',40.6782,-73.9675],['Crown Heights',40.6694,-73.9422],['Sunset Park',40.6459,-74.0107],
  ['Red Hook',40.6742,-74.0110],['Carroll Gardens',40.6799,-73.9995],['Cobble Hill',40.6875,-73.9968],
  ['Gowanus',40.6738,-73.9930],['Bay Ridge',40.6263,-74.0299],['Bensonhurst',40.6026,-73.9948],
  ['Sheepshead Bay',40.5860,-73.9440],['Coney Island',40.5755,-73.9707],['Flatbush',40.6404,-73.9598],
  ['East New York',40.6660,-73.8827],['Canarsie',40.6394,-73.9020],['Brownsville',40.6634,-73.9096],
  ['Mott Haven',40.8093,-73.9226],['Melrose',40.8256,-73.9106],['Hunts Point',40.8129,-73.8834],
  ['Port Morris',40.8018,-73.9139],['South Bronx',40.8110,-73.9210],['Highbridge',40.8375,-73.9257],
  ['Concourse',40.8290,-73.9218],['Fordham',40.8610,-73.8958],['Riverdale',40.8917,-73.9051],
  ['Throgs Neck',40.8156,-73.8154],['Pelham Bay',40.8508,-73.8262],['St. George',40.6437,-74.0787],
  ['Stapleton',40.6273,-74.0776],['Tottenville',40.5054,-74.2454],['Port Richmond',40.6345,-74.1296]
];
function nearestNeighborhood(lat, lng){
  if(!isFinite(lat) || !isFinite(lng) || (lat===0 && lng===0)) return null;
  // rough NYC-latitude flattening so degrees-of-lng aren't over-weighted vs degrees-of-lat
  let best = null, bestD = Infinity;
  for(const [name, nlat, nlng] of NYC_NEIGHBORHOODS){
    const dy = lat - nlat, dx = (lng - nlng) * 0.76;
    const d = dy*dy + dx*dx;
    if(d < bestD){ bestD = d; best = name; }
  }
  return best;
}

/* The Direct Link column from the master sheet, wherever it lives in the extras. */
function directLinkOf(rec){
  if(!rec._extra) return null;
  for(const k of Object.keys(rec._extra)){
    if(/link|url/i.test(k) && /^https?:\/\//i.test(rec._extra[k])) return rec._extra[k];
  }
  return null;
}
function complaintCell(rec){
  const cn = rec.complaintNumber;
  if(!cn) return '—';
  const link = directLinkOf(rec);
  return link ? `<a href="${esc(link)}" target="_blank" rel="noopener">${esc(cn)}</a>` : esc(cn);
}

/* ---- Survival model: what's an OPEN row actually worth, given its age? ----
   An unresolved complaint from Jan 2023 is not worth $87.50 — it's a zombie. From the user's
   own history: U = ultimate money rate among mature cohorts (incidents ≥ 540 days old), and
   G(a) = fraction of eventual conversions that had happened by age a (incident → request date).
   P(eventually pays | still open at age a) = U·(1−G(a)) / (U·(1−G(a)) + (1−U)).
   Old open rows → P ≈ 0; fresh rows → P ≈ U. Requested rows, actual payments, and rows NYC
   already shows as paid in full are never discounted — that money is real. */
/* ---- Survival model v2: win rate × current-pace aging ----
   The old model punished normal-speed 2025/2026 rows because it learned conversion pace
   from the fast early era and let zombies drag down the base rate. This version separates
   the two questions:
   1) W = win rate among RESOLVED rows only (moneyed ÷ (moneyed + disqualified + dismissed)).
      Unresolved rows don't vote — the ~3,000 unreviewed filings are worth ~W × payout each.
   2) Aging is judged against the CURRENT pace: the typical incident→conversion age among the
      most recent 50 conversions. A row keeps full W-weighted value until that age, then fades
      linearly to $0 by 2× that age. A 2023 zombie is far past 2×; a 2025 row merely waiting
      at today's pace is untouched. */
/* ---- Survival model v3: the grand formula ----
   Every row is valued by WHAT KIND of row it is, not one blanket rule:

   EGT = Σ paid (actual $)                                — money in hand
       + Σ requested (full base)                          — confirmed, in the mail
       + Σ NYC-shows-paid-in-full (full base)             — sitting at NYC, unclaimed
       + Σ defaulted (base × 0.5)                         — finding exists; collection ~coin-flip
       + Σ hearing-scheduled (open base × Q)              — demonstrably moving; no age fade
       + Σ open (open base × Q × T(age))                  — waiting; fades on the tail below
       + Σ disqualified/dismissed (0)

   W  = lifetime win rate among RESOLVED rows (moneyed ÷ (moneyed + dead)). Lifetime on
        purpose: recent cohorts' resolved mix over-represents disqualifications (they resolve
        fast, wins resolve slow), so a "recent W" would be biased LOW.
   T  = the TIME-WARPED conversion tail. G(a) = share of all your historical conversions that
        had happened by age a. warp = current median conversion age ÷ historical median — how
        much slower the pipeline runs now. T(age) = 1 − G(age ÷ warp): a row 300 days old in
        a 2×-slower era is only "150 days along" in historical terms, so it keeps most of its
        value; a 2023 zombie is far past the tail either way and fades to $0. */
const DEFAULT_COLLECTION = 0.5; // fallback only (too few of your own defaults paid to measure) — see defaultCollectionFor()
/* A defaulted ticket is NOT a coin-flip forever. Measured on your own 584 defaults (11/27/2026, Kaplan-Meier on hearing-date →
   paid-date, still-defaulted rows censored): 1.7% had paid by 6 months, 10% by 1y, 32% by 2y, 37% by 2.5y, and then it FLATTENS
   (37.6% at 3.5y). So a default that is 3+ years old and unpaid is worth ~1%, not 50%, while a fresh one is worth ~37%.
   Value = P(eventually pays | still unpaid at this age) = (F∞ − F(age)) / (1 − F(age)). */
const DEFAULT_COLLECT_MIN_EVENTS = 40, DEFAULT_COLLECT_FLOOR = 0.01;
/* Back-test of the open-row base (11/27/2026): your 999 filings from Nov-2022…Oct-2024 (2.1-4 years old, ~all 1st offense) are worth
   $87.1 each once paid + requested + defaults-by-age-curve + scheduled are counted, against the open base's $87.9 (base × Q) — a 0.99
   ratio, so no calibration factor is applied. (With the old flat ×0.5 on defaults it looked 1.12 — that over-valued defaults.) */
let SURV = null;
function median(sortedArr){ return sortedArr.length ? sortedArr[Math.floor(sortedArr.length/2)] : null; }
function buildSurvival(){
  let moneyed = 0, dead = 0, dq = 0, ticketed = 0;
  const conv = []; // {when: conversion ts, age: days from incident}
  for(const r of appData.merged){
    if(r._rowType === 'paid' || r._rowType === 'requested'){
      moneyed++;
      const inc = incidentDateOf(r);
      const c = parseDate(r.requestedDate) || parseDate(r.paidDate);
      if(inc && c && c > inc) conv.push({ when: c.getTime(), age: (c - inc) / 86400000 });
    }
    else if(r._rowType === 'disqualified' || r._rowType === 'dismissed') dead++;
    if(r._rowType === 'disqualified') dq++; else if(r.summons) ticketed++;
  }
  const allAges = conv.map(x=>x.age).sort((a,b)=>a-b);
  const recentAges = conv.slice().sort((a,b)=>b.when-a.when).slice(0,50).map(x=>x.age).sort((a,b)=>a-b);
  const histMed = median(allAges), curMed = median(recentAges);
  SURV = {
    W: (moneyed + dead) >= 30 ? moneyed / (moneyed + dead) : null,
    // Q = share of filings that become a real ticket (are not disqualified), among the ones DEP has
    // reviewed (disqualified + ticketed). Dismissals are NOT taken out here — they're in the NYC expected value.
    Q: (dq + ticketed) >= 100 ? 1 - dq / (dq + ticketed) : 0.94,
    allAges,
    warp: (histMed && curMed) ? Math.max(0.25, curMed / histMed) : 1,
    resolvedN: moneyed + dead,
    dflt: buildDefaultCurve()
  };
  console.log('[survival v3] W =', SURV.W === null ? 'n/a' : (SURV.W*100).toFixed(1)+'%',
    '(' + SURV.resolvedN + ' resolved) · hist median conversion', histMed ? histMed.toFixed(0)+'d' : '—',
    '· current median', curMed ? curMed.toFixed(0)+'d' : '—', '· warp ×' + SURV.warp.toFixed(2));
}
function buildDefaultCurve(){
  const Y = 365.25 * 86400000, now = Date.now(), pts = []; let nEv = 0;
  for(const r of appData.merged){
    const h = parseDate(r.hearingDate); if(!h) continue;
    const c = categorize(r);
    if(c === 'paid' && (r.paidToMe || 0) >= 200){ const p = parseDate(r.paidDate); if(p && p >= h){ pts.push({ t:(p - h) / Y, e:1 }); nEv++; } }   // a paid DEFAULT pays $250+ (1st-offense on-time pays $87.50)
    else if(c === 'defaulted') pts.push({ t:Math.max(0, (now - h) / Y), e:0 });
  }
  if(nEv < DEFAULT_COLLECT_MIN_EVENTS) return null;
  pts.sort((a, b) => a.t - b.t);
  let atRisk = pts.length, S = 1; const curve = [];
  for(let i = 0; i < pts.length;){
    const t = pts[i].t; let d = 0, c = 0, j = i;
    while(j < pts.length && pts[j].t === t){ if(pts[j].e) d++; else c++; j++; }
    if(d) S *= 1 - d / atRisk;
    atRisk -= d + c; curve.push([t, 1 - S]); i = j;
  }
  return { curve, Finf: curve.length ? curve[curve.length - 1][1] : 0, nEv, n: pts.length };
}
function defaultCollectionFor(rec){
  if(!SURV) buildSurvival();
  const D = SURV.dflt; if(!D) return DEFAULT_COLLECTION;
  const h = parseDate(rec.hearingDate), age = h ? Math.max(0, (Date.now() - h.getTime()) / (365.25 * 86400000)) : 0;
  let F = 0; for(const [t, f] of D.curve){ if(t <= age) F = f; else break; }
  return Math.max(DEFAULT_COLLECT_FLOOR, Math.min(D.Finf, (D.Finf - F) / Math.max(1e-6, 1 - F)));
}
function survivalP(ageDays){
  if(!SURV) buildSurvival();
  if(SURV.W === null || SURV.allAges.length < 30){
    return ageDays < 365 ? 0.85 : (ageDays < 720 ? 0.4 : 0.1); // not enough history yet
  }
  const eq = ageDays / SURV.warp; // translate today's age into historical-pace units
  let lo = 0, hi = SURV.allAges.length;
  while(lo < hi){ const mid = (lo+hi)>>1; if(SURV.allAges[mid] <= eq) lo = mid+1; else hi = mid; }
  const T = 1 - lo / SURV.allAges.length; // share of conversions that historically happened AFTER this point
  return SURV.W * T;
}
// Same curve as survivalP, but the raw T(age) (0..1) without the W multiplier — used to SPREAD
// an already-known expected value across future years by when conversion is likely to land
// (see estimatedAnnualIncome), rather than collapsing it to one point-in-time estimate.
function survivalT(ageDays){
  if(!SURV) buildSurvival();
  if(SURV.W === null || SURV.allAges.length < 30) return ageDays < 365 ? 1 : (ageDays < 720 ? 0.55 : 0.15);
  const eq = ageDays / SURV.warp;
  let lo = 0, hi = SURV.allAges.length;
  while(lo < hi){ const mid = (lo+hi)>>1; if(SURV.allAges[mid] <= eq) lo = mid+1; else hi = mid; }
  return 1 - lo / SURV.allAges.length;
}

/* ---- Hearing-outcome classification (Best Single Blocks stats) ---- */
function hearingOutcome(rec){
  const hr = String(rec.hearingResult||'').toUpperCase();
  if(hr.includes('DISMISSED')) return 'dismissed';
  if(hr.includes('NO VIOLATION')) return 'noviolation';
  if(hr.includes('VIOLATION')) return 'violation';
  return null;
}
// User's own read of NYC's status vocabulary: paying the ticket outright (no hearing fought)
// shows up as a hearingStatus containing "ADMIT" (e.g. "ADMIT IN-VIO").
function paidTicketOutright(rec){ return String(rec.hearingStatus||'').toUpperCase().includes('ADMIT'); }
// A paid/requested row whose status or result still shows DEFAULT was collected off a default
// judgment (extra above the base conversion rate), as opposed to a regular hearing resolution.
function wasDefaultJudgment(rec){
  const s = String(rec.hearingStatus||'').toUpperCase(), h = String(rec.hearingResult||'').toUpperCase();
  return s.includes('DEFAULT') || h.includes('DEFAULT');
}

/* Which valuation branch a row falls into — shared by the formula and the breakdown. */
function categorize(rec){
  if(rec._rowType === 'disqualified' || rec._rowType === 'dismissed') return 'dead';
  if(rec._rowType === 'paid') return 'paid';
  if(rec._rowType === 'requested') return 'requested';
  if(isPaidInFull(rec)) return 'pifUnclaimed';
  const s = String(rec.hearingStatus||'').toUpperCase(), h = String(rec.hearingResult||'').toUpperCase();
  if(s.includes('DEFAULT') || h.includes('DEFAULT')) return 'defaulted';
  if(rec.hearingDate) return 'scheduled';
  return 'open';
}

/* ============================== NIGHTLY MODEL FORECAST (data/forecast.json) ==============================
   Written every night by .github/workflows/forecast.yml (model/*.py). Fetched once on load, outside the sheet load path, with a
   timeout; the last good copy is kept in IndexedDB. If it is missing, or more than FC_MAX_AGE_DAYS past its as_of date, the app
   shows a badge and falls back to its own per-row formula (legacyPayoutFor). All $ in the file are my payout share. */
const FC_URL = 'data/forecast.json', FC_MAX_AGE_DAYS = 3, FC_TIMEOUT_MS = 30000;
const FC_YEARLESS_REQUEST_YEAR = 2025;   // Requested-tab dates with no year ('9/17') sit above the 12/2025 rows
let FC = null, fcStatus = 'loading', fcIdx = null, fcSettled = false;

function fcValid(d){ return !!(d && d.schema_version === 1 && d.summary && Array.isArray(d.items) && d.queue); }
function fcSet(data, now){
  if(!fcValid(data)){ FC = null; fcIdx = null; fcStatus = 'missing'; return fcStatus; }
  FC = data;
  fcIdx = { dep: new Map(), depC: new Map(), self: new Map() };
  for(const x of data.items){
    if(/^self/i.test(x.route)){ if(x.complaint) fcIdx.self.set(x.complaint, x); }
    else { if(x.summons) fcIdx.dep.set(x.summons, x); if(x.complaint) fcIdx.depC.set(x.complaint, x); }
  }
  const asOf = parseDate(data.as_of), age = asOf ? Math.floor(((now || new Date()) - asOf) / 86400000) : 999;
  fcStatus = age > FC_MAX_AGE_DAYS ? 'stale' : 'ok';
  return fcStatus;
}
function fcLive(){ return fcStatus === 'ok' ? FC : null; }
// Join: summons number first, complaint number second. Self-pursued rows join the self-pursue route.
function fcItemFor(rec){
  if(!fcLive() || !rec) return null;
  if(rec._selfPursue) return fcIdx.self.get(rec.complaintNumber) || null;
  const s = String(rec.summons || '').trim().toUpperCase();
  return (s && fcIdx.dep.get(s)) || (rec.complaintNumber && fcIdx.depC.get(rec.complaintNumber)) || null;
}
function fcBadgeText(){
  if(fcStatus === 'ok') return '';
  if(fcStatus === 'stale') return 'forecast stale (as of ' + FC.as_of + ') · using the legacy formula';
  if(fcStatus === 'loading') return 'forecast loading…';
  return 'forecast unavailable · using the legacy formula';
}
async function fcLoad(){
  let cached = null;
  try{ cached = await idbGet('forecast'); }catch(e){}
  if(fcValid(cached)){ fcSet(cached); fcRerender(); }
  try{
    const res = await fetchWithTimeout(FC_URL + '?d=' + localDayKey(new Date()), FC_TIMEOUT_MS);
    if(!res.ok) throw new Error('HTTP ' + res.status);
    const d = await res.json();
    if(!fcValid(d)) throw new Error('unrecognised file');
    fcSet(d); idbSet('forecast', d);
  }catch(e){
    console.warn('forecast not loaded:', e && e.message);
    if(!FC) fcStatus = 'missing';
  }
  fcSettled = true;
  fcRerender();
  fcLoadHistory();
}
function fcRerender(){ if(appData.merged.length) renderAll(); else renderForecast(); }

/* ---- DEP payment queue (requests are paid in request-date order) ---- */
function fcRequestDate(s){
  const m = String(s || '').trim().match(/^(\d{1,2})\/(\d{1,2})(?=\s*(-|$))/);
  return m ? new Date(FC_YEARLESS_REQUEST_YEAR, +m[1] - 1, +m[2]) : parseDate(s);
}
/* How fast DEP's line moves: days of requests it gets through per calendar day, measured from the Paid tab over the last year. */
let fcSpeedMemo = { src: null, v: null };
function fcQueueSpeed(){
  if(fcSpeedMemo.src === appData.merged) return fcSpeedMemo.v;
  const P = [];
  for(const r of appData.merged){
    if(!r._inPaidLog) continue;
    const rd = fcRequestDate(r.requestedDate), pd = parseDate(r.paidDate);
    if(rd && pd && pd > rd) P.push([+rd, +pd]);
  }
  const frontierAt = T => {   // newest request date that at least 5 payments had reached by T
    const k = P.filter(x => x[1] <= T).map(x => x[0]).sort((a, b) => b - a);
    return k.length >= 5 ? k[4] : null;
  };
  const now = Date.now(), year = 365 * 86400000, a = frontierAt(now - year), b = frontierAt(now);
  const v = (a && b && b > a) ? Math.min(1.2, Math.max(0.35, (b - a) / year)) : null;
  fcSpeedMemo = { src: appData.merged, v };
  return v;
}
function fcQueueEta(reqDate, now){
  const F = fcLive(); if(!F || !reqDate) return null;
  const q = F.queue, front = parseDate(q.frontier_request_date), lags = q.recent_lags_days || [], med = q.recent_lag_days_median;
  const add = d => new Date(reqDate.getTime() + d * 86400000);
  if(reqDate > front){
    const speed = fcQueueSpeed(), asOf = parseDate(F.as_of);
    if(speed && asOf){
      const at = v => new Date(Math.max(asOf.getTime() + (reqDate - front) / v, reqDate.getTime() + 20 * 86400000));
      return { kind: 'ahead', eta: at(speed), lo: at(speed * 1.15), hi: at(speed * 0.85), overdue: at(speed) < (now || new Date()), speed };
    }
    return { kind: 'ahead', eta: add(med), lo: add(Math.min(...lags)), hi: add(Math.max(...lags)), overdue: add(med) < (now || new Date()) };
  }
  if((front - reqDate) / 86400000 > 30) return { kind: 'skipped' };
  return { kind: 'next' };
}
function fcEtaCell(reqDateStr){
  const e = fcQueueEta(fcRequestDate(reqDateStr));
  if(!e) return '—';
  if(e.kind === 'skipped') return '<span class="est overdue">skipped by DEP: follow up</span>';
  if(e.kind === 'next') return '<span class="est" title="DEP has already paid requests dated after this one by less than 30 days">due any time</span>';
  const range = e.lo.toLocaleDateString() + ' – ' + e.hi.toLocaleDateString();
  return `<span class="est${e.overdue ? ' overdue' : ''}" title="${e.speed ? 'How far this request is behind the ones DEP is paying now, at the speed DEP has been getting through them over the last year.' : 'Request date + the recent DEP queue wait.'}">~${e.eta.toLocaleDateString()}</span><div class="fc-note">${range}</div>`;
}

/* ---- small formatters ---- */
function fcK(n){ const a = Math.abs(n); return (n < 0 ? '-' : '') + '$' + (a >= 1e6 ? (a / 1e6).toFixed(2) + 'M' : a >= 1000 ? Math.round(a / 1000) + 'k' : Math.round(a)); }
function fcD(n){ return '$' + Math.round(n).toLocaleString('en-US'); }
const FC_MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function fcMonthLabel(m){ const x = String(m || '').split('-'); return x.length >= 2 ? FC_MON[+x[1] - 1] + ' ' + x[0] : ''; }
function fcHearingText(x){
  if(!x || !x.expected_hearing_month) return '';
  const r = String(x.hearing_month_range || '').split(' to ');
  return 'Hearing ~' + fcMonthLabel(x.expected_hearing_month) + (r.length === 2 ? ' (' + fcMonthLabel(r[0]) + ' to ' + fcMonthLabel(r[1]) + ')' : '');
}
function fcByYear(F){
  const m = new Map();
  for(const r of F.by_year){ const o = m.get(r.year) || { year: r.year, dep: 0, self: 0, p10: 0, p90: 0 }; o[r.route === 'SELF' ? 'self' : 'dep'] += r.expected; o.p10 += r.p10; o.p90 += r.p90; m.set(r.year, o); }
  return [...m.values()].map(o => Object.assign(o, { total: o.dep + o.self })).sort((a, b) => a.year - b.year);
}
function fcActualByMonth(){
  const m = {};
  for(const r of appData.merged){ if(r._rowType !== 'paid') continue; const d = parseDate(r.paidDate); if(!d) continue; const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); m[k] = (m[k] || 0) + receivedFor(r); }
  return m;
}

/* ---- Money timeline (Stats) ---- */
let fcTimelineMode = 'month';
const FC_TIMELINE_LAST_YEAR = 2030;
function fcTimelineRows(){
  const F = fcLive(); if(!F) return [];
  const act = fcActualByMonth(), nowK = F.as_of.slice(0, 7);
  if(fcTimelineMode === 'year'){
    const ay = {}; for(const [k, v] of Object.entries(act)) ay[k.slice(0, 4)] = (ay[k.slice(0, 4)] || 0) + v;
    const past = Object.keys(ay).filter(y => +y < +nowK.slice(0, 4)).sort().map(y => ({ label: y, dep: 0, self: 0, actual: ay[y] }));
    return past.concat(fcByYear(F).map(o => ({ label: String(o.year), dep: o.dep, self: o.self, p10: o.p10, p90: o.p90, actual: ay[o.year] || 0 })));
  }
  const past = [];
  const base = parseDate(F.as_of);
  for(let i = 24; i >= 1; i--){ const d = new Date(base.getFullYear(), base.getMonth() - i, 1), k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); past.push({ key: k, label: k, dep: 0, self: 0, actual: act[k] || 0 }); }
  return past.concat(F.by_month.filter(r => +r.month.slice(0, 4) <= FC_TIMELINE_LAST_YEAR).map(r => ({ key: r.month, label: r.month, dep: r.dep, self: r.self, p10: r.p10_approx, p90: r.p90_approx, actual: act[r.month] || 0 })));
}
function fcTimelineSVG(rows){
  if(!rows.length) return '';
  const year = fcTimelineMode === 'year';
  const W = 1000, L = 46, R = 8, T = 26, H = 290, B = 46, bw = (W - L - R) / rows.length;
  const max = Math.max(1, ...rows.map(r => Math.max(r.dep + r.self + (year ? r.actual : 0), r.p90 || 0, r.actual || 0))) * 1.06;
  const y = v => T + (H - T - B) * (1 - v / max);
  let g = [0, .25, .5, .75, 1].map(f => `<line x1="${L}" x2="${W - R}" y1="${y(f * max)}" y2="${y(f * max)}" stroke="var(--border)"/><text x="${L - 6}" y="${y(f * max) + 4}" font-size="10.5" text-anchor="end" fill="var(--dim2)">${fcK(f * max)}</text>`).join('');
  const hi = [], lo = [];
  let nowX = null;
  rows.forEach((r, i) => {
    const x = L + i * bw + bw * 0.14, w = bw * 0.72, cx = x + w / 2, fc = r.dep + r.self;
    const tip = `${year ? r.label : fcMonthLabel(r.label)}:${r.actual ? ' received ' + fcD(r.actual) : ''}${r.actual && fc ? ' ·' : ''}${fc ? ' expected ' + fcD(fc) : ''}${r.p90 != null ? ' (range ' + fcD(r.p10) + ' – ' + fcD(r.p90) + ')' : ''}`;
    let base = 0;
    const seg = (v, color) => { if(!v) return ''; const out = `<rect x="${x}" y="${y(base + v)}" width="${w}" height="${y(base) - y(base + v)}" fill="${color}"/>`; base += v; return out; };
    g += `<g><title>${esc(tip)}</title><rect x="${x}" y="${T}" width="${w}" height="${H - T - B}" fill="transparent"/>` + seg(r.actual, 'var(--success)') + seg(r.dep, 'var(--blue)') + seg(r.self, 'var(--orange)') + '</g>';
    if(nowX == null && fc) nowX = L + i * bw;
    if(r.p90 != null && !year){ hi.push(cx + ',' + y(r.p90)); lo.push(cx + ',' + y(r.p10)); }
    if(year || (r.label.slice(5) === '01')) g += `<text x="${cx}" y="${H - B + 17}" font-size="11" fill="var(--dim)" text-anchor="middle">${esc(r.label.slice(0, 4))}</text>`;
    if(year && (fc || r.actual)) g += `<text x="${cx}" y="${y(base) - 6}" font-size="10.5" font-weight="700" fill="var(--text)" text-anchor="middle">${fcK(base)}</text>`;
  });
  if(hi.length > 1) g += `<polyline points="${hi.join(' ')}" fill="none" stroke="var(--dim2)" stroke-dasharray="3 3"/><polyline points="${lo.join(' ')}" fill="none" stroke="var(--dim2)" stroke-dasharray="3 3"/>`;
  if(nowX != null && !year) g += `<line x1="${nowX}" x2="${nowX}" y1="${T - 8}" y2="${y(0)}" stroke="var(--text)" opacity=".35"/><text x="${nowX - 6}" y="${T - 10}" font-size="10.5" fill="var(--dim)" text-anchor="end">received</text><text x="${nowX + 6}" y="${T - 10}" font-size="10.5" fill="var(--dim)">expected</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;" role="img" aria-label="Money received and expected">${g}</svg>`;
}
function renderMoneyTimeline(){
  const el = document.getElementById('fc-timeline'); if(!el) return;
  if(!fcLive()){ el.innerHTML = `<div class="empty">${esc(fcBadgeText())}</div>`; return; }
  const F = fcLive();
  const btn = (m, t) => `<button class="btn ${fcTimelineMode === m ? 'orange' : 'ghost'}" data-fc-mode="${m}">${t}</button>`;
  const later = F.by_month.filter(r => +r.month.slice(0, 4) > FC_TIMELINE_LAST_YEAR).reduce((t, r) => t + r.total, 0);
  el.innerHTML = `<div class="search-row">${btn('month', 'Monthly')}${btn('year', 'Yearly')}<span class="fc-note"><b style="color:var(--success)">■</b> received · <b style="color:var(--blue)">■</b> expected from DEP · <b style="color:var(--orange)">■</b> expected from self-pursue${fcTimelineMode === 'month' ? ' · dashed = 80% range' : ''}</span></div>${fcTimelineSVG(fcTimelineRows())}` +
    (fcTimelineMode === 'month' && later > 500 ? `<p class="note">About ${fcK(later)} more trickles in after ${FC_TIMELINE_LAST_YEAR}.</p>` : '');
}

/* ---- DEP backlog tracker (Stats) ---- */
function renderBacklog(){
  const el = document.getElementById('fc-backlog'); if(!el) return;
  const F = fcLive();
  if(!F){ el.innerHTML = `<div class="empty">${esc(fcBadgeText())}</div>`; return; }
  const back = (F.citywide_insights && F.citywide_insights.back) || [];
  let html = '';
  if(back.length){
    const peak = Math.max(...back.map(r => r.citizen_summonses));
    const rows = back.map((r, i) => {
      const prev = back.slice(Math.max(0, i - 4), i), avg = prev.length ? prev.reduce((s, x) => s + x.citizen_summonses, 0) / prev.length : r.citizen_summonses;
      const frontier = i >= 4 && r.citizen_summonses < 0.75 * avg;
      return Object.assign({}, r, { frontier });
    });
    const first = rows.findIndex(r => r.frontier);
    html += '<div class="fc-sub">Citizen summonses by violation quarter (all filers) · median days violation → hearing</div>' +
      rows.map((r, i) => hbar(r.vq + (first >= 0 && i >= first ? ' ⏳' : ''), r.citizen_summonses, peak, `${r.citizen_summonses.toLocaleString()} · ${Math.round(r.median_days_violation_to_hearing)}d · yours ${r.yours}`, first >= 0 && i >= first ? 'var(--warn)' : 'var(--blue)')).join('') +
      (first >= 0 ? `<p class="note">⏳ From ${esc(rows[first].vq)} on, DEP hasn't finished issuing: counts fall away. That drop-off is DEP's issuing frontier. Short hearing lags there are only the early cases.</p>` : '');
  }
  const pend = F.items.filter(x => /^1 /.test(x.current_stage) && x.expected_hearing_month);
  const byQ = {}, byY = {};
  for(const x of pend){ const y = x.expected_hearing_month.slice(0, 4), k = y + ' Q' + (Math.floor((+x.expected_hearing_month.slice(5) - 1) / 3) + 1); byQ[k] = (byQ[k] || 0) + 1; byY[y] = (byY[y] || 0) + 1; }
  const mx = Math.max(1, ...Object.values(byQ));
  html += `<div class="fc-sub">Your pending complaints by expected hearing quarter</div>` +
    Object.keys(byQ).sort().map(k => hbar(k, byQ[k], mx, byQ[k].toLocaleString(), 'var(--blue)')).join('') +
    `<p class="note">${Object.keys(byY).sort().map(y => byY[y].toLocaleString() + ' in ' + y).join(' · ')}</p>`;
  el.innerHTML = html;
}

/* ---- Forecast vs actual (Stats): each nightly snapshot's prediction for a month against what then arrived ---- */
let fcHistory = [];
async function fcLoadHistory(){
  try{
    const res = await fetchWithTimeout('data/history/index.json?d=' + localDayKey(new Date()), FC_TIMEOUT_MS);
    if(!res.ok) return;
    const names = (await res.json()).filter(n => /^forecast_[\d-]+\.json$/.test(n));
    // weekly sample plus the newest, so this stays a handful of requests as the history grows
    const every = Math.ceil(names.length / 30);
    const pick = names.sort().filter((n, i) => i % every === 0 || i === names.length - 1);
    const got = await Promise.all(pick.map(n => fetchWithTimeout('data/history/' + n, FC_TIMEOUT_MS).then(r => r.ok ? r.json() : null).catch(() => null)));
    fcHistory = got.filter(Boolean);
    renderVsActual();
  }catch(e){ console.warn('forecast history not loaded:', e && e.message); }
}
function fcVsActualRows(history, actual, today){
  const nowK = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0'), months = new Map();
  for(const s of history) for(const r of s.by_month || []){
    if(r.month >= nowK || r.month < s.as_of.slice(0, 7)) continue;            // only months that are over, predicted before they ended
    const o = months.get(r.month) || { month: r.month, actual: actual[r.month] || 0, preds: [] };
    o.preds.push({ as_of: s.as_of, total: r.total }); months.set(r.month, o);
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}
/* Did the trucks we'd call good end up paying? Filings 18+ months old, grouped by truck quality. */
function qualityVsActualHTML(rows, now){
  if(!TQ.q) return '';
  const B = [['Under 0.8', 0, 0.75], ['0.8–1.0', 0.75, 1.05], ['1.1–1.3', 1.05, 1.35], ['1.4 and up', 1.35, 9]].map(([l, lo, hi]) => ({ l, lo, hi, n:0, paid:0, usd:0 }));
  for(const r of rows){
    const d = incidentDateOf(r); if(!d || now - d.getTime() < 540 * 86400000) continue;
    const s = truckQuality(r).score, b = B.find(x => s >= x.lo && s < x.hi), cat = categorize(r);
    b.n++; b.usd += calReceivedFor(r); if(cat === 'paid' || cat === 'requested' || cat === 'pifUnclaimed') b.paid++;
  }
  const have = B.filter(b => b.n);
  if(!have.length) return '';
  const maxUsd = Math.max(1, ...have.map(b => b.usd / b.n));
  const bar = (pct, color, text) => `<div class="fva-bar"><div><i style="width:${pct}%; background:${color};"></i></div><b>${text}</b></div>`;
  return `<div class="fc-sub">Do better trucks actually pay more? <span class="fc-note">(your filings from 18+ months ago)</span></div>
    <div class="table-wrap"><table class="fc-table" id="fc-quality"><thead><tr><th>Truck quality</th><th>Filings</th><th style="width:34%">Paid so far</th><th style="width:34%">Collected per filing</th></tr></thead><tbody>` +
    have.map(b => `<tr><td>${b.l}</td><td>${b.n.toLocaleString()}</td><td>${bar(100 * b.paid / b.n, 'var(--success)', (100 * b.paid / b.n).toFixed(0) + '%')}</td><td>${bar(100 * (b.usd / b.n) / maxUsd, 'var(--orange2)', money(b.usd / b.n))}</td></tr>`).join('') +
    `</tbody></table></div><p class="note">Company pay rates include some of these same tickets, so this flatters the score a little.</p>`;
}
/* How the nightly grand total has moved: every saved run, with its 80% range. */
function fcDriftSVG(history, F){
  const by = new Map();
  for(const s of history.concat(F ? [F] : [])){ const m = s.summary; if(s.as_of && m && m.expected_total) by.set(s.as_of, { d: s.as_of, t: m.expected_total + (m.received_to_date || 0), lo: m.p10 + (m.received_to_date || 0), hi: m.p90 + (m.received_to_date || 0) }); }
  const rows = [...by.values()].sort((a, b) => a.d.localeCompare(b.d));
  if(rows.length < 2) return '';
  const W = 1000, H = 230, L = 52, R = 56, T = 16, B = 30;
  const t0 = +parseDate(rows[0].d), t1 = +parseDate(rows[rows.length - 1].d);
  let min = Math.min(...rows.map(r => r.lo)), max = Math.max(...rows.map(r => r.hi)); const pad = (max - min) * 0.12 || 1; min -= pad; max += pad;
  const x = r => L + (W - L - R) * (t1 > t0 ? (parseDate(r.d) - t0) / (t1 - t0) : .5), y = v => T + (H - T - B) * (1 - (v - min) / (max - min));
  const P = k => rows.map(r => x(r).toFixed(1) + ',' + y(r[k]).toFixed(1));
  let g = [0, .5, 1].map(f => { const v = min + f * (max - min); return `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--border)"/><text x="${L - 7}" y="${y(v) + 4}" font-size="11" text-anchor="end" fill="var(--dim2)">${fcK(v)}</text>`; }).join('');
  g += `<polygon points="${P('hi').join(' ')} ${P('lo').reverse().join(' ')}" fill="var(--orange)" opacity=".14"/><polyline points="${P('t').join(' ')}" fill="none" stroke="var(--orange2)" stroke-width="2.5" stroke-linejoin="round"/>`;
  rows.forEach(r => { g += `<circle cx="${x(r)}" cy="${y(r.t)}" r="4" fill="var(--orange2)" stroke="var(--panel)" stroke-width="1.5"><title>${esc(r.d)}: ${fcD(r.t)} (range ${fcD(r.lo)} – ${fcD(r.hi)})</title></circle>`; });
  const lab = d => { const p = d.split('-'); return FC_MON[+p[1] - 1] + ' ' + (+p[2]); };
  const last = rows[rows.length - 1];
  g += `<text x="${L}" y="${H - 8}" font-size="11" fill="var(--dim)">${lab(rows[0].d)}</text><text x="${W - R}" y="${H - 8}" font-size="11" text-anchor="end" fill="var(--dim)">${lab(last.d)}</text><text x="${x(last) + 8}" y="${y(last.t) + 4}" font-size="12" font-weight="700" fill="var(--text)">${fcK(last.t)}</text>`;
  return `<div class="fc-sub">The grand total forecast, night by night <span class="fc-note">(shaded = 80% range)</span></div><svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;" role="img" aria-label="Forecast grand total over time">${g}</svg>`;
}
/* This month so far against what the first run of the month expected for it. */
function fcThisMonthHTML(history, actual, F, today){
  if(!F) return '';
  const k = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0');
  const first = history.concat([F]).filter(s => (s.as_of || '').slice(0, 7) === k).sort((a, b) => a.as_of.localeCompare(b.as_of))[0];
  const row = first && (first.by_month || []).find(r => r.month === k);
  if(!row) return '';
  const got = actual[k] || 0, max = Math.max(got, row.total, 1);
  const line = (label, v, color) => `<div class="hb"><div class="hb-label">${label}</div><div class="hb-track"><div class="hb-fill" style="width:${Math.max(1.5, v / max * 100)}%; background:${color};"></div></div><div class="hb-val">${fcD(v)}</div></div>`;
  return `<div class="fc-sub">${FC_MON[today.getMonth()]}: predicted vs. received so far</div>` + line('Predicted ' + FC_MON[+first.as_of.slice(5, 7) - 1] + ' ' + (+first.as_of.slice(8, 10)), row.total, 'var(--blue)') + line('Received', got, 'var(--success)');
}
function renderVsActual(){
  const host = document.getElementById('fc-vsactual'); if(!host) return;
  const F = fcLive(), actual = fcActualByMonth();
  host.innerHTML = fcDriftSVG(fcHistory, F) + fcThisMonthHTML(fcHistory, actual, F, new Date()) + '<div></div>' + qualityVsActualHTML(appData.merged || [], Date.now());
  const el = [...host.children].find(c => c.tagName === 'DIV' && !c.className && !c.innerHTML);
  const rows = fcVsActualRows(fcHistory, actual, new Date());
  if(!rows.length){ el.innerHTML = `<p class="note">Month-by-month scoring starts once a month the model predicted has fully ended. ${fcHistory.length} nightly run${fcHistory.length === 1 ? '' : 's'} saved so far.</p>`; return; }
  el.innerHTML = '<div class="fc-sub">Finished months</div><div class="table-wrap"><table class="fc-table"><thead><tr><th>Month</th><th>Actually received</th><th>First prediction</th><th>Latest prediction</th></tr></thead><tbody>' +
    rows.map(r => { const a = r.preds.slice().sort((x, y) => x.as_of.localeCompare(y.as_of)), f = a[0], l = a[a.length - 1]; return `<tr><td>${fcMonthLabel(r.month)}</td><td>${fcD(r.actual)}</td><td>${fcD(f.total)} <span class="fc-note">(${esc(f.as_of)})</span></td><td>${fcD(l.total)} <span class="fc-note">(${esc(l.as_of)})</span></td></tr>`; }).join('') + '</tbody></table></div>';
}

/* ---- Offense tier audit (Company Tiers tab) ---- */
let fcAuditIssue = '', fcAuditQ = '';
const FC_AUDIT_SHOW = 200;
function fcAuditRows(){ const F = fcLive(); return F ? F.tiers_audit.filter(x => x.issue !== 'other') : []; }
function renderTierAudit(){
  const el = document.getElementById('fc-audit'); if(!el) return;
  if(!fcLive()){ el.innerHTML = `<h2>Offense Tier Audit</h2><div class="empty">${esc(fcBadgeText())}</div>`; return; }
  const all = fcAuditRows(), counts = {}; for(const x of all) counts[x.issue] = (counts[x.issue] || 0) + 1;
  const f2 = all.filter(x => x.state === 'complaint_pending' && x.flag_level === 2 && x.true_level >= 3).length;
  const f1 = all.filter(x => x.state === 'complaint_pending' && x.flag_level === 1 && x.true_level > 1).length;
  const q = fcAuditQ.toLowerCase();
  const rows = all.filter(x => (!fcAuditIssue || x.issue === fcAuditIssue) && (!q || [x.company, x.summons, x.complaint, x.plate].join(' ').toLowerCase().includes(q)));
  const stateTxt = s => String(s || '').replace(/_/g, ' ');
  el.innerHTML = `<h2>Offense Tier Audit <span class="tag">${all.length.toLocaleString()} items</span></h2>
    <p class="desc">Counted by plate and state against citywide data, and only earlier tickets that were already decided on the day you filmed. Pending complaints: <b>${f2.toLocaleString()}</b> flagged 2nd but really 3rd+, <b>${f1.toLocaleString()}</b> repeats with no flag (DEP rarely escalates these on its own).</p>
    <div class="search-row"><select id="fc-audit-issue"><option value="">All issues (${all.length.toLocaleString()})</option>${Object.keys(counts).sort().map(k => `<option value="${esc(k)}"${k === fcAuditIssue ? ' selected' : ''}>${esc(k)} (${counts[k].toLocaleString()})</option>`).join('')}</select>
      <input type="search" id="fc-audit-q" placeholder="Company, plate, summons, complaint…" value="${esc(fcAuditQ)}"></div>
    <div class="table-wrap"><table id="fc-audit-table"><thead><tr><th>Issue</th><th>Complaint #</th><th>Summons #</th><th>Company</th><th>Plate</th><th>Stage</th><th>Flagged</th><th>True</th><th>Charged</th><th>Priors</th></tr></thead><tbody>${rows.slice(0, FC_AUDIT_SHOW).map(x => `<tr><td>${esc(x.issue)}</td><td>${esc(x.complaint)}</td><td>${summonsLink(x.summons, '—')}</td><td>${esc(x.company)}</td><td>${esc(x.plate)}</td><td>${esc(stateTxt(x.state))}</td><td>${x.flag_level}</td><td>${x.true_level}</td><td>${x.charged_level == null ? '—' : x.charged_level}</td><td>${x.priors_eligible}</td></tr>`).join('') || '<tr><td colspan="10" class="empty">No matches.</td></tr>'}</tbody></table></div>
    ${rows.length > FC_AUDIT_SHOW ? `<p class="note">Showing ${FC_AUDIT_SHOW} of ${rows.length.toLocaleString()}. Narrow with the search or issue filter.</p>` : ''}`;
}

/* ---- Forecast panel (bottom of Company Tiers) ---- */
function forecastChartSVG(rows){
  const W = 640, H = 240, L = 46, R = 12, T = 14, B = 30, maxV = Math.max(1, ...rows.map(r => r.p90)) * 1.08, band = (W - L - R) / rows.length;
  const y = v => T + (H - T - B) * (1 - v / maxV);
  let g = [0, .25, .5, .75, 1].map(f => `<line x1="${L}" x2="${W - R}" y1="${y(f * maxV)}" y2="${y(f * maxV)}" stroke="var(--border)"/><text x="${L - 6}" y="${y(f * maxV) + 4}" text-anchor="end" font-size="10" fill="var(--dim2)">${fcK(f * maxV)}</text>`).join('');
  rows.forEach((r, i) => { const cx = L + band * (i + .5); g += `<line x1="${cx}" x2="${cx}" y1="${y(r.p90)}" y2="${y(r.p10)}" stroke="var(--blue)" stroke-width="3" stroke-linecap="round" opacity=".45"/><circle cx="${cx}" cy="${y(r.total)}" r="6" fill="var(--orange2)" stroke="var(--panel)" stroke-width="2"><title>${r.year}: expected ${fcD(r.total)}, range ${fcD(r.p10)} – ${fcD(r.p90)}</title></circle><text x="${cx}" y="${y(r.total) - 11}" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--text)">${fcK(r.total)}</text><text x="${cx}" y="${H - 10}" text-anchor="middle" font-size="11" fill="var(--dim)">${r.year}</text>`; });
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%; max-width:760px; height:auto; display:block;" role="img" aria-label="Expected cash by year">${g}</svg>`;
}
function renderForecast(){
  const el = document.getElementById('forecast-panel');
  if(el){
    const F = fcLive();
    if(!F) el.innerHTML = `<h2>Forecast</h2><div class="empty">${esc(fcBadgeText())}</div>`;
    else {
      const S = F.summary, q = F.queue;
      const card = (l, v, sub) => `<div class="fc-card"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${sub}</div></div>`;
      el.innerHTML = `<h2>Forecast <span class="tag">as of ${esc(F.as_of)} · updated nightly</span></h2>
        <p class="desc">A simulation model of every complaint and summons you already have (stage by stage, with the DEP queue). Not a guarantee. All dollars are your share.</p>
        <div class="fc-grid">
          ${card('Still to come', '<span style="color:var(--blue2)">' + fcD(S.expected_total) + '</span>', '80% range ' + fcD(S.p10) + ' – ' + fcD(S.p90))}
          ${card('Received to date', '<span style="color:var(--success)">' + fcD(S.received_to_date) + '</span>', 'from the Paid tab')}
          ${card('Total', '<span style="color:var(--orange2)">' + fcD(S.expected_total + S.received_to_date) + '</span>', 'range ' + fcD(S.p10 + S.received_to_date) + ' – ' + fcD(S.p90 + S.received_to_date))}
          ${card('By route', fcK(S.dep) + ' + ' + fcK(S.self_pursue), 'DEP (25%) + self-pursue (50%)')}
          ${card('DEP queue', fcMonthLabel(q.frontier_request_date) , 'paid through requests dated ' + esc(q.frontier_request_date) + ' · typical wait ' + Math.round(q.recent_lag_days_median) + ' days')}
        </div>
        <div class="fc-sub">Expected cash by year · dot = expected, whisker = 80% range (routes summed)</div>
        ${forecastChartSVG(fcByYear(F))}
        <div class="fc-sub">Where it sits</div>
        <div class="table-wrap"><table class="fc-table"><thead><tr><th>Stage</th><th>Items</th><th>Expected</th></tr></thead><tbody>${F.by_stage.slice().sort((a, b) => a.stage.localeCompare(b.stage)).map(r => `<tr><td>${esc(r.stage)}</td><td>${r.items.toLocaleString()}</td><td>${fcD(r.expected)}</td></tr>`).join('')}</tbody></table></div>`;
    }
  }
  renderTierAudit(); renderMoneyTimeline(); renderBacklog(); renderVsActual();
}
function fcWire(){
  document.addEventListener('click', e => {
    const m = e.target.closest && e.target.closest('[data-fc-mode]');
    if(m){ fcTimelineMode = m.dataset.fcMode; renderMoneyTimeline(); return; }
  });
  document.addEventListener('change', e => { if(e.target.id === 'fc-audit-issue'){ fcAuditIssue = e.target.value; renderTierAudit(); } });
  document.addEventListener('input', e => {
    if(e.target.id !== 'fc-audit-q') return;
    fcAuditQ = e.target.value; renderTierAudit();
    const i = document.getElementById('fc-audit-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length);
  });
}

/* Expected payout for a record. Money already received / requested / paid by the respondent per the live logs stays at face
   value; everything unresolved takes the nightly model's expected value. A row the model doesn't list is worth $0 to it (closed:
   city agency, voided, not pursued) unless it was filed after the run, in which case the legacy formula stands in. */
function expectedPayoutFor(rec){
  const F = fcLive();
  if(F){
    const cat = categorize(rec);
    if(cat === 'defaulted' || cat === 'scheduled' || cat === 'open'){
      const x = fcItemFor(rec);
      if(x) return x.expected_payout;
      const sub = parseDate(rec.dateSubmitted);
      if(!(sub && sub > parseDate(F.as_of))) return 0;
    }
  }
  return legacyPayoutFor(rec);
}
/* The app's own per-row formula (the "grand formula"): the fallback when the model file is missing or stale. */
function legacyPayoutFor(rec){
  const cat = categorize(rec);
  if(cat === 'dead') return 0;
  if(cat === 'paid') return rec.paidToMe || rec.payout || payoutFor(rec);
  const base = (cat === 'open' || cat === 'scheduled') ? openBasePayout(rec) : payoutFor(rec);
  if(cat === 'requested' || cat === 'pifUnclaimed') return base;
  if(cat === 'defaulted') return base * defaultCollectionFor(rec);
  // Build the survival model first, like the open branch below does: reading SURV while it's null
  // silently used the 0.85 fallback for any scheduled row evaluated before the first open row, so
  // the total depended on row order right after SURV was reset (a ~$2 wobble on ~$580k).
  if(cat === 'scheduled'){ if(!SURV) buildSurvival(); return base * SURV.Q; }
  const inc = incidentDateOf(rec);
  const age = inc ? (Date.now() - inc.getTime()) / 86400000 : 9999;
  if(!SURV) buildSurvival();
  return base * SURV.Q * survivalT(age);
}

/* Console-auditable breakdown of the Estimated Grand Total. */
function egtBreakdown(){
  const cats = { paid:{n:0,ev:0}, requested:{n:0,ev:0}, pifUnclaimed:{n:0,ev:0}, defaulted:{n:0,ev:0}, scheduled:{n:0,ev:0}, open:{n:0,ev:0}, dead:{n:0,ev:0} };
  for(const r of appData.merged){
    const c = cats[categorize(r)];
    c.n++; c.ev += expectedPayoutFor(r);
  }
  return cats;
}
// Human-readable version of egtBreakdown(), shared by the desktop hover tooltip and the
// mobile tap-to-alert fallback (native title="" tooltips don't fire on iOS Safari touch).
function egtBreakdownText(){
  if(!SURV) buildSurvival();
  const b = egtBreakdown();
  const L = {paid:'Paid', requested:'Requested', pifUnclaimed:'PIF unclaimed', defaulted:'Defaulted ×age-curve', scheduled:'Scheduled ×Q', open:'Open ×Q×T'};
  const lines = Object.keys(L).map(k => L[k] + ': ' + b[k].n + ' rows = ' + money(b[k].ev));
  const survLine = 'Q=' + (SURV.Q*100).toFixed(1) + '% · W=' + (SURV.W==null?'n/a':(SURV.W*100).toFixed(1)+'%') + ' · warp=×' + SURV.warp.toFixed(2) + ' · resolved=' + SURV.resolvedN + (SURV.dflt ? ' · default pays eventually ' + (SURV.dflt.Finf*100).toFixed(0) + '% (n=' + SURV.dflt.n + ')' : '');
  const F = fcLive();
  const fcLine = F ? 'Unresolved rows use the nightly model of ' + F.as_of + ' (still to come ' + fcD(F.summary.expected_total) + ')' : fcBadgeText();
  return lines.join(' · ') + '\n' + survLine + '\n' + fcLine;
}
/* Incident-time basis: the From clip timestamp is when the violation actually HAPPENED.
   All calendar/stats date math uses this, falling back to submission date for old rows. */
function incidentDateOf(rec){ return parseDate(rec.clipFrom) || parseDate(rec.dateSubmitted); }
// Looser match used by the general New Money list (kept as-is from the old app).
function isPaidInFull(rec){
  const s = (rec.hearingStatus||'').toUpperCase();
  return s.includes('PAID IN FULL') || s.includes('PAID');
}
// Stricter exact match used ONLY by Export for Email — the old app intentionally
// filtered that feature on hearingStatus === 'paid in full' exactly. Preserved as-is.
function isPaidInFullExact(rec){
  return (rec.hearingStatus||'').trim().toLowerCase() === 'paid in full';
}
function debounce(fn, ms){ let t; return (...a)=>{ clearTimeout(t); t=setTimeout(()=>fn(...a), ms); }; }
function normalizeDS(s){ return (s||'').toUpperCase().replace(/[^A-Z]/g,''); }
function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function fmtDateMDY(d){ return `${d.getMonth()+1}/${d.getDate()}/${d.getFullYear()}`; } // M/D/YYYY, not zero-padded

/* ============================== DATA MODEL ============================== */
let appData = { merged: [], lastRefresh: null, changeLog: [], lastDiffCount: 0 };

// DATASET_LABELS is an internal matching identifier — it MUST stay "MBT" because rec.dataset
// gets set to this value and is compared (via normalizeDS) against the actual "Dataset" column
// text in the Requested/Paid sheets, which will always literally say "MBT". Renaming it here
// would silently break every Requested/Paid match for that identity. DATASET_DISPLAY is the
// cosmetic-only label actually shown to the user — this is the one to rename.
const DATASET_LABELS = { atnyc:'AT NYC', at:'AT', mbt:'MBT' };
const DATASET_DISPLAY = { atnyc:'AT NYC', at:'AT', mbt:'Alt' };
const DATASET_KEYS = { ATNYC:'atnyc', AT:'at', MBT:'mbt' }; // normalizeDS(label) -> config key

// Shared dataset-badge markup — CSS class comes from the internal matching value (so styling
// stays tied to the real identity), but the shown text is always the cosmetic DISPLAY label.
function datasetBadge(dsValue){
  const key = Object.keys(DATASET_LABELS).find(k => normalizeDS(DATASET_LABELS[k]) === normalizeDS(dsValue));
  const shown = key ? DATASET_DISPLAY[key] : dsValue;
  return `<span class="badge dataset-${normalizeDS(dsValue).toLowerCase()}">${esc(shown)}</span>`;
}

function fieldPick(row, ...keys){
  for(const k of keys){
    for(const rk of Object.keys(row)){
      if(rk.toLowerCase().replace(/[^a-z0-9]/g,'') === k.toLowerCase().replace(/[^a-z0-9]/g,'')){
        if(row[rk]) return row[rk];
      }
    }
  }
  return '';
}

/* Raw-header keys already surfaced by the named columns below — everything else in the
   master sheets (Direct Link, Code, Borough, School or Park, ID, whatever gets added later)
   is captured per-row into _extra and shown dynamically in the expanded view. */
const CONSUMED_KEYS = new Set(['complaintnumber','companyname','status','datesubmitted','summonsnumber','hearingdate',
  'licenseplate','licensestate','description','hearingstatus','hearingresult','compliancestatus','paidamount',
  'totalviolationamount','penaltyimposed','additionalpenalty','updatedat','from','to','latitude','longitude','balancedue']);
function normKey(k){ return k.toLowerCase().replace(/[^a-z0-9]/g,''); }

function normalizeMasterRow(row, datasetKey){
  const company = fieldPick(row,'Company Name') || 'Unknown';
  const description = fieldPick(row,'Description');
  const _extra = {};
  for(const rk of Object.keys(row)){
    if(!CONSUMED_KEYS.has(normKey(rk)) && row[rk]) _extra[rk.trim()] = row[rk];
  }
  return {
    dataset: DATASET_LABELS[datasetKey],
    summons: fieldPick(row,'Summons Number','Summons #','SummonsNumber'),
    complaintNumber: fieldPick(row,'Complaint Number'),
    company: company,
    companyNorm: normalizeCompanyName(company),
    location: fieldPick(row,'Place of Occurrence','Company Address','Location'),
    dateSubmitted: fieldPick(row,'Date Submitted'),
    hearingDate: fieldPick(row,'Hearing Date'),
    licensePlate: fieldPick(row,'License Plate'),
    licenseState: fieldPick(row,'License State'),
    description: description,
    offense: detectOffense(description),
    hearingStatus: fieldPick(row,'hearing_status','Hearing Status') || fieldPick(row,'Status'),
    hearingResult: fieldPick(row,'hearing_result','Hearing Result'),
    complianceStatus: fieldPick(row,'compliance_status','Compliance Status'),
    paidAmount: numFrom(fieldPick(row,'paid_amount','Paid Amount')),
    balanceDue: numFrom(fieldPick(row,'balance_due','Balance Due')),
    violationAmount: numFrom(fieldPick(row,'total_violation_amount','Total Violation Amount')),
    penaltyImposed: numFrom(fieldPick(row,'penalty_imposed','Penalty Imposed')),
    additionalPenalty: numFrom(fieldPick(row,'additional_penalty','Additional Penalty')),
    updatedAt: fieldPick(row,'updated_at','Updated At'),
    clipFrom: fieldPick(row,'From'),
    clipTo: fieldPick(row,'To'),
    latitude: fieldPick(row,'Latitude'),
    longitude: fieldPick(row,'Longitude'),
    status: fieldPick(row,'Status'),
    disqualReason: '',
    _extra: _extra,
    _rowType: 'none'
  };
}

/* Exact status logic reconstructed from the original app, in priority order.
   Real priority: dismissed > disqualified > submitted (blocks paid/requested) > paid > requested. */
function classifyRow(rec){
  let tag = null;
  // 1. Status literally says "Submitted"
  if((rec.status||'').trim().toLowerCase() === 'submitted') tag = 'submitted';
  // 2/3. Paid/Requested log matches — blocked if already tagged submitted
  if(rec._inPaidLog && tag !== 'submitted') tag = 'paid';
  else if(rec._inReqLog && tag !== 'submitted' && tag !== 'paid') tag = 'requested';
  // 4. Hearing Result contains "dismissed" — overrides everything above
  if(((rec.hearingResult||'').toLowerCase()).includes('dismissed')){
    tag = 'dismissed';
    if(!rec.disqualReason) rec.disqualReason = 'Dismissed';
  }
  // 5. Else Status contains "disqualified" — also overrides paid/requested/submitted
  else if(((rec.status||'').toLowerCase()).includes('disqualified')){
    tag = 'disqualified';
    if(!rec.disqualReason) rec.disqualReason = 'Disqualified (reason not specified)';
  }
  // 6. "Citizen to Pursue" that isn't one of the cases on the Self-Pursue tab is dead: DEP won't write it and Alex isn't going to
  //    (Alex, 12/17/2026). `_spLoaded` guards it, so a failed Self-Pursue fetch can't disqualify the cases that ARE being pursued.
  else if((rec.status||'').trim().toLowerCase() === 'citizen to pursue' && rec._spLoaded && !rec._selfPursue && !rec.summons){
    tag = 'disqualified';
    if(!rec.disqualReason) rec.disqualReason = 'Citizen to Pursue - not pursued';
  }
  rec._rowType = tag || 'none';
}

async function loadAllData(silent){
  if(!silent) setStatus('Fetching latest data…', true);
  for(const k of Object.keys(fetchErrors)) delete fetchErrors[k];
  const [atnycRows, atRows, mbtRows, reqRows, paidRows, disqRows, spRows] = await Promise.all([
    fetchCSV(CFG.gids.atnyc,'ATNYC'), fetchCSV(CFG.gids.at,'AT'), fetchCSV(CFG.gids.mbt,'MBT'),
    fetchCSV(CFG.gids.requested,'Requested'), fetchCSV(CFG.gids.paid,'Paid'),
    fetchCSV(CFG.gids.disqreasons,'DisqReasons'),
    CFG.gids.selfpursue ? fetchCSV(CFG.gids.selfpursue,'SelfPursue') : Promise.resolve(null)
  ]);
  // Self-Pursue: a failed sheet fetch (null) keeps the last cached rows instead of blanking the tab.
  const spPrev = appData.sp || {};
  const spNext = { sheet: spRows || spPrev.sheet || [], oath: spPrev.oath || {}, lastOath: spPrev.lastOath || null, oathError: spPrev.oathError || null };
  // Complaints Alex pursues himself get the 50% share everywhere (see computePayout). Keyed by
  // complaint number — the self-served summons isn't on the master sheets.
  const spCases = spParseSheet(spNext.sheet), spByComplaint = new Map(spCases.filter(c => c.complaint).map(c => [c.complaint, c]));
  const selfPursueComplaints = { has: k => spByComplaint.has(k) };
  // Complaint Number -> specific disqualification reason. Joined by COMPLAINT number:
  // disqualified complaints never get a real summons, so there's nothing else to join on.
  const disqMap = {};
  for(const r of (disqRows||[])){
    const cn = fieldPick(r,'Complaint Number');
    const reason = fieldPick(r,'Disqualification Reason');
    if(cn && reason) disqMap[cn] = reason;
  }
  console.log('[debug] rows fetched — ATNYC:', atnycRows&&atnycRows.length, 'AT:', atRows&&atRows.length, 'MBT:', mbtRows&&mbtRows.length, 'Requested:', reqRows&&reqRows.length, 'Paid:', paidRows&&paidRows.length);

  const masterSets = { atnyc: atnycRows, at: atRows, mbt: mbtRows };
  // "Payment Request Email" is the actual date-requested column in the Requested tab
  // (a repurposed column that was never renamed) — do not look for "Payment Requested".
  const requested = (reqRows||[]).map(r => ({
    summons: fieldPick(r,'Summons Number','Summons #'),
    requestedDate: fieldPick(r,'Payment Request Email','Payment Requested','Payment Request Date','Payment Request'),
    dataset: fieldPick(r,'Dataset')
  }));
  const paid = (paidRows||[]).map(r => ({
    summons: fieldPick(r,'Summons Number','Summons #'),
    paidToMe: numFrom(fieldPick(r,'Paid To Me')),
    paidDate: fieldPick(r,'Payment Received','Payment Received Date'),
    dataset: fieldPick(r,'Dataset')
  }));

  // index the logs once: "summons|DATASET" (and "summons|" for entries with no dataset label)
  const reqIdx = new Map(), paidIdx = new Map();
  for(const r of requested) reqIdx.set(r.summons + '|' + (r.dataset ? normalizeDS(r.dataset) : ''), r);
  for(const p of paid) paidIdx.set(p.summons + '|' + (p.dataset ? normalizeDS(p.dataset) : ''), p);

  let merged = [];
  for(const key of Object.keys(masterSets)){
    const rows = masterSets[key];
    if(!rows) continue;
    const label = DATASET_LABELS[key];
    for(const raw of rows){
      const rec = normalizeMasterRow(raw, key);
      // Rows with no summons number yet (filed, but DEP hasn't issued a summons) are KEPT —
      // they simply can't join the Paid/Requested logs or NYC enrichment until one exists.
      if(!rec.summons && !rec.complaintNumber) continue; // truly empty identity — unusable
      // A complaint on the Self-Pursue tab is the authority for its summons #, company and hearing date, even though the master
      // sheet still says "Citizen to Pursue" (and has no summons yet): fill those in here, keep everything else the master row has.
      const spc = rec.complaintNumber && spByComplaint.get(rec.complaintNumber);
      if(spc){
        if(spc.summons) rec.summons = spc.summons;
        if(spc.company) rec.company = spc.company;
        if(spc.hearingDate) rec.hearingDate = spc.hearingDate;
        rec._spOverride = true;
      }
      const reqMatch = rec.summons ? (reqIdx.get(rec.summons + '|' + normalizeDS(label)) || reqIdx.get(rec.summons + '|')) : null;
      const paidMatch = rec.summons ? (paidIdx.get(rec.summons + '|' + normalizeDS(label)) || paidIdx.get(rec.summons + '|')) : null;
      rec._inPaidLog = !!paidMatch;
      rec._inReqLog = !!reqMatch;
      if(rec.complaintNumber && disqMap[rec.complaintNumber]) rec.disqualReason = disqMap[rec.complaintNumber];
      if(paidMatch){ rec.paidToMe = paidMatch.paidToMe; rec.paidDate = paidMatch.paidDate; }
      if(reqMatch){ rec.requestedDate = reqMatch.requestedDate; }
      rec._selfPursue = !!rec.complaintNumber && selfPursueComplaints.has(rec.complaintNumber);
      rec._spLoaded = spByComplaint.size > 0;
      classifyRow(rec);
      rec._block = parseBlock(rec.location);
      rec._hotBlock = hotBlockOf(rec._block) || hotBlockRawOf(rec.location);
      rec.offense = offenseFor(rec);
      rec.payout = payoutFor(rec);
      merged.push(rec);
    }
  }
  const extraHeaders = new Set();
  for(const r of merged){ if(r._extra) for(const k of Object.keys(r._extra)) extraHeaders.add(k); }
  console.log('[extras] columns detected in master sheets:', extraHeaders.size ? [...extraHeaders].sort().join(', ') : 'NONE — check the sheet headers');
  const noReason = merged.filter(r => r._rowType === 'disqualified' && (!r.disqualReason || r.disqualReason === 'Disqualified (reason not specified)'));
  if(noReason.length) console.log('[disq] ' + noReason.length + ' disqualified complaints have no entry in the Disqualification Reasons tab. Sample complaint numbers:', noReason.slice(0,20).map(r=>r.complaintNumber).join(', '));
  console.log('[debug] merged total:', merged.length, 'by dataset:', {
    AT: merged.filter(r=>normalizeDS(r.dataset)===normalizeDS('AT')).length,
    'AT NYC': merged.filter(r=>normalizeDS(r.dataset)===normalizeDS('AT NYC')).length,
    MBT: merged.filter(r=>normalizeDS(r.dataset)===normalizeDS('MBT')).length
  });

  if(CFG.enrich !== 'off'){
    // Self-Pursue's one batched OATH lookup runs alongside the main enrichment, same toggle.
    const enrichProgress = (n, total) => { if(!silent) setStatus(`Checking NYC records… ${n}/${total}`, true); };
    const snapP = loadPortalSnapshot(); // the portal's own word (≤30 min old), fetched alongside NYC's bulk data
    await Promise.all([enrichFromNYC(merged, enrichProgress), spRefreshOath(spNext)]);
    carryForwardFailedEnrichment(merged);
    // The bulk dataset lags the portal by up to a day (0223137173 sat on NEW ISSUANCE while the portal said
    // PAID IN FULL), so the portal snapshot is applied on every refresh, not only by Really Good Refresh.
    // Never moves a row off Paid in Full; the refresh's own diff logs what changed.
    const snap = await snapP;
    if(snap){
      const led = loadPIFLedger();
      for(const rec of merged){
        if(!rec.summons || isPIFText(rec.hearingStatus)) continue;
        const d = portalSnapshotDetail(snap, rec.summons);
        if(d && d.status) await applyPortalDetail(rec, d, led, true, true);
      }
      applyPortalSnapshotSP(snap, spNext, led);
    }
    // re-classify after enrichment in case hearing_result changed to/from "dismissed",
    // and re-derive offense tiers now that real dollar amounts are in
    for(const rec of merged){ classifyRow(rec); rec.offense = offenseFor(rec); }
  }

  // Outside the enrich toggle on purpose — the sheet's own column can regress too.
  const pifRestored = reconcilePIFLedger(merged, appData.merged, appData.changeLog);
  if(pifRestored) console.log('[pif-ledger] kept', pifRestored, 'row(s) as Paid in Full that a source tried to move backwards');

  applyPlateHistoryTiers(merged);

  diffAgainstPrevious(merged);

  SURV = null; // survival model must rebuild against fresh data
  appData.merged = merged;
  appData.sp = spNext;
  appData.requestedRaw = requested;
  appData.paidRaw = paid;
  appData.lastRefresh = new Date().toISOString();
  persistCache();
  renderErrorBanner();
  const errCount = Object.keys(fetchErrors).length;
  if(errCount){
    setStatus(`Loaded with ${errCount} source${errCount>1?'s':''} failing — see banner above`, false);
  } else {
    setStatus('Up to date', false); // always stop the refresh sweep, silent or not
  }
  renderAll();
  const bd = egtBreakdown();
  console.log('[grand total] ' + Object.keys(bd).map(k => k + ': ' + bd[k].n + ' rows → ' + money(bd[k].ev)).join(' · '));
}

/* ============================== CHANGES TRACKER ============================== */
const CHANGE_LABELS = { new:'New Complaint', summons_assigned:'Summons Assigned', hearing_status:'Hearing Status', hearing_result:'Hearing Result', payment_amount:'Payment Amount' };
const CHANGE_LOG_CAP = 800;

function diffKey(r){ return r.dataset + '|' + (r.summons || 'c:' + (r.complaintNumber||'')); }

function diffAgainstPrevious(merged){
  const prev = appData.merged || [];
  if(!prev.length){ appData.lastDiffCount = 0; return; } // first-ever load: nothing to diff against
  const prevMap = new Map(prev.map(r => [diffKey(r), r]));
  const prevByComplaint = new Map();
  for(const r of prev){ if(r.complaintNumber) prevByComplaint.set(r.dataset + '|c:' + r.complaintNumber, r); }
  const ts = new Date().toISOString();
  const changes = [];
  for(const rec of merged){
    let old = prevMap.get(diffKey(rec));
    // A complaint that just received its summons changes diff key — find it by complaint number
    // and log that graduation as its own change type instead of a phantom "new complaint".
    if(!old && rec.summons && rec.complaintNumber){
      const byComplaint = prevByComplaint.get(rec.dataset + '|c:' + rec.complaintNumber);
      if(byComplaint && !byComplaint.summons){
        old = byComplaint;
        changes.push({ ts, type:'summons_assigned', dataset: rec.dataset, summons: rec.summons, company: rec.company, before:'(no summons)', after: rec.summons });
      }
    }
    const base = { ts, dataset: rec.dataset, summons: rec.summons || ('Complaint ' + rec.complaintNumber), company: rec.company };
    if(!old){
      changes.push(Object.assign({type:'new', before:'', after:''}, base));
      continue;
    }
    if((old.hearingStatus||'') !== (rec.hearingStatus||''))
      changes.push(Object.assign({type:'hearing_status', before: old.hearingStatus||'—', after: rec.hearingStatus||'—'}, base));
    if((old.hearingResult||'') !== (rec.hearingResult||''))
      changes.push(Object.assign({type:'hearing_result', before: old.hearingResult||'—', after: rec.hearingResult||'—'}, base));
    // A confirmed nonzero paidAmount reverting to 0 is almost always a transient miss — the
    // sheet's own "Paid Amount" column read blank mid-edit by whatever external process
    // populates it, or this row's enrichFromNYC batch hit a network hiccup and silently fell
    // through to the (blank) sheet value — not a real DEP reversal. Confirmed 8/22/2026 via
    // summons 000971783P: the Changes tab logged "$350.00 → $0.00", but a live query against
    // jz4z-kudi for that exact ticket showed paid_amount "350", hearing_status "PAID IN FULL",
    // compliance_status "All Terms Met" — nothing on NYC's end had changed. Genuine reversals
    // (refunds, vacated judgments) would also flip hearingStatus/complianceStatus, which this
    // guard doesn't touch, so a real one still surfaces via those change types. Carry the old
    // value forward instead of logging a false regression and quietly undercounting the row
    // in the EGT until the next successful refresh.
    if(!rec.paidAmount && old.paidAmount){
      rec.paidAmount = old.paidAmount;
      rec.payout = payoutFor(rec);
    }
    if((old.paidAmount||0) !== (rec.paidAmount||0))
      changes.push(Object.assign({type:'payment_amount', before: money(old.paidAmount||0), after: money(rec.paidAmount||0)}, base));
  }
  appData.changeLog = changes.concat(appData.changeLog || []).slice(0, CHANGE_LOG_CAP);
  appData.lastDiffCount = changes.length;
  if(changes.length) console.log('[changes] logged', changes.length, 'changes this refresh');
}

function renderErrorBanner(){
  let banner = document.getElementById('error-banner');
  const keys = Object.keys(fetchErrors);
  if(!keys.length){ if(banner) banner.remove(); return; }
  if(!banner){
    banner = document.createElement('div');
    banner.id = 'error-banner';
    banner.style.cssText = 'background:#fdeceb; border:1px solid var(--danger); color:#96281b; border-radius:8px; padding:12px 16px; margin-bottom:14px; font-size:.82em; line-height:1.5;';
    document.getElementById('status-line').insertAdjacentElement('afterend', banner);
  }
  banner.innerHTML = '<b>Could not load: ' + keys.join(', ') + '.</b> ' +
    keys.map(k => `${k} — ${fetchErrors[k]}`).join(' · ') +
    '<br>Check that each tab is published to the web (File → Share → Publish to web) and that the gid in Settings matches that tab, then hit Clear Cached Data to retry.';
}

// Rows whose batch never got live NYC data this refresh (kept at whatever the sheet had
// cached), even after the retry below — tracked so a stuck-stale row like "New Money"
// silently missing a paid-in-full ticket is explainable instead of mysterious. Reset at the
// top of each enrichFromNYC() call.
let enrichStaleCount = 0;
function getEnrichStaleCount(){ return enrichStaleCount; }
async function enrichFromNYCBatch(batch){
  const list = batch.map(r => `'${r.summons}'`).join(',');
  // The dataset's actual join column is "ticket_number", NOT "summons_number" — querying by
  // summons_number throws a SOQL "no such column" error (HTTP 400). Since `if(!res.ok)
  // continue` silently skipped the batch on any non-2xx response, live NYC enrichment has
  // been failing on every single refresh: everything shown was just the sheet's own stale
  // cached hearing_status/hearing_result/paid_amount, never actually re-checked against NYC.
  // Confirmed live 8/6/2026: summons 000997229N is HTTP 400 on summons_number, but querying
  // ticket_number='000997229N' returns real current data (hearing_status: "PAID IN FULL").
  const url = `https://data.cityofnewyork.us/resource/jz4z-kudi.json?$where=ticket_number in (${list})&$limit=${batch.length}`;
  // Bounded: a bare fetch() on a stalled connection (mobile Safari especially, or a backgrounded
  // tab) never settles, which left "refreshing…" up with the Refresh button disabled for good.
  const res = await fetchWithTimeout(url, ENRICH_TIMEOUT_MS);
  if(!res.ok) throw new Error('HTTP ' + res.status);
  const apiRows = await res.json();
  const prevBySummons = new Map();
  for(const r of (appData.merged || [])) if(r.summons && r._nycHearingDate) prevBySummons.set(r.summons, r);
  for(const row of apiRows){
    const rec = batch.find(r => r.summons === row.ticket_number);
    if(!rec) continue;
    const old = prevBySummons.get(rec.summons);
    if(nycRowIsOlder(row, old, Date.now())){ applyLastNYC(rec, old); continue; }
    if(row.hearing_date){ rec._nycHearingDate = row.hearing_date; rec._nycSeenAt = Date.now(); }
    if(row.hearing_status) rec.hearingStatus = row.hearing_status;
    if(row.hearing_result) rec.hearingResult = row.hearing_result;
    if(row.compliance_status) rec.complianceStatus = row.compliance_status;
    if(row.paid_amount) rec.paidAmount = numFrom(row.paid_amount);
    if(row.total_violation_amount) rec.violationAmount = numFrom(row.total_violation_amount);
    if(row.penalty_imposed) rec.penaltyImposed = numFrom(row.penalty_imposed);
    if(row.balance_due !== undefined && row.balance_due !== null && row.balance_due !== '') rec.balanceDue = numFrom(row.balance_due);
    rec.payout = payoutFor(rec);
    rec._liveConfirmed = true; // this row's fields came from an actual NYC check this refresh, not just the sheet's raw column
  }
}
/* Socrata serves this dataset from replicas that aren't in sync: the same query returns an old copy of a ticket or the current
   one at random (12/16/2026, 000938829R: 6 of 8 said DEFAULTED / hearing Dec 9, 2 said ADJOURNED / hearing Feb 23), which logged a
   fake change on every refresh. An answer with an earlier hearing date than one already seen is the old copy. It only holds for a
   week, so a hearing that really is moved earlier still comes through. */
const NYC_OLDER_HOLD_MS = 7 * 86400000;
function nycRowIsOlder(row, old, now){
  return !!(old && old._nycHearingDate && row.hearing_date && row.hearing_date < old._nycHearingDate && now - (old._nycSeenAt || 0) < NYC_OLDER_HOLD_MS);
}
function applyLastNYC(rec, old){
  for(const f of ['hearingStatus', 'hearingResult', 'complianceStatus', 'paidAmount', 'violationAmount', 'penaltyImposed', 'balanceDue', '_nycHearingDate', '_nycSeenAt']) rec[f] = old[f];
  rec._liveConfirmed = true;
  rec.payout = payoutFor(rec);
}
/* Socrata's bulk dataset has been slow/flaky for days at a time (6–11s per request, outright 503s),
   and the ~45 batches used to run strictly one after another with no ceiling — a refresh could take
   10+ minutes and the Refresh button stayed disabled the whole time. Now: a few batches in flight
   at once, a per-request timeout, and an overall budget. Batches that don't finish inside the
   budget are skipped like failed ones — counted in enrichStaleCount and carried forward by
   carryForwardFailedEnrichment() — instead of holding the whole refresh hostage. */
const ENRICH_TIMEOUT_MS = 15000;
const ENRICH_BUDGET_MS = 60000;
const ENRICH_CONCURRENCY = 4;
async function enrichFromNYC(records, onProgress){
  enrichStaleCount = 0;
  const withSummons = records.filter(r => r.summons);
  const batchSize = 50;
  const batches = [];
  for(let i=0;i<withSummons.length;i+=batchSize) batches.push(withSummons.slice(i, i+batchSize));
  const deadline = Date.now() + ENRICH_BUDGET_MS;
  let next = 0, finished = 0, skipped = 0;
  async function worker(){
    while(next < batches.length){
      const batch = batches[next++];
      if(Date.now() > deadline){
        skipped++;
        enrichStaleCount += batch.length;
        for(const rec of batch) rec._enrichFailed = true;
        continue;
      }
      // One retry on failure — a single flaky batch (network blip, Socrata hiccup) used to
      // silently leave up to 50 rows on stale sheet-cached status for the whole refresh, with
      // no signal anything was wrong. Confirmed 8/22/2026: summons 000860836H sat stuck on a
      // stale "HEARING COMPLETED" while NYC's live record already showed "PAID IN FULL" —
      // which is exactly why "New Money" felt inconsistent refresh to refresh: it wasn't the
      // real-world data changing, it was enrichment coverage silently varying each time.
      try{
        await enrichFromNYCBatch(batch);
      }catch(e){
        try{
          if(Date.now() > deadline) throw e;
          await enrichFromNYCBatch(batch);
        }catch(e2){
          console.warn('NYC enrichment batch failed twice (continuing with sheet data)', e2);
          enrichStaleCount += batch.length;
          for(const rec of batch) rec._enrichFailed = true;
        }
      }
      finished++;
      if(onProgress) onProgress(finished + skipped, batches.length);
    }
  }
  await Promise.all(Array.from({length: Math.min(ENRICH_CONCURRENCY, batches.length)}, worker));
  if(skipped) console.warn('[enrich] time budget reached —', skipped, 'of', batches.length, 'batches skipped this refresh');
  if(enrichStaleCount) console.warn('[enrich]', enrichStaleCount, 'of', withSummons.length, 'rows kept stale sheet data this refresh (NYC batch fetch failed or timed out)');
}
function carryForwardFailedEnrichment(merged){
  const prev = appData.merged || [];
  if(!prev.length) return;
  const prevMap = new Map(prev.map(r => [diffKey(r), r]));
  for(const rec of merged){
    if(!rec._enrichFailed) continue;
    const old = prevMap.get(diffKey(rec));
    delete rec._enrichFailed;
    if(!old || !old._liveConfirmed) continue;
    applyLastNYC(rec, old);
  }
}

/* ============================== PAID-IN-FULL LEDGER ============================== */
/* "Paid in Full" is a one-way door — a ticket that has been paid doesn't un-pay itself — but
   every source we read can transiently say otherwise: the bulk dataset lags or flickers, the
   sheet's own hearing_status column is rewritten by a separate process, and a failed enrichment
   batch falls back to whichever stale copy is left. `merged` is rebuilt from scratch on every
   refresh, so any one of those flickers silently reverted rows to an earlier lifecycle status
   (found 8/29/2026: 001045339M logged "PAID IN FULL → NEW ISSUANCE" — NEW ISSUANCE is how a
   ticket *starts*, and the sheet, bulk and live portal all say PAID IN FULL again now).
   So the first time any source shows a summons as paid in full it goes into this ledger
   (localStorage, separate from the appData cache so "Clear Cached Data" doesn't forget it),
   and every refresh restores it on any row a source tries to move backwards. The ledger is
   also seeded from the previous snapshot and from the Changes log's "before: PAID IN FULL"
   entries, which recovers rows that were already reverted before this existed. The one
   exception: a hearing result containing DISMISS — a real reversal — isn't restored. */
const LS_PIF_LEDGER = 'truckNarcPIFLedger';
function isPIFText(s){ return /PAID IN FULL/i.test(String(s||'')); }
function loadPIFLedger(){ try{ return JSON.parse(localStorage.getItem(LS_PIF_LEDGER) || '{}') || {}; }catch(e){ return {}; } }
function savePIFLedger(ledger){ try{ localStorage.setItem(LS_PIF_LEDGER, JSON.stringify(ledger)); }catch(e){} }
// Returns true if the ledger changed. A portal confirmation outranks any earlier entry; otherwise
// the first sighting is kept.
function recordPIF(ledger, rec, source, over){
  if(!rec.summons) return false;
  const ex = ledger[rec.summons];
  if(ex && !(source === 'portal' && ex.source !== 'portal')) return false;
  over = over || {};
  const bal = over.balanceDue != null ? over.balanceDue : rec.balanceDue;
  ledger[rec.summons] = {
    at: new Date().toISOString(), source,
    status: over.status || rec.hearingStatus || 'PAID IN FULL',
    paidAmount: rec.paidAmount || 0,
    balanceDue: bal == null ? null : bal
  };
  return true;
}
function reconcilePIFLedger(merged, prev, changeLog){
  const ledger = loadPIFLedger();
  let dirty = false;
  for(const r of (prev || [])) if(isPIFText(r.hearingStatus) && recordPIF(ledger, r, 'cache')) dirty = true;
  for(const c of (changeLog || [])){
    if(c.type !== 'hearing_status' || !/^\d{6,}[A-Z]$/.test(c.summons || '')) continue;
    if(isPIFText(c.before) && !ledger[c.summons]){
      ledger[c.summons] = { at: c.ts, source: 'changelog', status: 'PAID IN FULL', paidAmount: 0, balanceDue: null };
      dirty = true;
    }
  }
  let restored = 0;
  for(const rec of merged){
    if(!rec.summons) continue;
    if(isPIFText(rec.hearingStatus)){
      if(recordPIF(ledger, rec, rec._liveConfirmed ? 'live' : 'sheet')) dirty = true;
      continue;
    }
    const known = ledger[rec.summons];
    if(!known || /DISMISS/i.test(rec.hearingResult || '')) continue;
    rec._pifRestoredFrom = rec.hearingStatus || '(blank)';
    rec.hearingStatus = known.status || 'PAID IN FULL';
    if(!rec.paidAmount && known.paidAmount) rec.paidAmount = known.paidAmount;
    if(known.balanceDue != null) rec.balanceDue = known.balanceDue;
    rec.payout = payoutFor(rec);
    classifyRow(rec); rec.offense = offenseFor(rec);
    restored++;
  }
  if(dirty) savePIFLedger(ledger);
  return restored;
}

/* ============================== "REALLY GOOD REFRESH" ==============================
   The bulk jz4z-kudi dataset lags the live ECB ticket portal (a820-ecbticketfinder.nyc.gov) by up to a day and
   has sat wrong for years on some resolved tickets (CLAUDE.md, 8/22/2026), and the portal sends no CORS
   headers, so a browser can't read it. Two server-side paths get around that, both returning the same shape
   — { "0223137173": ["PAID IN FULL", balanceDue, hearingResult] | null } — and both applied through the same
   code (applyPortalDetail / applyPortalSnapshotSP, which also keep "Paid in Full" sticky):
     1. SNAPSHOT  — a scheduled GitHub job (.github/workflows/portal.yml → tools/portal_snapshot.js) reads every
        unresolved summons off the portal and publishes one file on the `portal-data` branch. Applied on every
        normal refresh and first thing on the button. Instant, but GitHub's scheduler can leave it hours old.
     2. LIVE BRIDGE — portal-proxy.gs, a small Google Apps Script web app Alex owns (URL = DEFAULTS.portalProxy,
        Settings → "Portal proxy"): ?s=A,B,C returns the parsed status of up to 40 summonses, fetched in
        parallel server-side. The button uses it for every still-white row and every Self-Pursue case, so a
        PAID IN FULL it reports is the portal's word right now. If it's down the button says so and keeps what the
        snapshot gave it. */
function parsePortalDetail(html){
  if(/No Record Available/i.test(html)) return null; // genuinely not found on the portal
  const statusM = html.match(/Status of Summons\/Notice:[\s\S]{0,40}?<td>\s*([A-Z][A-Z \/]*)/i);
  const balanceM = html.match(/Balance Due:[\s\S]{0,60}?<td>\s*([\d,.]+)/i);
  const resultM = html.match(/Hearing Result:[\s\S]{0,40}?<td[^>]*>\s*([^<]*)<\/td>/i);
  const dateM = html.match(/Hearing Date:\s*<\/td>\s*<td[^>]*>\s*(\d{2})\/(\d{2})\/(\d{4})/i);
  if(!statusM) return null; // page loaded but didn't have the "More Details" section — nothing usable
  return {
    status: statusM[1].trim(),
    balanceDue: balanceM ? numFrom(balanceM[1]) : null,
    hearingResult: resultM ? resultM[1].trim() : null,
    hearingDate: dateM ? dateM[3] + '-' + dateM[1] + '-' + dateM[2] : ''   // the portal's current hearing date, ISO
  };
}
/* The portal's answer to one summons as the app uses it: {status, balanceDue, hearingResult} | null (no record). */
function portalKeyOf(summons){ return String(summons == null ? '' : summons).trim().toUpperCase().padStart(10, '0'); }
const PORTAL_PROXY_BATCH = 40, PORTAL_PROXY_PARALLEL = 4, PORTAL_PROXY_TIMEOUT_MS = 30000;
/* Asks the bridge about a list of summonses. Returns {key: [status,bal,result] | null} for the ones it answered;
   a summons it couldn't read is absent (unknown, not "no record"). Accepts the old bridge's raw-HTML values too. */
async function fetchPortalViaBridge(list){
  const out = {};
  try{
    const res = await fetchWithTimeout(CFG.portalProxy + (CFG.portalProxy.includes('?') ? '&' : '?') + 's=' + encodeURIComponent(list.join(',')), PORTAL_PROXY_TIMEOUT_MS);
    if(!res.ok) return out;
    const j = JSON.parse(await res.text());
    for(const sm of list){
      if(!(sm in j)) continue;
      const v = j[sm];
      if(v == null) continue;                       // the bridge couldn't read it — leave it unknown
      if(Array.isArray(v)){ out[sm] = v; continue; }
      const d = parsePortalDetail(String(v));       // old bridge: raw page HTML
      if(d && d.status) out[sm] = [d.status, d.balanceDue, d.hearingResult || '', d.hearingDate || ''];
    }
  }catch(e){ /* unreachable / not a deployed web app — caller reports it */ }
  return out;
}
/* Applies one portal answer to a row. The portal is the strongest evidence there is: a paid-in-full
   confirmation goes straight into the ledger (synchronously — localStorage), and a non-paid answer
   never downgrades a ticket the ledger already knows is paid. quiet = the caller persists/renders
   once at the end (snapshot path); otherwise each fix is written and rendered as it lands. */
/* The portal's hearing date (ISO "2027-02-09") as the sheet writes it ("2/9/2027"), or '' when the portal gave none or it's the same
   day the row already has. The portal is the freshest word: a RESCHEDULED ticket shows its new date there days before NYC's bulk
   dataset (and long before the sheet) does. */
function portalHearingDateText(iso, current){
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || '')); if(!m) return '';
  const next = new Date(+m[1], +m[2] - 1, +m[3]);
  const cur = current ? parseDate(current) : null;
  if(cur && cur.getFullYear() === next.getFullYear() && cur.getMonth() === next.getMonth() && cur.getDate() === next.getDate()) return '';
  return (next.getMonth() + 1) + '/' + next.getDate() + '/' + next.getFullYear();
}
async function applyPortalDetail(rec, detail, pifLedger, quiet, noLog){
  if(detail && detail.status && isPIFText(detail.status) &&
     recordPIF(pifLedger, rec, 'portal', { status: detail.status, balanceDue: detail.balanceDue })) savePIFLedger(pifLedger);
  const wouldDowngrade = detail && detail.status && pifLedger[rec.summons] && !isPIFText(detail.status);
  const newDate = detail && detail.status && !wouldDowngrade ? portalHearingDateText(detail.hearingDate, rec.hearingDate) : '';
  const statusChanged = !!(detail && detail.status && !wouldDowngrade && detail.status !== rec.hearingStatus);
  if(!statusChanged && !newDate) return false;
  if(!statusChanged){ // the portal moved the hearing date but the status text is the same (e.g. already RESCHEDULED)
    const before = rec.hearingDate || '—';
    rec.hearingDate = newDate; rec._liveConfirmed = true; classifyRow(rec);
    if(!noLog){
      appData.changeLog.unshift({ ts: new Date().toISOString(), dataset: rec.dataset, summons: rec.summons, company: rec.company, type:'hearing_date', before, after: rec.hearingDate });
      appData.changeLog = appData.changeLog.slice(0, CHANGE_LOG_CAP);
      appData.lastDiffCount = (appData.lastDiffCount || 0) + 1;
    }
    SURV = null;
    if(!quiet){ await persistCache(); renderAll(); }
    return true;
  }
  const beforeStatus = rec.hearingStatus || '—';
  rec.hearingStatus = detail.status;
  if(detail.hearingResult) rec.hearingResult = detail.hearingResult;
  if(detail.balanceDue != null) rec.balanceDue = detail.balanceDue;
  if(newDate) rec.hearingDate = newDate;
  rec._liveConfirmed = true;
  rec.payout = payoutFor(rec);
  classifyRow(rec);
  rec.offense = offenseFor(rec);
  if(!noLog){ // the normal refresh's own diff logs the change; only a button press logs it here
    appData.changeLog.unshift({ ts: new Date().toISOString(), dataset: rec.dataset, summons: rec.summons, company: rec.company, type:'hearing_status', before: beforeStatus, after: rec.hearingStatus });
    appData.changeLog = appData.changeLog.slice(0, CHANGE_LOG_CAP);
    appData.lastDiffCount = (appData.lastDiffCount || 0) + 1;
  }
  SURV = null;
  if(!quiet){
    // awaited, not fire-and-forget — if the tab closes right after this fix is found, the write
    // must have landed in IndexedDB already. renderAll(), not just renderChanges(): a fix changes
    // hearingStatus, which New Money, the Home totals and Data row colors all depend on.
    await persistCache();
    renderAll();
  }
  return true;
}
/* The portal can't be reached from a browser (no CORS), so a scheduled GitHub job
   (.github/workflows/portal.yml → tools/portal_snapshot.js) reads every unresolved summons off it
   server-side — ~1,200 in about 5 seconds — and publishes one small file on the `portal-data`
   branch. Really Good Refresh applies that first (instant); only rows missing from it, or all of
   them when it can't be loaded, fall back to the Apps Script bridge. */
const PORTAL_SNAPSHOT_URL = 'https://raw.githubusercontent.com/alextraynoe/newtrucknarc/portal-data/portal.json';
async function loadPortalSnapshot(){
  try{
    const res = await fetchWithTimeout(PORTAL_SNAPSHOT_URL + '?t=' + Math.floor(Date.now()/60000), 15000);
    if(!res.ok) return null;
    const j = JSON.parse(await res.text());
    return j && j.rows ? j : null;
  }catch(e){ return null; }
}
function portalSnapshotDetail(snap, summons){
  const k = String(summons).trim().toUpperCase().padStart(10,'0'); // keys keep their letter suffix (000975331M)
  if(!(k in snap.rows)) return undefined;
  const v = snap.rows[k];
  return v == null ? null : { status: v[0], balanceDue: v[1], hearingResult: v[2], hearingDate: v[3] || '' };
}
/* Self-pursue cases keep their own status in sp.oath (OATH's bulk dataset, up to a day behind the
   portal); the portal is the fresher word, so the snapshot overwrites those entries. */
function applyPortalSnapshotSP(snap, sp, pifLedger){
  let seen = 0, fixed = 0;
  if(!snap || !sp || !sp.sheet) return { seen, fixed };
  sp.oath = sp.oath || {};
  for(const c of spParseSheet(sp.sheet)){
    if(!c.summons) continue;
    const d = portalSnapshotDetail(snap, c.summons);
    if(!d || !d.status) continue;
    seen++;
    const o = sp.oath[c.summons] || (sp.oath[c.summons] = { summons: c.summons, hearingStatus: '', hearingResult: '', hearingDate: '', penalty: 0, paidAmount: 0, balanceDue: null, decisionDate: '', violationAmount: 0, code: '' });
    if(isPIFText(d.status) && recordPIF(pifLedger, o, 'portal', { status: d.status, balanceDue: d.balanceDue })) savePIFLedger(pifLedger);
    if(pifLedger[c.summons] && !isPIFText(d.status)) continue; // sticky: never move a paid case backwards
    const newDate = portalHearingDateText(d.hearingDate, o.hearingDate);
    if(d.status !== o.hearingStatus || (d.hearingResult && d.hearingResult !== o.hearingResult) || newDate){
      o.hearingStatus = d.status;
      if(d.hearingResult) o.hearingResult = d.hearingResult;
      if(d.balanceDue != null) o.balanceDue = d.balanceDue;
      if(newDate){ o.hearingDate = d.hearingDate; o.hearingTime = ''; }   // the portal gives a date, not a time
      o._liveConfirmed = true;
      fixed++;
    }
  }
  return { seen, fixed };
}
/* The live part of Refresh: portal snapshot, then the Apps Script bridge for every still-white row and Self-Pursue case. `quiet` (the Refresh button) reports
   in the status line only; without it (tests, console) a summary alert is shown. */
async function runReallyGoodRefresh(opts){
  const quiet = !!(opts && opts.quiet);
  const btn = document.getElementById('btn-refresh');
  const wrap = document.getElementById('rgr-bar-wrap');
  const fill = document.getElementById('rgr-bar-fill');
  const text = document.getElementById('rgr-bar-text');

  const allTargets = appData.merged.filter(r => r.summons && rowClass(r) === '');
  const sp = appData.sp;
  const spCases = (sp && sp.sheet) ? spParseSheet(sp.sheet).filter(c => c.summons) : [];
  if(!allTargets.length && !spCases.length){ if(!quiet) alert('Nothing white to check right now.'); return; }

  btn.disabled = true;
  const pifLedger = loadPIFLedger();
  let changed = 0, spChanged = 0, spChecked = 0;

  // 1. The snapshot: instant.
  setStatus('Refreshing — loading portal snapshot…', true);
  const snap = await loadPortalSnapshot();
  let snapNote = 'no portal snapshot could be loaded';
  if(snap){
    for(const rec of allTargets){
      const d = portalSnapshotDetail(snap, rec.summons);
      if(d && await applyPortalDetail(rec, d, pifLedger, true)) changed++;
    }
    const r = applyPortalSnapshotSP(snap, sp, pifLedger); spChanged += r.fixed;
    const ageMin = Math.round((Date.now() - new Date(snap.generated).getTime()) / 60000);
    snapNote = 'snapshot from ' + (ageMin < 90 ? ageMin + ' min' : Math.round(ageMin / 60) + ' h') + ' ago';
  }

  // 2. The live bridge: every row that is still white after the snapshot, plus the Self-Pursue cases.
  let liveAsked = 0, liveAnswered = 0, bridgeNote = '';
  if(CFG.portalProxy){
    const whiteNow = allTargets.filter(r => rowClass(r) === '');
    const asked = [...new Set([...whiteNow.map(r => portalKeyOf(r.summons)), ...spCases.map(c => portalKeyOf(c.summons))])];
    liveAsked = asked.length;
    wrap.classList.add('active');
    let done = 0;
    const progress = () => { fill.style.width = (done / asked.length * 100).toFixed(0) + '%'; text.textContent = `live ${done} / ${asked.length}`; };
    setStatus('Refreshing — checking the live portal…', true); progress();
    const live = { rows: {} };
    const batches = []; for(let i = 0; i < asked.length; i += PORTAL_PROXY_BATCH) batches.push(asked.slice(i, i + PORTAL_PROXY_BATCH));
    let bi = 0;
    await Promise.all(Array.from({ length: Math.min(PORTAL_PROXY_PARALLEL, batches.length) }, async () => {
      while(bi < batches.length){
        const list = batches[bi++];
        const got = await fetchPortalViaBridge(list);
        for(const k of Object.keys(got)){ live.rows[k] = got[k]; liveAnswered++; }
        done += list.length; progress();
      }
    }));
    wrap.classList.remove('active');
    if(liveAnswered){
      for(const rec of allTargets){
        const d = portalSnapshotDetail(live, rec.summons);
        if(d && await applyPortalDetail(rec, d, pifLedger, true)) changed++;
      }
      const r = applyPortalSnapshotSP(live, sp, pifLedger); spChanged += r.fixed; spChecked = r.seen;
    }
    if(!liveAnswered) bridgeNote = 'The live portal check is not available right now (the Google Apps Script bridge did not answer — see portal-proxy.gs: Deploy → Manage deployments → New version).';
    else if(liveAnswered < liveAsked) bridgeNote = (liveAsked - liveAnswered) + ' summonses the portal did not answer for.';
  } else {
    bridgeNote = 'The live portal check is off (Settings → Portal proxy).';
  }

  appData.lastRefresh = new Date().toISOString();
  SURV = null;
  await persistCache();
  renderAll();
  btn.disabled = false;
  setStatus('Refresh complete' + (liveAnswered ? ' · live portal checked ' + liveAnswered + ' summonses' + (changed ? ', ' + changed + ' updated' : '') : (CFG.portalProxy ? ' · live portal check unavailable, used the snapshot' : '')), false);
  if(quiet) return;
  alert((liveAnswered ? `Checked ${liveAnswered} of ${liveAsked} summonses against the live NYC portal` + (snap ? ` (plus ${snapNote}).` : '.')
                      : (snap ? `Applied the ${snapNote}.` : 'Nothing could be checked — ' + snapNote + '.')) +
    `\n${changed} rows were actually already resolved — totals updated.` +
    (spCases.length ? `\nSelf-pursue: ${spCases.length} cases, ${spChanged} changed.` : '') +
    (bridgeNote ? '\n' + bridgeNote : ''));
}

/* IndexedDB key-value store: the real fix for the storage-trim problem. localStorage caps at
   ~5MB per site; IndexedDB allows hundreds of MB, so the full dataset (extras and all) caches
   without trimming. localStorage remains the fallback for very old browsers. */
function idbOpen(){
  return new Promise(res => {
    if(typeof indexedDB === 'undefined') return res(null);
    try{
      const rq = indexedDB.open('truckNarcDB', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(null);
    }catch(e){ res(null); }
  });
}
function idbGet(key){
  return idbOpen().then(db => !db ? undefined : new Promise(res => {
    try{
      const rq = db.transaction('kv').objectStore('kv').get(key);
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(undefined);
    }catch(e){ res(undefined); }
  }));
}
function idbSet(key, val){
  return idbOpen().then(db => !db ? false : new Promise(res => {
    try{
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(val, key);
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    }catch(e){ res(false); }
  }));
}

function persistCache(){
  appData.extrasStripped = false;
  // Returns the write's promise (most callers still fire-and-forget this, which is fine) so
  // a caller that specifically needs the write to have actually landed before moving on —
  // e.g. Really Good Refresh committing a fix before checking the next row — can await it.
  return idbSet('appData', JSON.parse(JSON.stringify(appData))).then(ok => {
    if(ok){
      try{ localStorage.removeItem(LS_DATA); }catch(e){} // free the old quota-bound copy
      const note = document.getElementById('cache-note'); if(note) note.remove();
      return;
    }
    return persistCacheLocalStorage();
  });
}
function persistCacheLocalStorage(){
  try{
    appData.extrasStripped = false;
    localStorage.setItem(LS_DATA, JSON.stringify(appData));
  }
  catch(e){
    // Quota — keep small high-value extras (Borough, School or Park, Code…), drop only bulky
    // values like Direct Link URLs, and flag the state so the UI can say so.
    try{
      appData.extrasStripped = true;
      const slim = Object.assign({}, appData, { merged: appData.merged.map(r => {
        const c = Object.assign({}, r);
        if(c._extra){
          const kept = {};
          for(const k of Object.keys(c._extra)){
            if(!/link|url/i.test(k) && String(c._extra[k]).length <= 40) kept[k] = c._extra[k];
          }
          c._extra = kept;
        }
        return c;
      }) });
      localStorage.setItem(LS_DATA, JSON.stringify(slim));
      console.warn('cache saved with trimmed extra columns (storage quota)', e);
    }catch(e2){ console.warn('cache save failed', e2); }
  }
}
function renderCacheNote(){
  let note = document.getElementById('cache-note');
  if(!appData.extrasStripped){ if(note) note.remove(); return; }
  if(!note){
    note = document.createElement('div');
    note.id = 'cache-note';
    note.style.cssText = 'background:#fdf6e3; border:1px solid var(--warn); color:#7a5a12; border-radius:8px; padding:9px 14px; margin-bottom:12px; font-size:.78em;';
    document.getElementById('status-line').insertAdjacentElement('afterend', note);
  }
  note.textContent = 'Note: cached data was trimmed to fit browser storage — some bulky extra columns (like Direct Link) will restore on the next live refresh.';
}
async function loadCache(){
  const fromIdb = await idbGet('appData');
  if(fromIdb && fromIdb.merged){
    appData = Object.assign({ changeLog: [], lastDiffCount: 0 }, fromIdb); SURV = null;
    return;
  }
  try{
    const raw = JSON.parse(localStorage.getItem(LS_DATA) || 'null');
    if(raw && raw.merged){
      appData = Object.assign({ changeLog: [], lastDiffCount: 0 }, raw); SURV = null;
      idbSet('appData', raw); // migrate the old localStorage cache into IndexedDB
    }
  }catch(e){}
}

/* ============================== STATUS / LOADING ============================== */
function setStatus(msg, refreshing){
  document.getElementById('status-text').textContent = msg + (appData.lastRefresh ? '  ·  last refresh ' + new Date(appData.lastRefresh).toLocaleString() : '');
  const btn = document.getElementById('btn-refresh');
  if(btn) btn.disabled = !!refreshing;
}

/* ============================== LAG MODELS ============================== */
/* Both lags have drifted way worse over time, so lifetime averages lowball reality.
   Forecasts use only the most RECENT window of data points to track the current pace. */
const PAY_LAG_WINDOW = 20;    // last N paid requests
const HEAR_LAG_WINDOW = 50;   // last N complaints that received hearing dates
const PAY_LAG_FALLBACK = 210; // user-observed current request→paid lag, used only with no data

function avgOf(list){ return list.reduce((s,v)=>s+v,0)/list.length; }

function getLagModels(){
  const all = appData.merged;
  // request → paid. MEDIAN of conversions whose REQUEST was made in the current era
  // (last 24 months), newest requests first. Mean-of-recently-paid was skewed a year high:
  // recently-paid includes long-stuck stragglers, and early-2023 requests are anomalies.
  const now2 = Date.now();
  const pay = all.filter(r => r._inPaidLog && r.requestedDate && r.paidDate).map(r => {
    const a = parseDate(r.requestedDate), b = parseDate(r.paidDate);
    return (a && b && b >= a) ? { when: a, lag: (b-a)/86400000 } : null;
  }).filter(x => x && (now2 - x.when) <= 730*86400000).sort((x,y)=>y.when-x.when);
  const payRecent = pay.slice(0, 30).map(x=>x.lag).sort((a,b)=>a-b);
  const payAvg = payRecent.length >= 5
    ? payRecent[Math.floor(payRecent.length/2)]   // median
    : PAY_LAG_FALLBACK;
  // submission → hearing. Recent months are mostly UNreviewed, and the few reviewed rows in
  // a partial month are survivor-biased (only the fast ones came back). So: bucket by incident
  // month, find the most recent month where a MAJORITY got hearing dates, and use lag data
  // from that month (pooling backward through consistent months until n≥10).
  const hearMonths = {}; // key -> {lags:[], total:0}
  for(const r of all){
    const inc = incidentDateOf(r);
    if(!inc) continue;
    const mk = inc.getFullYear() + '-' + String(inc.getMonth()+1).padStart(2,'0');
    const bucket = (hearMonths[mk] = hearMonths[mk] || {lags:[], total:0});
    bucket.total++;
    const a = parseDate(r.dateSubmitted) || inc, b = parseDate(r.hearingDate);
    if(b && b >= a) bucket.lags.push((b-a)/86400000);
  }
  const monthKeysDesc = Object.keys(hearMonths).sort().reverse();
  let pooled = [], anchorMonth = null;
  for(const mk of monthKeysDesc){
    const bkt = hearMonths[mk];
    const consistent = bkt.total >= 5 && (bkt.lags.length / bkt.total) >= 0.5;
    if(!anchorMonth && !consistent) continue;   // skip partial recent months entirely
    if(!consistent) break;                       // stop once past the consistent streak
    if(!anchorMonth) anchorMonth = mk;
    pooled = pooled.concat(bkt.lags);
    if(pooled.length >= 10) break;
  }
  let hearAvg = null, hearN = 0, hearNote = '';
  if(pooled.length){
    hearAvg = avgOf(pooled); hearN = pooled.length;
    hearNote = 'from ' + anchorMonth + ', the last consistently-reviewed month';
  } else {
    // fallback: nothing consistent yet — recent 50 pairs, better than nothing
    const hear = all.map(r => {
      const a = parseDate(r.dateSubmitted), b = parseDate(r.hearingDate);
      return (a && b && b >= a) ? { when: a, lag: (b-a)/86400000 } : null;
    }).filter(Boolean).sort((x,y)=>y.when-x.when).slice(0, HEAR_LAG_WINDOW);
    if(hear.length){ hearAvg = avgOf(hear.map(x=>x.lag)); hearN = hear.length; hearNote = 'recent pairs (no consistent month yet)'; }
  }
  return {
    payment: { avg: payAvg, n: payRecent.length || pay.length, lagsAll: pay.map(x=>x.lag) },
    hearing: { avg: hearAvg, n: hearN, note: hearNote }
  };
}

// A flat median forecast (reqDate + avg lag) lands in the PAST for any row that's already
// waited longer than average — that's not a forecast, it's a stale number. Once a row has
// outlasted the median, condition on that survival: look at your own historical requests that
// ALSO took at least this long, and use what THEY averaged instead. Needs a handful of such
// precedents to trust; with none, this is flagged as a rough, non-data-backed extrapolation.
const MIN_SURVIVORS_FOR_ESTIMATE = 3;
function estimatePaymentDate(reqDate, daysWaiting, payModel){
  if(!reqDate) return { date: null, conditional: false };
  if(daysWaiting < payModel.avg){
    return { date: new Date(reqDate.getTime() + payModel.avg*86400000), conditional: false };
  }
  const survivors = (payModel.lagsAll || []).filter(l => l > daysWaiting);
  if(survivors.length >= MIN_SURVIVORS_FOR_ESTIMATE){
    const revisedLag = survivors.reduce((a,b)=>a+b,0) / survivors.length;
    return { date: new Date(reqDate.getTime() + revisedLag*86400000), conditional: true, n: survivors.length };
  }
  const revisedLag = daysWaiting * 1.15; // no precedent this old — conservative pad, not data-backed
  return { date: new Date(reqDate.getTime() + revisedLag*86400000), conditional: true, n: survivors.length, rough: true };
}

// A median-of-COMPLETED-conversions lag is a lagging indicator: it can only see requests that
// already finished, so when the pipeline keeps getting slower, the very requests that would
// drag the number up haven't resolved yet and stay invisible to it (that's the discrepancy
// between the app showing ~181d while requests keep sailing past that with no payment). Instead,
// look at what's STILL PENDING right now: among requests already past the historical benchmark,
// their current (still-accruing) wait is real, live evidence of how slow it's actually gotten —
// and it only ever grows as long as the backlog keeps aging without clearing.
function currentPaymentLag(payModel){
  const now2 = Date.now();
  const stuckAges = appData.merged.filter(r => {
    if(r._rowType !== 'requested') return false;
    const rd = parseDate(r.requestedDate);
    return rd && (now2 - rd.getTime())/86400000 > payModel.avg;
  }).map(r => (now2 - parseDate(r.requestedDate).getTime())/86400000).sort((a,b)=>a-b);
  if(stuckAges.length < 5) return { days: payModel.avg, n: 0 }; // not enough currently-stuck rows yet
  return { days: stuckAges[Math.floor(stuckAges.length/2)], n: stuckAges.length };
}

// Payments cluster into discrete batches (~82/109/112/140/181/182/187/208/209/213/246 days,
// not a smooth curve), so estimatePaymentDate's per-row estimate can still jump enough at a
// cluster boundary that a row filed a few weeks later ends up with an EARLIER forecast than
// one filed earlier — exactly the kind of thing that looks obviously wrong even though each
// individual number is defensible. Guarantee it can't happen: sort by request date and clamp
// every forecast to be no earlier than the running max seen among rows filed no later.
function computePendingForecasts(){
  const payLag = getLagModels().payment;
  // Anchor the "not yet overdue" baseline to the CURRENT (live, climbing) lag rather than the
  // stale completed-conversions median — see currentPaymentLag() for why the median undercounts.
  const curLag = currentPaymentLag(payLag);
  const effectiveLag = Object.assign({}, payLag, { avg: curLag.days });
  const now = Date.now();
  const rows = appData.merged.filter(r => r._rowType === 'requested').map(r => {
    const reqDate = parseDate(r.requestedDate);
    const daysWaiting = reqDate ? Math.floor((now - reqDate.getTime())/86400000) : -1;
    const est = reqDate ? estimatePaymentDate(reqDate, daysWaiting, effectiveLag) : { date: null, conditional: false };
    return { rec: r, reqDate, daysWaiting, forecast: est.date, conditional: est.conditional, rough: est.rough, n: est.n };
  });
  let runningMax = -Infinity;
  for(const x of rows.filter(x => x.reqDate && x.forecast).sort((a,b) => a.reqDate - b.reqDate)){
    if(x.forecast.getTime() < runningMax) x.forecast = new Date(runningMax);
    else runningMax = x.forecast.getTime();
  }
  return rows;
}

/* ============================== SELF-PURSUE (pure logic) ============================== */
/* Cases the user is pursuing at OATH directly (self-served summonses; 50% of what's collected).
   Source is one small published tab on the main sheet (gid in Settings). It's read BY HEADER
   NAME, not column letter, and only 'Summons Number' is required: Company Name, Hearing Date,
   Complaint #, Plate, Offense, Expected Payout, Description, Direct Link, Prior Violation 1/2,
   Prior Note, Written/Mailed/Notarized/Fedcap are all optional, and every section degrades
   (with a hint naming the missing column) instead of breaking when one is absent.
   Summons numbers are 10-digit STRINGS ("0223137027") — Sheets drops the leading zero when the
   column is numeric ('223137027'), so a bare 9-digit number is re-padded. They're never numbers.
   NYC's bulk dataset only lists a paper summons weeks after it's filed, so "not in OATH yet"
   is a normal state, not an error. Paid status goes through the Paid-in-Full ledger like every
   other source (see reconcilePIFLedger) — it's a one-way door here too. */
const SP_SHARE = SELF_SHARE;        // user's share of what OATH collects on a self-pursued case
const SP_VACATE_DAYS = 75;          // a default can be vacated for 75 days after the decision
const SP_CLERK_LEAD_BDAYS = 3;      // OATH clerk must be emailed 3 business days before the hearing
const SP_CLERK_EMAIL = 'remotemanhattan@oath.nyc.gov';
const SP_PAYOUT_EMAIL = 'penaltyprocessing@OATH.nyc.gov';
const LS_SP_SEEN = 'truckNarcSPSeen';       // last-seen OATH snapshot, for "changed since last visit"
const LS_SP_SHARE = 'truckNarcSPShareReq';  // summons -> ISO time the user marked "share requested"

function spDayKey(d){ return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); }
function spNormSummons(s){
  let v = String(s == null ? '' : s).replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  if(/^\d{9}$/.test(v)) v = '0' + v;
  return v;
}
function spTicketFinderUrl(s){
  return 'https://a820-ecbticketfinder.nyc.gov/getViolationbyID.action?searchViolationObject.violationNo=' +
    encodeURIComponent(s) + '&searchViolationObject.searchType=violationNumber&submit=Search';
}
// Every summons number shown in the app is a link to that ticket on the OATH/ECB ticket finder.
// Blank summons (a complaint DEP hasn't issued one for yet) render as the fallback text, unlinked.
// stopPropagation so a link inside a clickable row/card doesn't also trigger the row's own handler.
function summonsLink(s, fallback){
  s = String(s || '').trim();
  if(!s) return esc(fallback || '');
  return `<a class="sum-link" href="${esc(spTicketFinderUrl(s))}" target="_blank" rel="noopener" title="View ticket ${esc(s)} on NYC's ticket finder" onclick="event.stopPropagation()">${esc(s)}</a>`;
}
function spOathUrl(sums){
  // ONE request for every summons. No $select on purpose: naming a column the dataset doesn't
  // have (e.g. date_judgment_docketed) is an HTTP 400 for the whole batch.
  const where = 'ticket_number in(' + sums.map(s => "'" + s + "'").join(',') + ')';
  return 'https://data.cityofnewyork.us/resource/jz4z-kudi.json?$where=' + encodeURIComponent(where) + '&$limit=1000';
}

/* NYC municipal holidays (the days the OATH clerk's office is closed). Sunday holidays move to
   Monday; Saturday ones are not moved. Edit here if the clerk's calendar differs. */
const spHolidayCache = {};
function spNthWeekday(year, month, weekday, n){
  if(n > 0){
    const first = new Date(year, month, 1);
    return new Date(year, month, 1 + ((weekday - first.getDay() + 7) % 7) + (n - 1) * 7);
  }
  const last = new Date(year, month + 1, 0);
  return new Date(year, month, last.getDate() - ((last.getDay() - weekday + 7) % 7));
}
function spHolidays(year){
  if(spHolidayCache[year]) return spHolidayCache[year];
  const set = new Set();
  const add = d => set.add(spDayKey(d));
  const fixed = (m, day) => { const d = new Date(year, m, day); if(d.getDay() === 0) d.setDate(d.getDate() + 1); add(d); };
  fixed(0, 1);                                   // New Year's Day
  add(spNthWeekday(year, 0, 1, 3));              // MLK Day
  add(spNthWeekday(year, 1, 1, 3));              // Presidents' Day
  add(spNthWeekday(year, 4, 1, -1));             // Memorial Day
  fixed(5, 19);                                  // Juneteenth
  fixed(6, 4);                                   // Independence Day
  add(spNthWeekday(year, 8, 1, 1));              // Labor Day
  add(spNthWeekday(year, 9, 1, 2));              // Columbus Day
  add(new Date(year, 10, spNthWeekday(year, 10, 1, 1).getDate() + 1)); // Election Day
  fixed(10, 11);                                 // Veterans Day
  add(spNthWeekday(year, 10, 4, 4));             // Thanksgiving
  fixed(11, 25);                                 // Christmas
  return spHolidayCache[year] = set;
}
function spIsBusinessDay(d){
  const wd = d.getDay();
  return wd !== 0 && wd !== 6 && !spHolidays(d.getFullYear()).has(spDayKey(d));
}
function spBusinessDaysBefore(date, n){
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  let left = n;
  while(left > 0){ d.setDate(d.getDate() - 1); if(spIsBusinessDay(d)) left--; }
  return d;
}

function spPick(row, ...patterns){
  for(const rk of Object.keys(row)){
    if(patterns.some(p => p.test(rk.trim()))){ const v = row[rk]; if(v !== '' && v != null) return v; }
  }
  return '';
}
function spTruthy(v){ return /^(true|yes|y|1|x|✓|✔)$/i.test(String(v || '').trim()); }
function spParseSheet(rows){
  const out = [], seen = new Set();
  for(const r of (rows || [])){
    const summons = spNormSummons(spPick(r, /^(summons|ticket)(\s*(number|#|no\.?))?$/i));
    const complaint = String(spPick(r, /^complaint(\s*(#|number|no\.?))?(\s*\(ref only\))?$/i)).trim();
    if(!summons && !complaint) continue;
    const key = summons || ('c:' + complaint);
    if(seen.has(key)) continue;
    seen.add(key);
    const status = spPick(r, /^status$/i);
    if(status && !/pursu/i.test(status)) continue; // a Status column, if present, marks inactive cases
    const prog = {
      written: spPick(r, /^written$/i), mailed: spPick(r, /^mailed$/i),
      notarized: spPick(r, /^notarized$/i), fedcap: spPick(r, /fedcap/i)
    };
    const expectedRaw = spPick(r, /^expected payout/i);
    out.push({
      key, summons, complaint,
      company: spPick(r, /^(company( name)?|legal name( \(dos\))?|respondent( \(as filed\))?)$/i),
      hearingDate: spPick(r, /^hearing date$/i),
      offense: spPick(r, /^offense$/i), code: spPick(r, /^oath code$/i), mailIn: spPick(r, /^mail-?in penalty$/i),
      plate: spPick(r, /^(license )?plate$/i),
      expected: expectedRaw === '' ? null : numFrom(expectedRaw),
      description: spPick(r, /^description/i),
      directLink: spPick(r, /^(direct link|complaint link)$/i),
      prior1: spPick(r, /^prior violation\s*#?\s*1/i), prior2: spPick(r, /^prior violation\s*#?\s*2/i),
      priorNote: spPick(r, /^prior([- ]offense)? note/i),
      likely: spPick(r, /^(what they.ll likely do|likely outcome)/i),
      hasProgress: Object.values(prog).some(v => v !== ''),
      progress: { written: spTruthy(prog.written), mailed: spTruthy(prog.mailed), notarized: spTruthy(prog.notarized), fedcap: spTruthy(prog.fedcap) }
    });
  }
  return out;
}

function spOathRow(raw){
  return {
    summons: String(raw.ticket_number || ''), _liveConfirmed: true,
    hearingStatus: raw.hearing_status || '', hearingResult: raw.hearing_result || '',
    hearingDate: raw.hearing_date || '', hearingTime: raw.hearing_time || '',
    penalty: numFrom(raw.penalty_imposed), paidAmount: numFrom(raw.paid_amount),
    balanceDue: (raw.balance_due == null || raw.balance_due === '') ? null : numFrom(raw.balance_due),
    decisionDate: raw.decision_date || raw.date_judgment_docketed || '',
    violationAmount: numFrom(raw.total_violation_amount), code: raw.charge_1_code || ''
  };
}
// Decided = OATH has ruled (any result), or the status says the case is past the hearing.
function spDecided(o){
  return !!String(o.hearingResult || '').trim() || /DEFAULT|HEARING COMPLETED|PAID IN FULL|APPEAL/i.test(o.hearingStatus || '');
}
function spPaid(o){ return isPIFText(o.hearingStatus) || (o.paidAmount || 0) > 0; }
function spStage(c, o, shareRequested){
  if(o){
    if(spPaid(o)) return shareRequested ? 'Share requested' : 'Paid';
    return spDecided(o) ? 'Decided' : 'Hearing';
  }
  if(c.progress.fedcap) return 'Filed w/ Fedcap';
  if(c.progress.notarized) return 'Notarized';
  if(c.progress.mailed) return 'Mailed';
  if(c.progress.written) return 'Written';
  return c.hasProgress ? 'Not started' : 'Awaiting OATH';
}
// The share is of the penalty collected — paid_amount also carries late fees, which aren't shared.
function spPenaltyCollected(o){
  const paid = (o && o.paidAmount) || 0;
  if(paid <= 0) return 0;
  return o.penalty > 0 ? Math.min(o.penalty, paid) : paid;
}
// "08:30:00" -> "8:30 AM" (OATH's hearing_time).
function spTimeLabel(t){
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); if(!m) return '';
  const h = +m[1]; return (h % 12 || 12) + ':' + m[2] + ' ' + (h < 12 ? 'AM' : 'PM');
}
// The OATH status as shown to the user. A RESCHEDULED case says WHEN: "RESCHEDULED → 1/25/2027 8:30 AM". If OATH's data hasn't
// posted the new date yet (it still matches the sheet, or is in the past) it says so instead of showing a stale date.
function spStatusText(v, now){
  const base = v.statusLabel;
  if(!/RESCHEDULED/i.test(base)) return base;
  const today = now ? new Date(now.getFullYear(), now.getMonth(), now.getDate()) : new Date(new Date().setHours(0,0,0,0));
  if(v.moved && v.hearing && v.hearing >= today) return base + ' → ' + fmtDateMDY(v.hearing) + (spTimeLabel(v.o && v.o.hearingTime) ? ' ' + spTimeLabel(v.o.hearingTime) : '');
  return base + ' — new date not posted yet';
}
function spBuildViews(cases, oathMap, shareReq, now){
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return cases.map(c => {
    const o = (c.summons && oathMap && oathMap[c.summons]) || null;
    // OATH's hearing date wins over the sheet's once the case is in the dataset (it moves on RESCHEDULED).
    const hearing = (o && o.hearingDate && parseDate(o.hearingDate)) || parseDate(c.hearingDate);
    const decided = !!o && spDecided(o), paid = !!o && spPaid(o);
    const requested = !!(shareReq && c.summons && shareReq[c.summons]);
    // Moved = OATH has a hearing date and it differs from the sheet's (the case was RESCHEDULED).
    const sheetHearing = c.hearingDate ? parseDate(c.hearingDate) : null;
    const moved = !!(o && o.hearingDate && sheetHearing && hearing && spDayKey(sheetHearing) !== spDayKey(hearing));
    return {
      c, o, hearing, hearingKey: hearing ? spDayKey(hearing) : '', sheetHearing, moved, decided, paid, requested,
      stage: spStage(c, o, requested),
      statusLabel: !c.summons ? 'No summons # yet' : (!o ? 'Not in OATH yet' : (o.hearingStatus || 'In OATH')),
      share: paid ? spPenaltyCollected(o) * SP_SHARE : 0,
      upcoming: !!hearing && !decided && hearing >= today,
      sig: o ? [o.hearingStatus, o.hearingResult, o.penalty, o.paidAmount, o.balanceDue, o.hearingDate, o.decisionDate].join('|') : 'none'
    };
  });
}
// Upcoming events, soonest first: the clerk email for each hearing day, the hearing day itself,
// and the end of the 75-day vacate window for each default.
function spDeadlines(views, now){
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = {};
  for(const v of views){
    if(!v.hearing || v.decided) continue;
    (days[v.hearingKey] = days[v.hearingKey] || { date: v.hearing, views: [] }).views.push(v);
  }
  const events = [];
  for(const k of Object.keys(days)){
    const d = days[k], summons = d.views.map(v => v.c.summons).filter(Boolean);
    events.push({ type: 'clerk', date: spBusinessDaysBefore(d.date, SP_CLERK_LEAD_BDAYS), hearing: d.date, count: d.views.length, summons });
    events.push({ type: 'hearing', date: d.date, count: d.views.length, summons });
  }
  for(const v of views){
    if(!v.o || !/DEFAULT/i.test((v.o.hearingStatus || '') + ' ' + (v.o.hearingResult || ''))) continue;
    const base = (v.o.decisionDate && parseDate(v.o.decisionDate)) || v.hearing;
    if(!base) continue;
    events.push({ type: 'vacate', date: new Date(base.getFullYear(), base.getMonth(), base.getDate() + SP_VACATE_DAYS), count: 1, view: v, summons: [v.c.summons] });
  }
  const rank = { clerk: 0, hearing: 1, vacate: 2 };
  return events.filter(e => e.date >= today).sort((a, b) => (a.date - b.date) || (rank[a.type] - rank[b.type]));
}
function spIdlingWindow(desc){
  const m = String(desc || '').match(/idling\s+from\s+([0-9:]+\s*[ap]m)\s+to\s+([0-9:]+\s*[ap]m)/i);
  return m ? m[1] + ' – ' + m[2] : '';
}
function spPlateOf(c){
  if(c.plate) return c.plate;
  const m = String(c.description || '').match(/license plate\s+([A-Z0-9]+)/i);
  return m ? m[1].toUpperCase() : '';
}
function spPriorLinks(c){
  return [c.prior1, c.prior2].filter(Boolean).map(text => {
    const m = String(text).match(/\b(\d{9}[A-Z]|\d{10})\b/);
    return { text, summons: m ? m[1] : '' };
  });
}
function spPayoutEmail(views, me){
  const list = views.filter(v => v.c.summons), one = list.length === 1;
  const lines = list.map(v => 'Summons ' + v.c.summons + (v.c.company ? ' — ' + v.c.company : '') +
    (v.o && v.o.paidAmount ? ' (penalty collected ' + money(spPenaltyCollected(v.o)) + ')' : ''));
  return {
    to: SP_PAYOUT_EMAIL,
    subject: one ? 'Citizen petitioner share request — Summons ' + list[0].c.summons : 'Citizen petitioner share request — ' + list.length + ' summonses',
    body: 'Hello,\n\nI am the citizen petitioner under the Citizens Air Complaint Program (NYC Admin. Code § 24-182) for the ' +
      (one ? 'summons' : 'summonses') + ' listed below, which ' + (one ? 'has' : 'have') + ' been paid. I am requesting my share of the penalty collected.\n\n' +
      lines.join('\n') + '\n\nName: ' + me.name + '\nMailing address: ' + me.address +
      '\n\nPlease let me know if you need anything further to process this.\n\nThank you,\n' + me.name
  };
}
/* The email to the OATH clerk for ONE hearing day: who you are, the summonses (each with its ticket link, summons image, the nycidling evidence page and
   the prior summonses), and a request for the remote-hearing access details. Pure so the tests cover it. `links` = complaint # -> nycidling link. */
function spClerkEmail(views, me, hearing, askEvidence){
  const list = views.filter(v => v.c.summons), one = list.length === 1;
  const day = hearing ? hearing.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : '';
  const items = list.map(v => ({ summons: v.c.summons, url: spTicketFinderUrl(v.c.summons) }));
  const intro = 'I am the citizen complainant for the following summons' + (one ? '' : 'es') + ', scheduled for hearing on ' + day + ', and I wish to appear at the hearing:';
  const ask = askEvidence ? 'Could you also let me know how I should submit my evidence (videos and photos) for the hearing?' : '';
  const sign = ['Thank you,', me.name].concat(me.phone ? [me.phone] : []);
  const e = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return {
    to: SP_CLERK_EMAIL,
    subject: 'Citizen complainant appearance, hearing ' + day,
    body: 'Hello,\n\n' + intro + '\n\n' + items.map(x => x.summons + ' - ' + x.url).join('\n') + '\n\n' + (ask ? ask + '\n\n' : '') + sign.join('\n'),
    html: '<p>Hello,</p><p>' + e(intro) + '</p><p>' + items.map(x => '<a href="' + e(x.url) + '">' + e(x.summons) + '</a>').join('<br>') + '</p>' + (ask ? '<p>' + e(ask) + '</p>' : '') + '<p>' + sign.map(e).join('<br>') + '</p>'
  };
}
// The PDF image of the summons itself (the ticket finder's own "View Image of Summons/Notice" button opens exactly this).
function spImageUrl(s){ return 'https://a820-ecbticketfinder.nyc.gov/GetViolationImage?violationNumber=' + encodeURIComponent(s); }
// Self-pursued cases NYC shows paid, as one export for the New Money tab: subject says you get 50%, body is the share request,
// and a separate block lists the summons-image links to open and attach. Pure (no DOM) so the tests cover it.
function spExportData(views, me, dateStr){
  const rows = views.filter(v => v.paid && v.c.summons && !v.requested);
  const money2 = n => '$' + (Math.round(n * 100) / 100).toFixed(2);
  const one = rows.length === 1;
  const subject = 'Complaint Payment ' + dateStr + ' - SELF-PURSUED';
  const body = 'Hello, I am the citizen who submitted the complaint for the following paid ' + (one ? 'summons' : 'summonses') +
    ' through the Citizens Air Complaint Program. I pursued ' + (one ? 'it' : 'them') + ' at OATH myself, so I believe I should be receiving 50% of the penalty and not the normal 25%. ' +
    "I've attached " + (one ? 'an image' : 'images') + ' of the summons with my information on ' + (one ? 'it' : 'them') + ' here.\n\n' +
    'Vendor Code: ' + (me.code || '') + '\n' + me.name + '\nMailing address: ' + me.address + '\n\n' + rows.map(v => v.c.summons).join('\n');
  const images = rows.map(v => v.c.summons + '  ' + spImageUrl(v.c.summons)).join('\n');
  return { rows, to: SP_PAYOUT_EMAIL, subject, body, images, count: rows.length, total: rows.reduce((t, v) => t + v.share, 0) };
}
// One batched OATH request for every summons (chunked only past 200, far beyond today's 70).
// Mutates `sp`. A summons NYC has already reported is never un-known by a later response that
// omits it, and a failed chunk leaves its last known rows in place instead of blanking them.
async function spRefreshOath(sp){
  const cases = spParseSheet(sp.sheet || []);
  const sums = [...new Set(cases.map(c => c.summons).filter(Boolean))];
  if(!sums.length) return;
  const prev = sp.oath || {}, next = {};
  for(const s of sums) if(prev[s]) next[s] = prev[s];
  let failed = 0, lastErr = null;
  for(let i = 0; i < sums.length; i += 200){
    const chunk = sums.slice(i, i + 200);
    let rows = null;
    for(let attempt = 0; attempt < 2 && rows === null; attempt++){
      try{
        const res = await fetchWithTimeout(spOathUrl(chunk), 15000);
        if(!res.ok) throw new Error('HTTP ' + res.status);
        const body = await res.json();
        if(!Array.isArray(body)) throw new Error('unexpected response');
        rows = body;
      }catch(e){ lastErr = e; }
    }
    if(rows === null){ failed += chunk.length; continue; }
    for(const raw of rows) if(raw && raw.ticket_number) next[raw.ticket_number] = spOathRow(raw);
  }
  reconcilePIFLedger(Object.values(next), Object.values(prev), []);
  sp.oath = next;
  if(failed < sums.length) sp.lastOath = new Date().toISOString();
  sp.oathError = failed
    ? 'NYC OATH lookup failed for ' + failed + ' of ' + sums.length + ' summonses (' + ((lastErr && lastErr.message) || 'network error') + ') — showing the last known status'
    : null;
}

