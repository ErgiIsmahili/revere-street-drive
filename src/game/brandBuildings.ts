import * as THREE from 'three';
import { hasShopSign } from './shopSigns';
import { BuildingData, REVERE_CITY } from '../data/revereCity';
import { getFootprintElevationRange, getTerrainHeight } from '../data/elevation';
import { heightCanvasToNormalMap, tileableFbm } from './textures';
import { isHeroLandmarkFootprint } from './heroLandmarks';
import { breathe } from './startup';

function getBuildingBaseY(b: BuildingData): { baseY: number; minY: number } {
  const elev = getFootprintElevationRange(b.p);
  return { baseY: elev.avgY + (elev.maxY - elev.avgY) * 0.45, minY: elev.minY };
}

interface BrandStyle {
  label: string;
  sub?: string;
  bg: string;
  accent: string;
  accent2?: string;
  text: string;
  fasciaHex: number;
  accentHex: number;
  wallAccentHex?: number;
  logo?:
    | 'mcdonalds'
    | 'tacobell'
    | 'dunkin'
    | 'starbucks'
    | 'target'
    | 'shell'
    | 'sunoco'
    | 'kellys'
    | 'ihop'
    | 'wendys'
    | 'marketbasket'
    | 'stopandshop'
    | 'seveneleven'
    | 'cvs'
    | 'boa'
    | 'harley'
    | 'bjs'
    | 'pearlevision'
    | 'dominos'
    | 'tdbank'
    | 'citizens'
    | 'rocklandtrust'
    | 'papajohns'
    | 'planetfitness'
    | 'staples'
    | 'autozone'
    | 'advanceauto'
    | 'valvoline'
    | 'hertz'
    | 'twistnshake'
    | 'nicksplace'
    | 'school';
  hasDriveThru?: boolean;
  hasPylon?: boolean;
  stripedAwning?: [string, string];
  signScale?: number;
}

const BRAND_STYLES: Record<string, BrandStyle> = {
  mcdonalds: {
    label: "McDonald's",
    sub: 'DRIVE-THRU · OPEN 24 HRS',
    bg: '#1c1f24',
    accent: '#ffc72c',
    accent2: '#da291c',
    text: '#ffc72c',
    fasciaHex: 0x262a30,
    accentHex: 0xffc72c,
    logo: 'mcdonalds',
    hasDriveThru: true,
    hasPylon: true,
    signScale: 1.15,
  },
  tacobell: {
    label: 'TACO BELL',
    sub: 'LIVE MÁS · DRIVE-THRU',
    bg: '#4b1e73',
    accent: '#b84dff',
    accent2: '#ec008c',
    text: '#ffffff',
    fasciaHex: 0x4b1e73,
    accentHex: 0xc052ff,
    logo: 'tacobell',
    hasDriveThru: true,
    hasPylon: true,
    signScale: 1.15,
  },
  dunkin: {
    label: "DUNKIN'",
    sub: 'COFFEE · DONUTS · DRIVE-THRU',
    bg: '#ffffff',
    accent: '#ff671f',
    accent2: '#da1884',
    text: '#ff671f',
    fasciaHex: 0xf8f6f2,
    accentHex: 0xff671f,
    logo: 'dunkin',
    hasDriveThru: true,
    hasPylon: true,
  },
  kellys: {
    label: "KELLY'S ROAST BEEF",
    sub: 'REVERE BEACH · EST. 1951',
    bg: '#b91c1c',
    accent: '#facc15',
    accent2: '#1e3a5f',
    text: '#fffaf0',
    fasciaHex: 0xb91c1c,
    accentHex: 0xfacc15,
    logo: 'kellys',
    stripedAwning: ['#b91c1c', '#f8fafc'],
    signScale: 1.25,
  },
  wendys: {
    label: "Wendy's",
    sub: 'QUALITY IS OUR RECIPE',
    bg: '#c8102e',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0x2a2f36,
    accentHex: 0xc8102e,
    logo: 'wendys',
    hasDriveThru: true,
    hasPylon: true,
  },
  popeyes: {
    label: 'POPEYES',
    sub: 'LOUISIANA KITCHEN',
    bg: '#f15a22',
    accent: '#d92626',
    accent2: '#115e4b',
    text: '#ffffff',
    fasciaHex: 0xf15a22,
    accentHex: 0xd92626,
    hasDriveThru: true,
    hasPylon: true,
  },
  starbucks: {
    label: 'STARBUCKS',
    sub: 'COFFEE & ESPRESSO',
    bg: '#1c2420',
    accent: '#00704a',
    text: '#f8fafc',
    fasciaHex: 0x1c2621,
    accentHex: 0x00704a,
    logo: 'starbucks',
    hasDriveThru: true,
  },
  ihop: {
    label: 'IHOP',
    sub: 'PANCAKES · BREAKFAST · DINER',
    bg: '#0066b2',
    accent: '#e31837',
    text: '#ffffff',
    fasciaHex: 0x0066b2,
    accentHex: 0xe31837,
    logo: 'ihop',
    hasPylon: true,
  },
  pizzahut: {
    label: 'PIZZA HUT',
    sub: 'PIZZA · WINGS · DELIVERY',
    bg: '#b81d24',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0xb81d24,
    accentHex: 0x1e2226,
  },
  uno: {
    label: 'UNO PIZZERIA & GRILL',
    sub: 'DEEP DISH PIZZA · BAR',
    bg: '#7f1d1d',
    accent: '#f5b942',
    text: '#fff8e7',
    fasciaHex: 0x7f1d1d,
    accentHex: 0xf5b942,
  },
  chilis: {
    label: "CHILI'S GRILL & BAR",
    sub: 'BURGERS · RIBS · FAJITAS',
    bg: '#b91c1c',
    accent: '#15803d',
    text: '#ffffff',
    fasciaHex: 0xb91c1c,
    accentHex: 0x15803d,
  },
  ninetynine: {
    label: 'NINETY NINE',
    sub: 'RESTAURANT & PUB',
    bg: '#14532d',
    accent: '#facc15',
    text: '#fef9c3',
    fasciaHex: 0x14532d,
    accentHex: 0xfacc15,
  },
  marketbasket: {
    label: 'MARKET BASKET',
    sub: 'MORE FOR YOUR DOLLAR',
    bg: '#f4f5f7',
    accent: '#d91f26',
    text: '#d91f26',
    fasciaHex: 0xd91f26,
    accentHex: 0xf8fafc,
    logo: 'marketbasket',
    signScale: 1.8,
  },
  stopandshop: {
    label: 'Stop & Shop',
    sub: 'FRESH GROCERY · PHARMACY',
    bg: '#5d287d',
    accent: '#78be20',
    accent2: '#f58220',
    text: '#ffffff',
    fasciaHex: 0x5d287d,
    accentHex: 0x78be20,
    logo: 'stopandshop',
    signScale: 1.7,
  },
  target: {
    label: 'TARGET',
    sub: 'EXPECT MORE · PAY LESS',
    bg: '#f8fafc',
    accent: '#cc0000',
    text: '#cc0000',
    fasciaHex: 0xcc0000,
    accentHex: 0xf8fafc,
    logo: 'target',
    signScale: 1.7,
  },
  bjs: {
    label: "BJ's WHOLESALE CLUB",
    sub: 'MEMBERSHIP WAREHOUSE',
    bg: '#cc142b',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0xcc142b,
    accentHex: 0xffffff,
    logo: 'bjs',
    signScale: 1.85,
  },
  pricerite: {
    label: 'PRICE RITE',
    sub: 'MARKETPLACE',
    bg: '#0056a4',
    accent: '#ffd100',
    text: '#ffd100',
    fasciaHex: 0x0056a4,
    accentHex: 0xffd100,
    signScale: 1.5,
  },
  burlington: {
    label: 'Burlington',
    sub: 'DEALS · BRANDS · WOW',
    bg: '#b91c1c',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0xb91c1c,
    accentHex: 0xffffff,
    signScale: 1.5,
  },
  marshalls: {
    label: 'Marshalls',
    sub: 'HOMEGOODS · APPAREL',
    bg: '#004b87',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0x004b87,
    accentHex: 0xe2e8f0,
    signScale: 1.5,
  },
  cvs: {
    label: 'CVS pharmacy',
    sub: 'HEALTH · DRIVE-THRU RX',
    bg: '#cc0000',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0xcc0000,
    accentHex: 0xffffff,
    logo: 'cvs',
    signScale: 1.3,
  },
  walgreens: {
    label: 'Walgreens',
    sub: 'PHARMACY · 24 HOURS',
    bg: '#e31837',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0xe31837,
    accentHex: 0xf8fafc,
    signScale: 1.3,
  },
  dollartree: {
    label: 'DOLLAR TREE',
    sub: 'EVERYTHING VALUE',
    bg: '#15803d',
    accent: '#84cc16',
    text: '#ffffff',
    fasciaHex: 0x15803d,
    accentHex: 0x84cc16,
    signScale: 1.3,
  },
  dollargeneral: {
    label: 'DOLLAR GENERAL',
    bg: '#111827',
    accent: '#facc15',
    text: '#facc15',
    fasciaHex: 0x111827,
    accentHex: 0xfacc15,
  },
  seveneleven: {
    label: '7-ELEVEN',
    sub: 'OPEN 24 HOURS',
    bg: '#ffffff',
    accent: '#008053',
    accent2: '#f36f21',
    text: '#ee2722',
    fasciaHex: 0x008053,
    accentHex: 0xf36f21,
    logo: 'seveneleven',
  },
  shell: {
    label: 'SHELL',
    sub: 'V-POWER NITRO+',
    bg: '#ffcf00',
    accent: '#dd1d21',
    text: '#dd1d21',
    fasciaHex: 0xffcf00,
    accentHex: 0xdd1d21,
    logo: 'shell',
    hasPylon: true,
  },
  sunoco: {
    label: 'SUNOCO',
    sub: 'APLUS · ULTRA 93',
    bg: '#005596',
    accent: '#ffd200',
    accent2: '#e31837',
    text: '#ffd200',
    fasciaHex: 0x005596,
    accentHex: 0xffd200,
    logo: 'sunoco',
    hasPylon: true,
  },
  mobil: {
    label: 'Mobil',
    sub: 'SYNERGY FUEL',
    bg: '#004b93',
    accent: '#ed1c24',
    text: '#ffffff',
    fasciaHex: 0x004b93,
    accentHex: 0xed1c24,
    hasPylon: true,
  },
  speedway: {
    label: 'Speedway',
    sub: 'FUEL · CAFE',
    bg: '#d91f26',
    accent: '#facc15',
    text: '#ffffff',
    fasciaHex: 0xd91f26,
    accentHex: 0xfacc15,
    hasPylon: true,
  },
  bjsgas: {
    label: "BJ's GAS",
    sub: 'MEMBERS FUEL',
    bg: '#cc142b',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0xcc142b,
    accentHex: 0xffffff,
    hasPylon: true,
  },
  boa: {
    label: 'Bank of America',
    sub: 'ATM · FINANCIAL CENTER',
    bg: '#d91b32',
    accent: '#012169',
    accent2: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0xd91b32,
    accentHex: 0x012169,
    logo: 'boa',
  },
  easternbank: {
    label: 'Eastern Bank',
    sub: 'DRIVE-UP ATM',
    bg: '#003b71',
    accent: '#38bdf8',
    text: '#ffffff',
    fasciaHex: 0x003b71,
    accentHex: 0x38bdf8,
  },
  tmobile: {
    label: 'T-Mobile',
    bg: '#e20074',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0xe20074,
    accentHex: 0xffffff,
  },
  verizon: {
    label: 'verizon',
    bg: '#111418',
    accent: '#cd040b',
    text: '#ffffff',
    fasciaHex: 0x111418,
    accentHex: 0xcd040b,
  },
  harley: {
    label: 'BOSTON HARLEY-DAVIDSON',
    sub: 'MOTORCYCLES · SQUIRE RD',
    bg: '#141414',
    accent: '#ff6600',
    text: '#ffffff',
    fasciaHex: 0x18181b,
    accentHex: 0xff6600,
    logo: 'harley',
    signScale: 1.4,
  },
  extraspace: {
    label: 'Extra Space Storage',
    bg: '#16a34a',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0x16a34a,
    accentHex: 0xffffff,
    signScale: 1.35,
  },
  pearlevision: {
    label: 'PEARLE VISION',
    sub: 'EYECARE · EYEWEAR',
    bg: '#0f766e',
    accent: '#e2f5f0',
    accent2: '#14b8a6',
    text: '#ffffff',
    fasciaHex: 0x0f766e,
    accentHex: 0x14b8a6,
    logo: 'pearlevision',
  },
  petco: {
    label: 'petco',
    sub: 'HEALTH + WELLNESS CO.',
    bg: '#0056a4',
    accent: '#e31837',
    text: '#ffffff',
    fasciaHex: 0x0056a4,
    accentHex: 0xe31837,
    signScale: 1.35,
  },
  rainbow: {
    label: 'Rainbow',
    sub: 'FASHION · SHOES · ACCESSORIES',
    bg: '#d91b24',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0xd91b24,
    accentHex: 0xffffff,
    signScale: 1.3,
  },
  snipes: {
    label: 'SNIPES',
    sub: 'SNEAKERS · STREETWEAR',
    bg: '#111111',
    accent: '#f97316',
    text: '#ffffff',
    fasciaHex: 0x141414,
    accentHex: 0xf97316,
    signScale: 1.25,
  },
  skechers: {
    label: 'SKECHERS',
    sub: 'WAREHOUSE OUTLET',
    bg: '#004b93',
    accent: '#38bdf8',
    text: '#ffffff',
    fasciaHex: 0x004b93,
    accentHex: 0x38bdf8,
    signScale: 1.3,
  },
  gnc: {
    label: 'GNC',
    sub: 'LIVE WELL',
    bg: '#c8102e',
    accent: '#facc15',
    text: '#ffffff',
    fasciaHex: 0xc8102e,
    accentHex: 0xfacc15,
  },
  sallybeauty: {
    label: 'SALLY BEAUTY',
    bg: '#b91c1c',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0xb91c1c,
    accentHex: 0xffffff,
  },
  subway: {
    label: 'SUBWAY',
    bg: '#008c15',
    accent: '#ffc600',
    text: '#ffffff',
    fasciaHex: 0x008c15,
    accentHex: 0xffc600,
  },
  mattress: {
    label: 'MATTRESS SUPERSTORE',
    sub: 'REVERE SHOWROOM',
    bg: '#1e3a8a',
    accent: '#f59e0b',
    text: '#ffffff',
    fasciaHex: 0x1e3a8a,
    accentHex: 0xf59e0b,
    signScale: 1.25,
  },
  santander: {
    label: 'Santander',
    sub: 'BANK · ATM',
    bg: '#ec0000',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0xec0000,
    accentHex: 0xffffff,
  },
  fedex: {
    label: 'FedEx',
    sub: 'DISTRIBUTION HUB',
    bg: '#4d148c',
    accent: '#ff6600',
    text: '#ffffff',
    fasciaHex: 0x4d148c,
    accentHex: 0xff6600,
    signScale: 1.25,
  },
  springhill: {
    label: 'SPRINGHILL SUITES',
    sub: 'MARRIOTT · REVERE BEACH',
    bg: '#1e3a5f',
    accent: '#7dd3fc',
    text: '#ffffff',
    fasciaHex: 0x1e3a5f,
    accentHex: 0x7dd3fc,
    signScale: 1.5,
  },
  fourpoints: {
    label: 'FOUR POINTS',
    sub: 'BY SHERATON · BOSTON LOGAN',
    bg: '#1d3557',
    accent: '#f59e0b',
    text: '#ffffff',
    fasciaHex: 0x1d3557,
    accentHex: 0xf59e0b,
    signScale: 1.4,
  },
  hampton: {
    label: 'Hampton Inn',
    sub: 'BY HILTON',
    bg: '#1e3a8a',
    accent: '#dc2626',
    text: '#ffffff',
    fasciaHex: 0x1e3a8a,
    accentHex: 0xdc2626,
    signScale: 1.35,
  },
  comfortinn: {
    label: 'Comfort Inn & Suites',
    bg: '#0369a1',
    accent: '#f59e0b',
    text: '#ffffff',
    fasciaHex: 0x0369a1,
    accentHex: 0xf59e0b,
    signScale: 1.3,
  },
  rodeway: {
    label: 'RODEWAY INN',
    bg: '#1e3a5f',
    accent: '#fbbf24',
    text: '#ffffff',
    fasciaHex: 0x1e3a5f,
    accentHex: 0xfbbf24,
  },
  cityhall: {
    label: 'REVERE CITY HALL',
    sub: 'CITY OF REVERE · EST. 1871',
    bg: '#232e3c',
    accent: '#e2be6e',
    text: '#faf4e6',
    fasciaHex: 0xe6e0d2,
    accentHex: 0xd4af37,
    signScale: 1.35,
  },
  library: {
    label: 'REVERE PUBLIC LIBRARY',
    sub: 'BEACH STREET · EST. 1880',
    bg: '#293440',
    accent: '#e2be6e',
    text: '#faf4e6',
    fasciaHex: 0xe6e0d2,
    accentHex: 0xc9a84c,
  },
  fire: {
    label: 'REVERE FIRE DEPT.',
    sub: 'ENGINE & LADDER COMPANY',
    bg: '#991b1b',
    accent: '#facc15',
    text: '#fffaf0',
    fasciaHex: 0x991b1b,
    accentHex: 0xfacc15,
  },
  police: {
    label: 'REVERE POLICE DEPT.',
    sub: 'PUBLIC SAFETY HEADQUARTERS',
    bg: '#172554',
    accent: '#60a5fa',
    text: '#f8fafc',
    fasciaHex: 0x172554,
    accentHex: 0x60a5fa,
  },
  newdeal: {
    label: 'NEW DEAL FRUIT',
    sub: 'ITALIAN DELI & SUBS · BROADWAY',
    bg: '#14532d',
    accent: '#dc2626',
    text: '#ffffff',
    fasciaHex: 0x14532d,
    accentHex: 0xdc2626,
    stripedAwning: ['#15803d', '#ffffff'],
  },
  missionbeach: {
    label: 'MISSION BEACH HOUSE',
    sub: 'COASTAL KITCHEN · REVERE BEACH',
    bg: '#0f384c',
    accent: '#7dd3fc',
    text: '#f0f9ff',
    fasciaHex: 0x0f384c,
    accentHex: 0x7dd3fc,
  },
  dryft: {
    label: 'DRYFT',
    sub: 'SEAFOOD · PASTA · COCKTAILS',
    bg: '#122938',
    accent: '#e2c280',
    text: '#f8fafc',
    fasciaHex: 0x122938,
    accentHex: 0xe2c280,
  },
  hookandreel: {
    label: 'HOOK & REEL',
    sub: 'CAJUN SEAFOOD & BAR',
    bg: '#881337',
    accent: '#f59e0b',
    text: '#fffbeb',
    fasciaHex: 0x881337,
    accentHex: 0xf59e0b,
  },
  fineline: {
    label: 'FINE LINE',
    sub: 'REVERE BEACH · BAR & GRILL',
    bg: '#182430',
    accent: '#38bdf8',
    text: '#f8fafc',
    fasciaHex: 0x182430,
    accentHex: 0x38bdf8,
  },
  floramos: {
    label: "FLORAMO'S RESTAURANT",
    sub: 'STEAK TIPS · RIBS · REVERE',
    bg: '#6d1d1d',
    accent: '#f5c26b',
    text: '#fff9eb',
    fasciaHex: 0x6d1d1d,
    accentHex: 0xf5c26b,
  },
  newbridge: {
    label: 'NEWBRIDGE CAFE',
    sub: 'FAMOUS STEAK TIPS · CHELSEA ST',
    bg: '#3b2419',
    accent: '#f5a642',
    text: '#fff7ec',
    fasciaHex: 0x3b2419,
    accentHex: 0xf5a642,
  },
  nicksbistro: {
    label: "NICK'S BISTRO",
    sub: 'DINING & SPIRITS · REVERE',
    bg: '#1e293b',
    accent: '#e2b866',
    text: '#f8fafc',
    fasciaHex: 0x1e293b,
    accentHex: 0xe2b866,
  },
  esquite: {
    label: 'ESQUITE TAQUERIA',
    sub: 'MEXICAN STREET FOOD',
    bg: '#0f766e',
    accent: '#f59e0b',
    text: '#fffbeb',
    fasciaHex: 0x0f766e,
    accentHex: 0xf59e0b,
  },
  vivis: {
    label: "VIVI'S TAPAS BAR",
    sub: 'SHIRLEY AVE · TAPAS & COCKTAILS',
    bg: '#4c1d95',
    accent: '#f472b6',
    text: '#fdf2f8',
    fasciaHex: 0x4c1d95,
    accentHex: 0xf472b6,
  },
  pizzeria: {
    label: 'PIZZERIA',
    sub: 'FRESH PIZZA · SUBS',
    bg: '#881b1b',
    accent: '#facc15',
    text: '#fffaf0',
    fasciaHex: 0x881b1b,
    accentHex: 0xfacc15,
    stripedAwning: ['#991b1b', '#fef3c7'],
  },
  buffet: {
    label: 'ASIAN BUFFET & GRILL',
    sub: 'HIBACHI · SUSHI · BUFFET',
    bg: '#7f1d1d',
    accent: '#fbbf24',
    text: '#fef3c7',
    fasciaHex: 0x7f1d1d,
    accentHex: 0xfbbf24,
  },
  amazon: {
    label: 'amazon',
    sub: 'REVERE LOGISTICS CENTER',
    bg: '#232f3e',
    accent: '#ff9900',
    text: '#ffffff',
    fasciaHex: 0x232f3e,
    accentHex: 0xff9900,
    signScale: 1.7,
  },
  murrays: {
    label: "MURRAY'S TAVERN",
    sub: 'CRAFT BREWS · ELEVATED EATS',
    bg: '#143326',
    accent: '#d4a64a',
    text: '#fef9e7',
    fasciaHex: 0x143326,
    accentHex: 0xd4a64a,
    stripedAwning: ['#143326', '#f5f0e1'],
  },
  volare: {
    label: 'VOLARE',
    sub: 'RESTAURANT & BAR · BROADWAY',
    bg: '#5c141d',
    accent: '#e2b857',
    text: '#fffaf0',
    fasciaHex: 0x5c141d,
    accentHex: 0xe2b857,
    stripedAwning: ['#6d1822', '#faf5e8'],
  },
  demainos: {
    label: "DeMAINO'S",
    sub: 'ITALIAN RESTAURANT · EST. 1966',
    bg: '#6e1920',
    accent: '#f5e6c8',
    text: '#fffaf0',
    fasciaHex: 0x6e1920,
    accentHex: 0xf5e6c8,
    stripedAwning: ['#6e1920', '#faf5e8'],
  },
  marina: {
    label: 'MARINA AT THE WHARF',
    sub: 'ITALIAN & SEAFOOD · NORTH SHORE',
    bg: '#16314a',
    accent: '#d9b56c',
    text: '#f8fafc',
    fasciaHex: 0x16314a,
    accentHex: 0xd9b56c,
    stripedAwning: ['#16314a', '#f8fafc'],
    signScale: 1.1,
  },
  carnaval: {
    label: 'CARNAVAL LATINO',
    sub: 'RESTAURANT & BAR',
    bg: '#7c1722',
    accent: '#f59e0b',
    text: '#fffbeb',
    fasciaHex: 0x7c1722,
    accentHex: 0xf59e0b,
  },
  dominos: {
    label: "DOMINO'S PIZZA",
    sub: 'CARRYOUT · DELIVERY · BROADWAY',
    bg: '#006491',
    accent: '#e31837',
    accent2: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0x006491,
    accentHex: 0xe31837,
    logo: 'dominos',
    signScale: 1.15,
  },
  tdbank: {
    label: 'TD BANK',
    sub: 'AMERICA\'S MOST CONVENIENT BANK',
    bg: '#008a00',
    accent: '#ffffff',
    accent2: '#005c00',
    text: '#ffffff',
    fasciaHex: 0x008a00,
    accentHex: 0xffffff,
    logo: 'tdbank',
    signScale: 1.25,
  },
  citizens: {
    label: 'Citizens Bank',
    sub: 'BANKING · ATM · BROADWAY',
    bg: '#008852',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0x008852,
    accentHex: 0xffffff,
    logo: 'citizens',
    signScale: 1.15,
  },
  rocklandtrust: {
    label: 'ROCKLAND TRUST',
    sub: 'BANK · ATM · MORTGAGE',
    bg: '#0c2340',
    accent: '#d4a64a',
    text: '#ffffff',
    fasciaHex: 0x0c2340,
    accentHex: 0xd4a64a,
    logo: 'rocklandtrust',
    signScale: 1.15,
  },
  papajohns: {
    label: "PAPA JOHN'S",
    sub: 'BETTER INGREDIENTS · BETTER PIZZA',
    bg: '#ab131b',
    accent: '#006a4e',
    accent2: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0x006a4e,
    accentHex: 0xab131b,
    logo: 'papajohns',
    signScale: 1.15,
  },
  planetfitness: {
    label: 'planet fitness',
    sub: 'THE JUDGEMENT FREE ZONE',
    bg: '#5b21b6',
    accent: '#facc15',
    text: '#ffffff',
    fasciaHex: 0x5b21b6,
    accentHex: 0xfacc15,
    logo: 'planetfitness',
    signScale: 1.65,
  },
  staples: {
    label: 'STAPLES',
    sub: 'PRINT · TECH · OFFICE SUPPLIES',
    bg: '#cc0000',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0xcc0000,
    accentHex: 0xffffff,
    logo: 'staples',
    signScale: 1.55,
  },
  stjeans: {
    label: "ST. JEAN'S CREDIT UNION",
    sub: 'COMMUNITY BANKING · ATM',
    bg: '#14325c',
    accent: '#e2b857',
    text: '#ffffff',
    fasciaHex: 0x14325c,
    accentHex: 0xe2b857,
    signScale: 1.25,
  },
  autozone: {
    label: 'AutoZone',
    sub: 'AUTO PARTS · FREE TESTING',
    bg: '#141414',
    accent: '#ff6600',
    accent2: '#e31837',
    text: '#ff6600',
    fasciaHex: 0xff6600,
    accentHex: 0xe31837,
    logo: 'autozone',
    signScale: 1.45,
  },
  advanceauto: {
    label: 'Advance Auto Parts',
    sub: 'PARTS · BATTERIES · SERVICE',
    bg: '#c8102e',
    accent: '#ffcd00',
    text: '#ffffff',
    fasciaHex: 0xc8102e,
    accentHex: 0xffcd00,
    logo: 'advanceauto',
    signScale: 1.35,
  },
  valvoline: {
    label: 'Valvoline',
    sub: 'INSTANT OIL CHANGE · DRIVE-THRU',
    bg: '#004b93',
    accent: '#e31837',
    accent2: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0x004b93,
    accentHex: 0xe31837,
    logo: 'valvoline',
    signScale: 1.2,
  },
  hertz: {
    label: 'Hertz',
    sub: 'CAR RENTAL · BOSTON LOGAN',
    bg: '#111111',
    accent: '#ffd100',
    text: '#ffd100',
    fasciaHex: 0x141414,
    accentHex: 0xffd100,
    logo: 'hertz',
    signScale: 1.45,
  },
  famousfootwear: {
    label: 'FAMOUS FOOTWEAR',
    sub: 'ATHLETIC · CASUAL SHOES',
    bg: '#c8102e',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0xc8102e,
    accentHex: 0xffffff,
    signScale: 1.35,
  },
  mattressfirm: {
    label: 'MATTRESS FIRM',
    sub: 'SLEEP EXPERTS · SHOWROOM',
    bg: '#b91c1c',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0xb91c1c,
    accentHex: 0xffffff,
    signScale: 1.3,
  },
  twistnshake: {
    label: 'TWIST & SHAKE',
    sub: 'SOFT SERVE · ICE CREAM · REVERE BEACH',
    bg: '#db2777',
    accent: '#fde047',
    accent2: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0xdb2777,
    accentHex: 0x38bdf8,
    logo: 'twistnshake',
    stripedAwning: ['#db2777', '#ffffff'],
    signScale: 1.15,
  },
  lubertos: {
    label: "LUBERTO'S PASTRY SHOP",
    sub: 'ITALIAN BAKERY · SICILIAN PIZZA',
    bg: '#14532d',
    accent: '#dc2626',
    text: '#fffaf0',
    fasciaHex: 0x14532d,
    accentHex: 0xdc2626,
    stripedAwning: ['#15803d', '#ffffff'],
    signScale: 1.15,
  },
  mannes: {
    label: "MANNE'S BAKERY",
    sub: 'FRESH BREAD · PASTRIES · PIZZA',
    bg: '#6d1824',
    accent: '#f5d08a',
    text: '#fffaf0',
    fasciaHex: 0x6d1824,
    accentHex: 0xf5d08a,
    stripedAwning: ['#7c1d28', '#faf5e8'],
    signScale: 1.1,
  },
  revere_hop: {
    label: 'REVERE HOUSE OF PIZZA',
    sub: 'PIZZA · SUBS · CALZONES · BROADWAY',
    bg: '#991b1b',
    accent: '#facc15',
    text: '#fffaf0',
    fasciaHex: 0x991b1b,
    accentHex: 0xfacc15,
    stripedAwning: ['#991b1b', '#fef3c7'],
    signScale: 1.15,
  },
  brewin: {
    label: 'BREWIN CAFE',
    sub: 'ESPRESSO · TURKISH COFFEE · WRAPS',
    bg: '#3b2416',
    accent: '#eab308',
    text: '#fef3c7',
    fasciaHex: 0x3b2416,
    accentHex: 0xeab308,
    stripedAwning: ['#4a2e1b', '#f8f1e5'],
    signScale: 1.1,
  },
  mgh: {
    label: 'MASS GENERAL',
    sub: 'BROADWAY PRIMARY CARE · REVERE',
    bg: '#003a70',
    accent: '#38bdf8',
    text: '#ffffff',
    fasciaHex: 0x003a70,
    accentHex: 0x38bdf8,
    signScale: 1.2,
  },
  staybridge: {
    label: 'STAYBRIDGE SUITES',
    sub: 'AN IHG HOTEL · BOSTON LOGAN',
    bg: '#1c355e',
    accent: '#d97706',
    text: '#ffffff',
    fasciaHex: 0x1c355e,
    accentHex: 0xd97706,
    signScale: 1.55,
  },
  perrospaisas: {
    label: 'PERROS PAISAS',
    sub: 'COLOMBIAN STREET FOOD · BEACH ST',
    bg: '#b91c1c',
    accent: '#facc15',
    text: '#fef08a',
    fasciaHex: 0xb91c1c,
    accentHex: 0xfacc15,
    stripedAwning: ['#dc2626', '#facc15'],
    signScale: 1.1,
  },
  seasidepharm: {
    label: 'SEASIDE PHARMACY',
    sub: 'PRESCRIPTIONS · SHIRLEY AVE',
    bg: '#0f766e',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0x0f766e,
    accentHex: 0x5eead4,
    signScale: 1.1,
  },
  haaswellness: {
    label: 'HAAS HEALTH & WELLNESS',
    sub: 'CITY OF REVERE FITNESS CENTER',
    bg: '#0f3d5e',
    accent: '#84cc16',
    text: '#ffffff',
    fasciaHex: 0x0f3d5e,
    accentHex: 0x84cc16,
    signScale: 1.55,
  },
  oceanside: {
    label: 'OCEANSIDE EVENTS CENTER',
    sub: 'BALLROOM · REVERE BEACH',
    bg: '#172554',
    accent: '#e2b857',
    text: '#f8fafc',
    fasciaHex: 0x172554,
    accentHex: 0xe2b857,
    signScale: 1.4,
  },
  margaritas: {
    label: 'MARGARITAS MEXICAN',
    sub: 'CANTINA · GRILL · SQUIRE RD',
    bg: '#9a3412',
    accent: '#14b8a6',
    text: '#fffbeb',
    fasciaHex: 0x9a3412,
    accentHex: 0x14b8a6,
    stripedAwning: ['#9a3412', '#fef3c7'],
    signScale: 1.3,
  },
  auto1a: {
    label: '1A AUTO WAY',
    sub: 'PRE-OWNED AUTOS · ROUTE 1A',
    bg: '#18181b',
    accent: '#dc2626',
    text: '#ffffff',
    fasciaHex: 0x18181b,
    accentHex: 0xdc2626,
    signScale: 1.2,
  },
  jennysnails: {
    label: "JENNY'S NAIL BAR",
    sub: 'MANICURE · PEDICURE · SPA',
    bg: '#881337',
    accent: '#f9a8d4',
    text: '#fff1f2',
    fasciaHex: 0x881337,
    accentHex: 0xf9a8d4,
    stripedAwning: ['#9d174d', '#fdf2f8'],
  },
  nicksplace: {
    label: "NICK'S PLACE",
    sub: 'PIZZA · ROAST BEEF · SEAFOOD · REVERE BEACH',
    bg: '#8b1e24',
    accent: '#facc15',
    accent2: '#0f2547',
    text: '#fffaf0',
    fasciaHex: 0x8b1e24,
    accentHex: 0xfacc15,
    logo: 'nicksplace',
    stripedAwning: ['#991b1b', '#fffaf0'],
    signScale: 1.3,
  },
  revere_high: {
    label: 'REVERE HIGH SCHOOL',
    sub: 'HOME OF THE PATRIOTS · 101 SCHOOL ST',
    bg: '#7f1d1d',
    accent: '#facc15',
    accent2: '#0f2547',
    text: '#ffffff',
    fasciaHex: 0x7f1d1d,
    accentHex: 0xfacc15,
    logo: 'school',
    signScale: 1.65,
  },
  school: {
    label: 'REVERE PUBLIC SCHOOLS',
    sub: 'REVERE PUBLIC SCHOOLS · EST. 1871',
    bg: '#13294b',
    accent: '#facc15',
    accent2: '#991b1b',
    text: '#ffffff',
    fasciaHex: 0x13294b,
    accentHex: 0xfacc15,
    logo: 'school',
    signScale: 1.55,
  },
  ic_school: {
    label: 'IMMACULATE CONCEPTION SCHOOL',
    sub: 'CATHOLIC EDUCATION · EST. 1888',
    bg: '#1e3a8a',
    accent: '#facc15',
    accent2: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0x1e3a8a,
    accentHex: 0xfacc15,
    logo: 'school',
    signScale: 1.45,
  },
};

/**
 * Standalone company brands that receive full bespoke true-to-photo 3D architecture
 * (instead of the generic batched commercial box from cityBuilder.ts).
 */
const BESPOKE_STANDALONE_BRANDS = new Set([
  'tacobell',
  'mcdonalds',
  'pearlevision',
  'boa',
  'easternbank',
  'dunkin',
  'ihop',
  'popeyes',
  'wendys',
  'kellys',
  'starbucks',
  'cvs',
  'walgreens',
  'marketbasket',
  'bjs',
  'pricerite',
  'seveneleven',
  'pizzahut',
  'stopandshop',
  'uno',
  'ninetynine',
  'floramos',
  'marina',
  'newbridge',
  'esquite',
  'nicksbistro',
  'murrays',
  'demainos',
  'pizzeria',
  'dollartree',
  'newdeal',
  'convenient',
  'bank',
  'dominos',
  'tdbank',
  'rocklandtrust',
  'papajohns',
  'autozone',
  'valvoline',
  'hertz',
  'twistnshake',
  'seasidepharm',
  'auto1a',
  'jennysnails',
]);

const BESPOKE_TALL_BIGBOX_BRANDS = new Set([
  'cvs',
  'walgreens',
  'marketbasket',
  'bjs',
  'pricerite',
  'stopandshop',
  'dollartree',
  'autozone',
  'hertz',
  'tdbank',
]);

/**
 * Returns true if this building is rendered as a custom true-to-photo 3D company model
 * by buildBrandedBuildings(), so cityBuilder.ts skips generic box extrusion (while keeping collision!).
 */
export function isBespokeStandaloneBrand(b: BuildingData): boolean {
  if (!b.ob || b.a === 9) return false;
  if (b.tn && b.tn.length >= 2) return false; // Multi-tenant plazas keep their exact L-shaped polygon + get 3D portals!
  if (b.br && BESPOKE_STANDALONE_BRANDS.has(b.br)) {
    const maxH = BESPOKE_TALL_BIGBOX_BRANDS.has(b.br) ? 16 : 9.5;
    if (b.h <= maxH) return true;
  }
  // Standalone local restaurants, fast food, cafes, gas marts & named 1-story retail shops
  if (b.a === 1 && b.h <= 9.5 && b.n) {
    if (b.bk === 'restaurant' || b.bk === 'fast_food' || b.bk === 'cafe' || b.bk === 'fuel') {
      return true;
    }
    if (b.bk === 'retail') return true;
  }
  return false;
}

// ============================================================================
// Procedural Architectural Material & Texture Caches (zero runtime API calls)
// ============================================================================
const signTexCache = new Map<string, THREE.CanvasTexture>();
const archMatCache = new Map<string, THREE.MeshStandardMaterial>();
const solidMatCache = new Map<string, THREE.MeshStandardMaterial>();
const basicMatCache = new Map<number, THREE.MeshBasicMaterial>();

function solidMat(hex: number, roughness = 0.5, metalness = 0.15): THREE.MeshStandardMaterial {
  const k = `${hex}|${roughness.toFixed(2)}|${metalness.toFixed(2)}`;
  let m = solidMatCache.get(k);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: hex, roughness, metalness });
    solidMatCache.set(k, m);
  }
  return m;
}

function basicMat(hex: number): THREE.MeshBasicMaterial {
  let m = basicMatCache.get(hex);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: hex });
    basicMatCache.set(hex, m);
  }
  return m;
}

/** The bumps of a wall are the same in every color, so each kind of wall is only worked out once. */
const wallBumps = new Map<string, THREE.CanvasTexture>();

function sharedBumps(kind: string, repeatX: number, repeatY: number, strength: number, height: HTMLCanvasElement): THREE.CanvasTexture {
  const key = `${kind}|${repeatX}|${repeatY}`;
  let bumps = wallBumps.get(key);
  if (!bumps) {
    bumps = heightCanvasToNormalMap(height, strength, THREE.RepeatWrapping, THREE.RepeatWrapping, true);
    bumps.repeat.set(repeatX, repeatY);
    wallBumps.set(key, bumps);
  }
  return bumps;
}

/** Stucco's speckles, which every color of it shares: lighter or darker by this much, pixel by pixel. */
let stuccoPattern: { grit: Float64Array; bumps: THREE.CanvasTexture } | null = null;

function getStuccoPattern(S: number): { grit: Float64Array; bumps: THREE.CanvasTexture } {
  if (stuccoPattern) return stuccoPattern;
  const hc = document.createElement('canvas');
  hc.width = S;
  hc.height = S;
  const hctx = hc.getContext('2d', { willReadFrequently: true })!;
  const hImg = hctx.createImageData(S, S);
  const hd = hImg.data;
  const grit = new Float64Array(S * S);
  let seed = 4201;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const blotches = tileableFbm(6, 3, 4201);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const f = blotches(x / S, y / S);
      grit[y * S + x] = (rand() - 0.5) * 14 + (f - 0.5) * 18;
      const hv = Math.max(40, Math.min(220, Math.round(128 + (f - 0.5) * 64 + (rand() - 0.5) * 28)));
      const idx = (y * S + x) * 4;
      hd[idx] = hd[idx + 1] = hd[idx + 2] = hv;
      hd[idx + 3] = 255;
    }
  }
  hctx.putImageData(hImg, 0, 0);
  // Recessed expansion joints, drawn on the color picture in the same places
  hctx.strokeStyle = '#3c3c3c';
  hctx.lineWidth = 2.5;
  hctx.beginPath();
  hctx.moveTo(0, 128);
  hctx.lineTo(S, 128);
  hctx.moveTo(128, 0);
  hctx.lineTo(128, S);
  hctx.stroke();
  stuccoPattern = { grit, bumps: sharedBumps('stucco', 3, 2, 1.5, hc) };
  return stuccoPattern;
}

function createBrickMaterial(
  baseHex: string,
  mortarHex: string,
  repeatX = 3,
  repeatY = 2
): THREE.MeshStandardMaterial {
  const key = `brick|${baseHex}|${mortarHex}|${repeatX}|${repeatY}`;
  const cached = archMatCache.get(key);
  if (cached) return cached;

  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = mortarHex;
  ctx.fillRect(0, 0, S, S);

  const hc = document.createElement('canvas');
  hc.width = S;
  hc.height = S;
  const hctx = hc.getContext('2d', { willReadFrequently: true })!;
  hctx.fillStyle = '#303030';
  hctx.fillRect(0, 0, S, S);

  const baseCol = new THREE.Color(baseHex);
  const rows = 16;
  const cols = 8;
  const bw = S / cols;
  const bh = S / rows;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (bw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const shade = 0.8 + rand() * 0.36;
      const colC = baseCol.clone().multiplyScalar(shade);
      const bx = col * bw + off + 1.5;
      const by = r * bh + 1.5;
      ctx.fillStyle = `#${colC.getHexString()}`;
      ctx.fillRect(bx, by, bw - 3, bh - 3);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(bx, by, bw - 3, 1.5);
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(bx, by + bh - 4.5, bw - 3, 1.5);

      const hv = 172 + Math.floor(rand() * 38);
      hctx.fillStyle = `rgb(${hv},${hv},${hv})`;
      hctx.fillRect(bx, by, bw - 3, bh - 3);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;

  const normalMap = sharedBumps('brick', repeatX, repeatY, 2.3, hc);

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 0.86,
    metalness: 0.04,
  });
  archMatCache.set(key, mat);
  return mat;
}

function createStuccoMaterial(baseHex: string, roughness = 0.78): THREE.MeshStandardMaterial {
  const key = `stucco|${baseHex}|${roughness}`;
  const cached = archMatCache.get(key);
  if (cached) return cached;

  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const base = new THREE.Color(baseHex);
  const img = ctx.createImageData(S, S);
  const d = img.data;

  const { grit, bumps } = getStuccoPattern(S);
  const br = Math.round(base.r * 255);
  const bg = Math.round(base.g * 255);
  const bb = Math.round(base.b * 255);
  for (let i = 0; i < grit.length; i++) {
    const idx = i * 4;
    d[idx] = Math.max(10, Math.min(250, Math.round(br + grit[i])));
    d[idx + 1] = Math.max(10, Math.min(250, Math.round(bg + grit[i])));
    d[idx + 2] = Math.max(10, Math.min(250, Math.round(bb + grit[i])));
    d[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  // Subtle recessed EIFS architectural expansion reveal joints
  ctx.strokeStyle = 'rgba(0,0,0,0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 128);
  ctx.lineTo(S, 128);
  ctx.moveTo(128, 0);
  ctx.lineTo(128, S);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.anisotropy = 8;

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    normalMap: bumps,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness,
    metalness: 0.05,
  });
  archMatCache.set(key, mat);
  return mat;
}

function createWoodSlatMaterial(baseHex = '#a66b3c', repeatX = 4): THREE.MeshStandardMaterial {
  const key = `wood|${baseHex}|${repeatX}`;
  const cached = archMatCache.get(key);
  if (cached) return cached;

  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;

  const hc = document.createElement('canvas');
  hc.width = S;
  hc.height = S;
  const hctx = hc.getContext('2d', { willReadFrequently: true })!;

  const base = new THREE.Color(baseHex);
  const slats = 16;
  const sw = S / slats;
  let seed = 9187;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < slats; i++) {
    const shade = 0.8 + rand() * 0.36;
    const col = base.clone().multiplyScalar(shade);
    ctx.fillStyle = `#${col.getHexString()}`;
    ctx.fillRect(i * sw, 0, sw - 2, S);
    // Fine vertical cedar wood grain fibers
    for (let gx = 1; gx < sw - 3; gx += 2.5) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,220,170,0.08)' : 'rgba(40,18,6,0.1)';
      ctx.fillRect(i * sw + gx, 0, 1.2, S);
    }
    ctx.fillStyle = 'rgba(25,12,4,0.48)';
    ctx.fillRect((i + 1) * sw - 2, 0, 2, S);

    hctx.fillStyle = '#c8c8c8';
    hctx.fillRect(i * sw, 0, sw - 2, S);
    hctx.fillStyle = '#242424';
    hctx.fillRect((i + 1) * sw - 2, 0, 2, S);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, 1);
  tex.anisotropy = 8;

  const normalMap = sharedBumps('wood', repeatX, 1, 2.2, hc);

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.72,
    metalness: 0.05,
  });
  archMatCache.set(key, mat);
  return mat;
}

function createRibbedPanelMaterial(
  baseHex: string,
  lineHex: string,
  repeatX = 5
): THREE.MeshStandardMaterial {
  const key = `rib|${baseHex}|${lineHex}|${repeatX}`;
  const cached = archMatCache.get(key);
  if (cached) return cached;

  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, S, S);

  const hc = document.createElement('canvas');
  hc.width = S;
  hc.height = S;
  const hctx = hc.getContext('2d', { willReadFrequently: true })!;
  hctx.fillStyle = '#a0a0a0';
  hctx.fillRect(0, 0, S, S);

  for (let x = 0; x < S; x += 16) {
    ctx.fillStyle = lineHex;
    ctx.fillRect(x, 0, 4, S);
    ctx.fillStyle = 'rgba(255,255,255,0.24)';
    ctx.fillRect(x + 4, 0, 3, S);
    hctx.fillStyle = '#383838';
    hctx.fillRect(x, 0, 4, S);
    hctx.fillStyle = '#e0e0e0';
    hctx.fillRect(x + 4, 0, 12, S);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, 1);
  tex.anisotropy = 8;

  const normalMap = sharedBumps('rib', repeatX, 1, 2.0, hc);

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.44,
    metalness: 0.32,
  });
  archMatCache.set(key, mat);
  return mat;
}

function createStripedAwningMaterial(colA: string, colB: string): THREE.MeshStandardMaterial {
  const key = `stripe|${colA}|${colB}`;
  const cached = archMatCache.get(key);
  if (cached) return cached;

  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const stripes = 12;
  const sw = 256 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? colA : colB;
    ctx.fillRect(i * sw, 0, sw + 0.5, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.76, metalness: 0.04 });
  archMatCache.set(key, mat);
  return mat;
}

function createStorefrontGlassMaterial(
  frameHex: string,
  interiorTop: string,
  interiorBot: string,
  bays = 4,
  withDoubleDoor = true
): THREE.MeshStandardMaterial {
  const key = `glass|${frameHex}|${interiorTop}|${interiorBot}|${bays}|${withDoubleDoor}`;
  const cached = archMatCache.get(key);
  if (cached) return cached;

  const W = 512;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(0.5, 0.5);

  // Warm illuminated interior gradient behind reflective storefront glazing
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, interiorTop);
  grad.addColorStop(0.55, interiorBot);
  grad.addColorStop(1, '#1e2630');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle ceiling downlight glow bands inside store
  for (let i = 0; i < bays; i++) {
    const cx = ((i + 0.5) / bays) * W;
    const rg = ctx.createRadialGradient(cx, 54, 6, cx, 64, 64);
    rg.addColorStop(0, 'rgba(255,248,220,0.45)');
    rg.addColorStop(1, 'rgba(255,248,220,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(cx - 64, 0, 128, 130);
  }

  // Diagonal sky reflection highlight across glass panes
  ctx.fillStyle = 'rgba(186, 224, 255, 0.17)';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(W * 0.45, 0);
  ctx.lineTo(W * 0.15, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(W * 0.58, 0);
  ctx.lineTo(W * 0.78, 0);
  ctx.lineTo(W * 0.48, H);
  ctx.lineTo(W * 0.34, H);
  ctx.closePath();
  ctx.fill();

  // Commercial aluminum mullions & horizontal transom bar
  ctx.fillStyle = frameHex;
  ctx.fillRect(0, 0, W, 12);
  ctx.fillRect(0, H - 14, W, 14);
  ctx.fillRect(0, 52, W, 8);
  for (let i = 0; i <= bays; i++) {
    const x = Math.round((i / bays) * (W - 10));
    ctx.fillRect(x, 0, 10, H);
  }

  // Optional commercial glass entrance double doors in center bay
  if (withDoubleDoor) {
    const dw = Math.min(130, W * 0.34);
    const dx = (W - dw) * 0.5;
    ctx.strokeStyle = frameHex;
    ctx.lineWidth = 10;
    ctx.strokeRect(dx, 56, dw, H - 62);
    ctx.fillStyle = frameHex;
    ctx.fillRect(W * 0.5 - 4, 56, 8, H - 62);
    // Silver commercial push bars / door handles
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(dx + 14, H * 0.62, dw * 0.34, 7);
    ctx.fillRect(W * 0.5 + 10, H * 0.62, dw * 0.34, 7);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.16,
    metalness: 0.48,
    emissive: new THREE.Color(interiorBot),
    emissiveIntensity: 0.18,
  });
  archMatCache.set(key, mat);
  return mat;
}

function createNorthgatePylonTexture(): THREE.CanvasTexture {
  const key = 'northgate_pylon_v1';
  const cached = signTexCache.get(key);
  if (cached) return cached;

  const W = 384;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;

  ctx.fillStyle = '#f3f5f8';
  ctx.fillRect(0, 0, W, H);

  // Iconic green Northgate scalloped top crown (from actual 339 Squire Rd photo!)
  ctx.fillStyle = '#2e7d54';
  ctx.fillRect(0, 0, W, 118);
  ctx.fillStyle = '#1b5e3c';
  ctx.fillRect(0, 108, W, 12);

  // Classic bold red NORTHGATE header band
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(14, 24, W - 28, 76);
  ctx.strokeStyle = '#c8102e';
  ctx.lineWidth = 5;
  ctx.strokeRect(14, 24, W - 28, 76);
  ctx.fillStyle = '#c8102e';
  ctx.font = '900 46px Impact, "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('NORTHGATE', W * 0.5, 64);

  // White tenant directory board underneath
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 6;
  ctx.strokeRect(16, 134, W - 32, 356);

  const tenants: [string, string][] = [
    ['Burlington', '#b91c1c'],
    ['CVS pharmacy', '#cc0000'],
    ['petco', '#0056a4'],
    ['Bank of America', '#012169'],
    ['MARKET BASKET', '#d91f26'],
    ['TACO BELL · McDONALD’S', '#4b1e73'],
  ];
  tenants.forEach(([name, col], idx) => {
    const y = 172 + idx * 54;
    ctx.fillStyle = col;
    ctx.font = idx === 0 ? '900 34px Georgia, serif' : '900 24px sans-serif';
    ctx.fillText(name, W * 0.5, y);
    if (idx < tenants.length - 1) {
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(36, y + 26, W - 72, 2);
    }
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  signTexCache.set(key, tex);
  return tex;
}

function createBrandSignTexture(label: string, style: BrandStyle): THREE.CanvasTexture {
  const key = `${label}|${style.bg}|${style.accent}|${style.logo ?? ''}`;
  const cached = signTexCache.get(key);
  if (cached) return cached;

  const W = 512;
  const H = 128;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(0.5, 0.5);

  ctx.fillStyle = style.bg;
  ctx.fillRect(0, 0, W, H);

  const sheen = ctx.createLinearGradient(0, 0, 0, H);
  sheen.addColorStop(0, 'rgba(255,255,255,0.16)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = style.accent;
  ctx.fillRect(0, 0, W, 10);
  ctx.fillStyle = style.accent2 ?? style.accent;
  ctx.fillRect(0, H - 10, W, 10);

  let textStartX = W * 0.5;
  if (style.logo) {
    textStartX = W * 0.56;
    ctx.save();
    if (style.logo === 'mcdonalds') {
      ctx.strokeStyle = '#ffc72c';
      ctx.lineWidth = 11;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(30, 96);
      ctx.quadraticCurveTo(46, 18, 62, 74);
      ctx.quadraticCurveTo(78, 18, 94, 96);
      ctx.stroke();
    } else if (style.logo === 'tacobell') {
      ctx.fillStyle = '#e879f9';
      ctx.beginPath();
      ctx.arc(62, 58, 30, Math.PI, 0);
      ctx.lineTo(96, 86);
      ctx.lineTo(28, 86);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(62, 90, 9, 0, Math.PI * 2);
      ctx.fill();
    } else if (style.logo === 'pearlevision') {
      // Crisp Pearle Vision eyeglasses emblem!
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(44, 64, 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(84, 64, 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(60, 62);
      ctx.lineTo(68, 62);
      ctx.stroke();
    } else if (style.logo === 'dunkin') {
      ctx.fillStyle = '#ff671f';
      ctx.fillRect(42, 42, 36, 48);
      ctx.fillStyle = '#da1884';
      ctx.fillRect(38, 34, 44, 10);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 18px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('DD', 60, 72);
    } else if (style.logo === 'starbucks') {
      ctx.fillStyle = '#00704a';
      ctx.beginPath();
      ctx.arc(62, 64, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(62, 64, 24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(62, 60, 9, 0, Math.PI * 2);
      ctx.fill();
    } else if (style.logo === 'target') {
      ctx.fillStyle = '#cc0000';
      ctx.beginPath();
      ctx.arc(64, 64, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(64, 64, 21, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#cc0000';
      ctx.beginPath();
      ctx.arc(64, 64, 10, 0, Math.PI * 2);
      ctx.fill();
    } else if (style.logo === 'shell') {
      ctx.fillStyle = '#dd1d21';
      ctx.beginPath();
      ctx.arc(64, 68, 34, Math.PI, 0);
      ctx.lineTo(84, 96);
      ctx.lineTo(44, 96);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffcf00';
      ctx.beginPath();
      ctx.arc(64, 68, 25, Math.PI, 0);
      ctx.lineTo(76, 90);
      ctx.lineTo(52, 90);
      ctx.closePath();
      ctx.fill();
    } else if (style.logo === 'sunoco') {
      ctx.fillStyle = '#ffd200';
      ctx.beginPath();
      ctx.moveTo(64, 24);
      ctx.lineTo(100, 64);
      ctx.lineTo(64, 104);
      ctx.lineTo(28, 64);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e31837';
      ctx.fillRect(36, 56, 56, 14);
    } else if (style.logo === 'stopandshop') {
      const cols = ['#e31837', '#f58220', '#78be20', '#facc15'];
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = cols[i];
        ctx.beginPath();
        ctx.arc(44 + (i % 2) * 28, 50 + Math.floor(i / 2) * 28, 13, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (style.logo === 'marketbasket') {
      for (let r = 0; r < 3; r++) {
        for (let cc = 0; cc < 3; cc++) {
          ctx.fillStyle = (r + cc) % 2 === 0 ? '#d91f26' : '#ffffff';
          ctx.fillRect(32 + cc * 20, 34 + r * 20, 20, 20);
        }
      }
    } else if (style.logo === 'seveneleven') {
      ctx.fillStyle = '#008053';
      ctx.fillRect(32, 26, 60, 76);
      ctx.fillStyle = '#f36f21';
      ctx.font = '900 56px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('7', 62, 66);
    } else if (style.logo === 'cvs') {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(52, 54, 16, 0, Math.PI * 2);
      ctx.arc(74, 54, 16, 0, Math.PI * 2);
      ctx.moveTo(37, 59);
      ctx.lineTo(63, 94);
      ctx.lineTo(89, 59);
      ctx.fill();
    } else if (style.logo === 'boa') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(26, 36, 70, 56);
      ctx.fillStyle = '#e31837';
      ctx.fillRect(32, 42, 58, 9);
      ctx.fillRect(40, 58, 50, 9);
      ctx.fillStyle = '#012169';
      ctx.fillRect(32, 74, 58, 9);
    } else if (style.logo === 'harley') {
      ctx.fillStyle = '#ff6600';
      ctx.fillRect(26, 46, 74, 34);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.strokeRect(26, 46, 74, 34);
    } else if (style.logo === 'ihop') {
      ctx.strokeStyle = '#e31837';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(62, 54, 28, 0.25, Math.PI - 0.25);
      ctx.stroke();
    } else if (style.logo === 'kellys') {
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(62, 64, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#b91c1c';
      ctx.font = '900 30px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('K', 62, 66);
    } else if (style.logo === 'wendys') {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(62, 64, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c8102e';
      ctx.font = '900 34px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('W', 62, 66);
    } else if (style.logo === 'bjs') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(28, 34, 66, 60);
      ctx.fillStyle = '#cc142b';
      ctx.font = '900 32px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText("BJ's", 61, 66);
    } else if (style.logo === 'dominos') {
      // Iconic tilted red & royal-blue Domino's tile with white pips!
      ctx.translate(62, 64);
      ctx.rotate(-Math.PI / 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-34, -19, 68, 38);
      ctx.fillStyle = '#e31837';
      ctx.fillRect(-31, -16, 29, 32);
      ctx.fillStyle = '#006491';
      ctx.fillRect(2, -16, 29, 32);
      ctx.fillStyle = '#ffffff';
      for (const [px, py] of [[-16, 0], [11, -7], [22, 7]]) {
        ctx.beginPath();
        ctx.arc(px, py, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (style.logo === 'tdbank') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(26, 28, 72, 72);
      ctx.fillStyle = '#008a00';
      ctx.fillRect(32, 34, 60, 60);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 36px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('TD', 62, 66);
    } else if (style.logo === 'citizens') {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(62, 64, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#008852';
      ctx.font = '900 38px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('C', 62, 66);
    } else if (style.logo === 'rocklandtrust') {
      ctx.fillStyle = '#d4a64a';
      ctx.beginPath();
      ctx.moveTo(62, 24);
      ctx.lineTo(94, 42);
      ctx.lineTo(88, 86);
      ctx.lineTo(62, 102);
      ctx.lineTo(36, 86);
      ctx.lineTo(30, 42);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#0c2340';
      ctx.font = '900 28px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('RT', 62, 65);
    } else if (style.logo === 'papajohns') {
      ctx.fillStyle = '#006a4e';
      ctx.beginPath();
      ctx.arc(62, 64, 32, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 28px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('PJ', 62, 66);
    } else if (style.logo === 'planetfitness') {
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(62, 64, 33, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#5b21b6';
      ctx.font = '900 32px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('pf', 62, 66);
    } else if (style.logo === 'staples') {
      // Iconic bent red/white staple arch
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(36, 92);
      ctx.lineTo(36, 48);
      ctx.quadraticCurveTo(36, 32, 54, 32);
      ctx.lineTo(84, 32);
      ctx.lineTo(84, 62);
      ctx.stroke();
    } else if (style.logo === 'autozone') {
      // Bold slanted orange/red AutoZone speed bars
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i < 2 ? '#e31837' : '#ff6600';
        const sx = 24 + i * 16;
        ctx.beginPath();
        ctx.moveTo(sx + 10, 30);
        ctx.lineTo(sx + 22, 30);
        ctx.lineTo(sx + 10, 96);
        ctx.lineTo(sx - 2, 96);
        ctx.closePath();
        ctx.fill();
      }
    } else if (style.logo === 'advanceauto') {
      ctx.fillStyle = '#ffcd00';
      ctx.beginPath();
      ctx.moveTo(28, 92);
      ctx.lineTo(54, 30);
      ctx.lineTo(94, 30);
      ctx.lineTo(68, 92);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#111111';
      ctx.font = '900 36px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('A', 61, 64);
    } else if (style.logo === 'valvoline') {
      // Iconic red-and-blue Valvoline V emblem
      ctx.fillStyle = '#e31837';
      ctx.beginPath();
      ctx.moveTo(26, 34);
      ctx.lineTo(48, 34);
      ctx.lineTo(66, 94);
      ctx.lineTo(52, 94);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(96, 34);
      ctx.lineTo(74, 34);
      ctx.lineTo(58, 94);
      ctx.lineTo(70, 94);
      ctx.closePath();
      ctx.fill();
    } else if (style.logo === 'hertz') {
      ctx.fillStyle = '#ffd100';
      ctx.fillRect(24, 34, 76, 60);
      ctx.fillStyle = '#111111';
      ctx.font = 'italic 900 36px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('H', 62, 66);
    } else if (style.logo === 'twistnshake') {
      // Beachside soft-serve cone emblem
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(46, 64);
      ctx.lineTo(78, 64);
      ctx.lineTo(62, 102);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(62, 54, 18, 0, Math.PI * 2);
      ctx.arc(62, 38, 12, 0, Math.PI * 2);
      ctx.fill();
    } else if (style.logo === 'nicksplace') {
      // Classic Revere Beach gold-rimmed crimson oval crest with bold script N
      ctx.fillStyle = '#0f2547';
      ctx.beginPath();
      ctx.arc(62, 64, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.font = 'italic 900 42px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('N', 62, 66);
    } else if (style.logo === 'school') {
      // Academic / Revere Patriots crimson-navy-gold crest shield with star
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(30, 30);
      ctx.lineTo(94, 30);
      ctx.lineTo(94, 66);
      ctx.quadraticCurveTo(94, 92, 62, 104);
      ctx.quadraticCurveTo(30, 92, 30, 66);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = style.accent2 || '#7f1d1d';
      ctx.beginPath();
      ctx.moveTo(36, 36);
      ctx.lineTo(88, 36);
      ctx.lineTo(88, 64);
      ctx.quadraticCurveTo(88, 86, 62, 97);
      ctx.quadraticCurveTo(36, 86, 36, 64);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 32px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('R', 62, 64);
    }
    ctx.restore();
  }

  const maxTextW = style.logo ? 360 : 460;
  let fontSize = 46;
  ctx.font = `900 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  while (ctx.measureText(label).width > maxTextW && fontSize > 13) {
    fontSize -= 2;
    ctx.font = `900 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  }
  ctx.fillStyle = style.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, textStartX, style.sub ? 54 : 64);

  if (style.sub) {
    ctx.fillStyle = style.logo === 'dunkin' ? '#da1884' : style.accent;
    ctx.font = '700 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(style.sub, textStartX, 98);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  signTexCache.set(key, tex);
  return tex;
}

function createGasPricePylonTexture(style: BrandStyle): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 320;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = style.bg;
  ctx.fillRect(0, 0, 160, 120);
  ctx.fillStyle = style.text;
  ctx.font = '900 30px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(style.label.slice(0, 8), 80, 62);

  ctx.fillStyle = '#11161d';
  ctx.fillRect(0, 120, 160, 200);
  ctx.strokeStyle = style.accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 152, 312);

  const prices = [
    ['REG', '3.19', '#4ade80'],
    ['MID', '3.59', '#facc15'],
    ['PREM', '3.89', '#f87171'],
  ];
  prices.forEach(([grade, price, col], i) => {
    const y = 158 + i * 56;
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 16px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(grade, 16, y);
    ctx.fillStyle = col;
    ctx.font = '900 28px monospace';
    ctx.textAlign = 'right';
    ctx.fillText(price, 146, y);
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getFallbackLocalStyle(name: string, bk?: string): BrandStyle {
  const lower = name.toLowerCase();
  if (lower.includes('diner')) {
    return {
      label: name.toUpperCase(),
      sub: 'CLASSIC DINER · REVERE',
      bg: '#991b1b',
      accent: '#e2e8f0',
      text: '#ffffff',
      fasciaHex: 0x991b1b,
      accentHex: 0xe2e8f0,
      stripedAwning: ['#991b1b', '#f8fafc'],
    };
  }
  if (lower.includes('fish') || lower.includes('seafood') || lower.includes('marina') || lower.includes('wharf')) {
    return {
      label: name.toUpperCase(),
      sub: 'FRESH SEAFOOD · REVERE',
      bg: '#0c3b5e',
      accent: '#7dd3fc',
      text: '#f0f9ff',
      fasciaHex: 0x0c3b5e,
      accentHex: 0x38bdf8,
      stripedAwning: ['#0c3b5e', '#f8fafc'],
    };
  }
  if (
    lower.includes('pizza') ||
    lower.includes('italian') ||
    lower.includes('ristorante') ||
    lower.includes('bistro')
  ) {
    return {
      label: name.toUpperCase(),
      sub: 'REVERE, MA · ITALIAN & PIZZA',
      bg: '#7f1d1d',
      accent: '#f5c26b',
      text: '#fffaf0',
      fasciaHex: 0x7f1d1d,
      accentHex: 0xf5c26b,
      stripedAwning: ['#8b1e24', '#faf3e0'],
    };
  }
  if (lower.includes('lounge') || lower.includes('bar') || lower.includes('tavern') || lower.includes('grill')) {
    return {
      label: name.toUpperCase(),
      sub: 'BAR & GRILL · REVERE',
      bg: '#1c2430',
      accent: '#d9a441',
      text: '#fef9e7',
      fasciaHex: 0x1c2430,
      accentHex: 0xd9a441,
      stripedAwning: ['#1c2430', '#e5c17b'],
    };
  }
  if (lower.includes('liquor') || lower.includes('wine') || lower.includes('spirits')) {
    return {
      label: name.toUpperCase(),
      sub: 'WINES & SPIRITS',
      bg: '#3f1d2b',
      accent: '#e2b857',
      text: '#fdf4f6',
      fasciaHex: 0x3f1d2b,
      accentHex: 0xe2b857,
    };
  }
  if (lower.includes('market') || lower.includes('fruit') || lower.includes('mart') || lower.includes('grocery')) {
    return {
      label: name.toUpperCase(),
      sub: 'MARKET & PROVISIONS',
      bg: '#166534',
      accent: '#facc15',
      text: '#f0fdf4',
      fasciaHex: 0x166534,
      accentHex: 0xfacc15,
      stripedAwning: ['#166534', '#f8fafc'],
    };
  }
  if (bk === 'cafe' || lower.includes('cafe') || lower.includes('coffee') || lower.includes('espresso') || lower.includes('bakery')) {
    return {
      label: name.toUpperCase(),
      sub: 'COFFEE & BAKERY · REVERE',
      bg: '#3b2419',
      accent: '#f5a642',
      text: '#fff7ec',
      fasciaHex: 0x3b2419,
      accentHex: 0xf5a642,
      stripedAwning: ['#4a2e20', '#fef3c7'],
    };
  }
  if (bk === 'restaurant' || bk === 'fast_food') {
    return {
      label: name.toUpperCase(),
      sub: 'LOCAL EATS · REVERE',
      bg: '#144536',
      accent: '#f0cf7b',
      text: '#fffaf0',
      fasciaHex: 0x144536,
      accentHex: 0xf0cf7b,
      stripedAwning: ['#144536', '#f7f3e8'],
    };
  }
  if (bk === 'civic' || bk === 'school') {
    return {
      label: name.toUpperCase(),
      sub: 'CITY OF REVERE',
      bg: '#23303e',
      accent: '#e2be6e',
      text: '#faf4e6',
      fasciaHex: 0x23303e,
      accentHex: 0xe2be6e,
    };
  }
  return {
    label: name.toUpperCase(),
    sub: 'REVERE, MA',
    bg: '#1c2c40',
    accent: '#93c5fd',
    text: '#f8fafc',
    fasciaHex: 0x1c2c40,
    accentHex: 0x38bdf8,
  };
}

interface WallEdge {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  mx: number;
  mz: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  len: number;
}

function getBuildingEdges(pts: [number, number][]): WallEdge[] {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const ccw = area > 0 ? pts : [...pts].reverse();
  const edges: WallEdge[] = [];
  for (let i = 0; i < ccw.length; i++) {
    const a = ccw[i];
    const b = ccw[(i + 1) % ccw.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 2.2) continue;
    edges.push({
      ax: a[0],
      az: a[1],
      bx: b[0],
      bz: b[1],
      mx: (a[0] + b[0]) * 0.5,
      mz: (a[1] + b[1]) * 0.5,
      tx: dx / len,
      tz: dz / len,
      nx: dz / len,
      nz: -dx / len,
      len,
    });
  }
  return edges;
}

function pickFrontEdge(edges: WallEdge[], faceAngle?: number): WallEdge | null {
  if (edges.length === 0) return null;
  const fx = faceAngle !== undefined ? Math.sin(faceAngle) : 0;
  const fz = faceAngle !== undefined ? Math.cos(faceAngle) : 1;
  let best = edges[0];
  let bestScore = -Infinity;
  for (const e of edges) {
    const score = (e.nx * fx + e.nz * fz) * 10 + Math.min(e.len, 24) * 0.25;
    if (score > bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return best;
}

function projectTenantToWall(
  edges: WallEdge[],
  tx: number,
  tz: number,
  faceAngle?: number
): { x: number; z: number; nx: number; nz: number; maxW: number } | null {
  if (edges.length === 0) return null;
  const fx = faceAngle !== undefined ? Math.sin(faceAngle) : 0;
  const fz = faceAngle !== undefined ? Math.cos(faceAngle) : 1;
  let bestDist = Infinity;
  let bestHit: { x: number; z: number; nx: number; nz: number; maxW: number } | null = null;
  for (const e of edges) {
    if (e.len < 6) continue;
    const ex = e.bx - e.ax;
    const ez = e.bz - e.az;
    const l2 = ex * ex + ez * ez;
    let t = l2 > 1e-4 ? ((tx - e.ax) * ex + (tz - e.az) * ez) / l2 : 0.5;
    t = Math.max(0.12, Math.min(0.88, t));
    const px = e.ax + ex * t;
    const pz = e.az + ez * t;
    const facePenalty = e.nx * fx + e.nz * fz > -0.25 ? 0 : 14;
    const d = Math.hypot(tx - px, tz - pz) + facePenalty;
    if (d < bestDist) {
      bestDist = d;
      bestHit = { x: px, z: pz, nx: e.nx, nz: e.nz, maxW: Math.min(e.len * 0.45, 16) };
    }
  }
  return bestHit;
}

/**
 * Computes a street-oriented local frame from b.ob = [cx, cz, ux, uz, hl, hw] and b.f
 * so that local +Z ALWAYS faces the street/parking-lot front (`frontW` wide along X, `sideD` deep along Z).
 */
function createStreetFacingFrame(b: BuildingData): {
  group: THREE.Group;
  W: number;
  D: number;
  H: number;
} {
  const [cx, cz, ux, uz, hl, hw] = b.ob!;
  const baseYaw = Math.atan2(ux, uz);
  const fx = b.f !== undefined ? Math.sin(b.f) : ux;
  const fz = b.f !== undefined ? Math.cos(b.f) : uz;

  // Candidate local outward normals in world coords for the 4 sides of the OBB
  const candidates: { extraYaw: number; nx: number; nz: number; w: number; d: number }[] = [
    { extraYaw: 0, nx: ux, nz: uz, w: hw * 2, d: hl * 2 },
    { extraYaw: Math.PI, nx: -ux, nz: -uz, w: hw * 2, d: hl * 2 },
    { extraYaw: Math.PI / 2, nx: uz, nz: -ux, w: hl * 2, d: hw * 2 },
    { extraYaw: -Math.PI / 2, nx: -uz, nz: ux, w: hl * 2, d: hw * 2 },
  ];

  let best = candidates[0];
  let bestScore = -Infinity;
  for (const cand of candidates) {
    const dot = cand.nx * fx + cand.nz * fz;
    // Prefer street-facing side; slightly prefer wider storefront when nearly tied
    const score = dot * 10 + Math.min(cand.w, 30) * 0.06;
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  const { baseY, minY } = getBuildingBaseY(b);
  const W = Math.max(3.6, best.w);
  const D = Math.max(3.4, best.d);
  const H = Math.max(3.2, b.h);
  const group = new THREE.Group();
  group.position.set(cx, baseY, cz);
  group.rotation.y = baseYaw + best.extraYaw;

  // Solid poured-concrete foundation plinth extending into hillside so slopes never reveal gaps
  const skirtH = Math.max(1.2, baseY - minY + 2.0);
  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(W + 0.14, skirtH, D + 0.14),
    new THREE.MeshStandardMaterial({ color: 0x7b7a75, roughness: 0.94, metalness: 0.04 })
  );
  plinth.position.y = -skirtH * 0.5 + 0.06;
  group.add(plinth);

  return { group, W, D, H };
}

function addLocalSign(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  rotY: number,
  signW: number,
  signH: number,
  label: string,
  style: BrandStyle
): void {
  const h = new THREE.Group();
  h.position.set(x, y, z);
  h.rotation.y = rotY;
  const tex = createBrandSignTexture(label, style);
  const back = new THREE.Mesh(
    new THREE.BoxGeometry(signW + 0.18, signH + 0.14, 0.2),
    new THREE.MeshStandardMaterial({ color: style.fasciaHex, roughness: 0.45, metalness: 0.2 })
  );
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(signW, signH),
    new THREE.MeshBasicMaterial({ map: tex })
  );
  face.position.z = 0.11;
  h.add(back, face);
  parent.add(h);
}

function addDriveThruCanopy(
  parent: THREE.Group,
  x: number,
  z: number,
  sideSign: 1 | -1,
  canopyH: number,
  roofHex: number,
  trimHex: number,
  emissive = false
): void {
  const dtMat = new THREE.MeshStandardMaterial({ color: roofHex, roughness: 0.45, metalness: 0.35 });
  const trimMat = emissive
    ? new THREE.MeshBasicMaterial({ color: trimHex })
    : new THREE.MeshStandardMaterial({ color: trimHex, roughness: 0.35, metalness: 0.2 });
  const postMat = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.45, metalness: 0.55 });

  const overhang = 3.0;
  const len = 5.4;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(overhang, 0.24, len), dtMat);
  roof.position.set(x + sideSign * (overhang * 0.5), canopyH, z);
  roof.castShadow = true;
  const trim = new THREE.Mesh(new THREE.BoxGeometry(overhang + 0.08, 0.14, len + 0.08), trimMat);
  trim.position.set(x + sideSign * (overhang * 0.5), canopyH + 0.15, z);
  const light = new THREE.Mesh(
    new THREE.PlaneGeometry(overhang - 0.5, len - 0.6),
    new THREE.MeshBasicMaterial({ color: 0xfff8e7 })
  );
  light.rotation.x = Math.PI / 2;
  light.position.set(x + sideSign * (overhang * 0.5), canopyH - 0.13, z);

  // Illuminated drive-thru menu board kiosk just behind the pickup window
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 2.0, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x161b22, roughness: 0.4 })
  );
  board.position.set(x + sideSign * 2.4, 1.45, z - 3.6);
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 1.5),
    new THREE.MeshBasicMaterial({ color: 0xfef3c7 })
  );
  screen.position.set(x + sideSign * 2.56, 1.5, z - 3.6);
  screen.rotation.y = sideSign > 0 ? Math.PI / 2 : -Math.PI / 2;

  // Yellow clearance steel bollards
  const bollardGeom = new THREE.CylinderGeometry(0.1, 0.1, 1.05, 8);
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45 });
  for (const bz of [-2.3, 2.3]) {
    const bol = new THREE.Mesh(bollardGeom, bollardMat);
    bol.position.set(x + sideSign * 0.45, 0.52, z + bz);
    parent.add(bol);
  }
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, canopyH, 0.24), postMat);
  post.position.set(x + sideSign * (overhang - 0.35), canopyH * 0.5, z + 2.1);

  parent.add(roof, trim, light, board, screen, post);
}

function addFlatRoofMembrane(
  parent: THREE.Group,
  W: number,
  D: number,
  topY: number,
  roofMat: THREE.Material,
  metalMat: THREE.Material,
  withHvac = true
): void {
  // Inset realistic dark gravel/EPDM commercial roof membrane so perimeter trim bands read cleanly as edge accents!
  const mem = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(1.5, W - 0.35), 0.18, Math.max(1.5, D - 0.35)),
    roofMat
  );
  mem.position.y = topY;
  mem.receiveShadow = true;
  parent.add(mem);
  if (withHvac && W >= 8 && D >= 6) {
    const hvac = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.95, 1.8), metalMat);
    hvac.position.set(-W * 0.15, topY + 0.52, -D * 0.14);
    hvac.castShadow = true;
    parent.add(hvac);
  }
}

// ============================================================================
// BESPOKE TRUE-TO-PHOTO 3D ARCHITECTURAL COMPANY BUILDERS
// ============================================================================

interface RoadClearanceGrid {
  minCurbClearance(x: number, z: number): number;
}

function isLocalOffsetClearOfRoad(
  group: THREE.Group,
  lx: number,
  lz: number,
  roadGrid: RoadClearanceGrid | undefined,
  minClear = 3.2
): boolean {
  if (!roadGrid) return false;
  const ry = group.rotation.y;
  const wx = group.position.x + lx * Math.cos(ry) + lz * Math.sin(ry);
  const wz = group.position.z - lx * Math.sin(ry) + lz * Math.cos(ry);
  return roadGrid.minCurbClearance(wx, wz) >= minClear;
}

function hasNearbyFuelCanopy(b: BuildingData): boolean {
  if (!b.ob) return false;
  const [cx, cz] = b.ob;
  for (const other of REVERE_CITY.buildings) {
    if (other.a === 9 && other.ob) {
      if (Math.hypot(other.ob[0] - cx, other.ob[1] - cz) < 42) return true;
    }
  }
  return false;
}

function addWallLanterns(
  parent: THREE.Group,
  halfSpan: number,
  y: number,
  z: number
): void {
  const brassMat = solidMat(0x272c33, 0.4, 0.55);
  const bulbMat = basicMat(0xffe8a3);
  for (const s of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 0.2), brassMat);
    cap.position.set(s * halfSpan, y, z + 0.1);
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.16), bulbMat);
    bulb.position.set(s * halfSpan, y - 0.04, z + 0.13);
    parent.add(cap, bulb);
  }
}

function buildBespokeCompanyBuilding(
  parent: THREE.Group,
  b: BuildingData,
  roadGrid?: RoadClearanceGrid
): void {
  const br = b.br ?? '';
  const style =
    (br && BRAND_STYLES[br]) ||
    (b.n ? getFallbackLocalStyle(b.n, b.bk) : null);
  if (!style || !b.ob) return;
  const displayLabel =
    br && BRAND_STYLES[br] && br !== 'pizzeria' && br !== 'buffet'
      ? style.label
      : (b.n ?? style.label).toUpperCase();

  const { group: g, W, D, H } = createStreetFacingFrame(b);
  const roofDarkMat = solidMat(0x4b515a, 0.92, 0.05);
  const trimWhiteMat = solidMat(0xf4f2ec, 0.55, 0.05);
  const darkMetalMat = solidMat(0x22272e, 0.42, 0.52);
  const hvacMat = solidMat(0x8d959e, 0.55, 0.45);

  // --------------------------------------------------------------------------
  // 1. TACO BELL (339 Squire Rd — modern purple/slate corner tower + gray stucco + drive-thru)
  // --------------------------------------------------------------------------
  if (br === 'tacobell') {
    const stuccoMat = createStuccoMaterial('#e2e5ea', 0.72);
    const charcoalMat = new THREE.MeshStandardMaterial({ color: 0x2d323b, roughness: 0.62, metalness: 0.15 });
    const purpleMat = new THREE.MeshStandardMaterial({ color: 0x4b1e73, roughness: 0.45, metalness: 0.18 });
    const ribbedMat = createRibbedPanelMaterial('#9aa3b2', '#646e7d', 4);
    const neonMat = new THREE.MeshBasicMaterial({ color: 0xe879f9 });
    const glassMat = createStorefrontGlassMaterial('#1e242c', '#93c5fd', '#f5d0fe', 4, true);

    // Main light-gray stucco body + dark charcoal foundation dado
    const base = new THREE.Mesh(new THREE.BoxGeometry(W + 0.08, 1.15, D + 0.08), charcoalMat);
    base.position.y = 0.575;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H - 1.0, D), stuccoMat);
    body.position.y = 1.0 + (H - 1.0) * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;

    // Metallic silver-ribbed modern architectural panel along front-left wing (clear of right-center dining glass)
    const ribWing = new THREE.Mesh(new THREE.BoxGeometry(W * 0.34, H - 0.6, 0.24), ribbedMat);
    ribWing.position.set(-W * 0.31, H * 0.52, D * 0.5 + 0.06);

    // Sleek dark slate roofline parapet + glowing magenta/purple LED trim
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(W + 0.34, 0.65, D + 0.34), charcoalMat);
    parapet.position.y = H + 0.22;
    const ledBand = new THREE.Mesh(new THREE.BoxGeometry(W + 0.42, 0.16, D + 0.42), neonMat);
    ledBand.position.y = H + 0.52;
    addFlatRoofMembrane(g, W, D, H + 0.54, roofDarkMat, hvacMat, true);

    // Iconic tall cantilevered purple corner entrance tower (front-right corner)
    const tw = Math.min(4.8, W * 0.36);
    const td = Math.min(4.6, D * 0.38);
    const tower = new THREE.Mesh(new THREE.BoxGeometry(tw, H + 2.2, td), purpleMat);
    tower.position.set(W * 0.5 - tw * 0.42, (H + 2.2) * 0.5, D * 0.5 - td * 0.42);
    tower.castShadow = true;
    const towerCap = new THREE.Mesh(new THREE.BoxGeometry(tw + 0.55, 0.34, td + 0.55), charcoalMat);
    towerCap.position.set(tower.position.x, H + 2.25, tower.position.z);
    const towerNeon = new THREE.Mesh(new THREE.BoxGeometry(tw + 0.62, 0.18, td + 0.62), neonMat);
    towerNeon.position.set(tower.position.x, H + 1.98, tower.position.z);

    // Wide corner floor-to-ceiling dining glass flush on front-right & right side (zero overlap with ribWing)
    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.56, Math.min(3.3, H * 0.56)), glassMat);
    frontGlass.position.set(W * 0.16, 1.95, D * 0.5 + 0.22);
    const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(D * 0.58, Math.min(3.1, H * 0.52)), glassMat);
    sideGlass.position.set(W * 0.5 + 0.22, 1.95, D * 0.06);
    sideGlass.rotation.y = Math.PI / 2;

    // Sleek dark cantilevered front entrance awning
    const entryAwn = new THREE.Mesh(new THREE.BoxGeometry(W * 0.55, 0.22, 1.6), charcoalMat);
    entryAwn.position.set(W * 0.16, 3.75, D * 0.5 + 0.85);
    entryAwn.castShadow = true;

    g.add(base, body, ribWing, parapet, ledBand, tower, towerCap, towerNeon, frontGlass, sideGlass, entryAwn);

    // Crisp illuminated TACO BELL signs on front tower, front fascia & both sides
    addLocalSign(g, tower.position.x, H + 1.15, D * 0.5 + 0.38, 0, Math.min(tw * 1.15, 5.4), 1.35, 'TACO BELL', style);
    addLocalSign(g, -W * 0.18, H - 0.55, D * 0.5 + 0.28, 0, Math.min(W * 0.48, 6.2), 1.4, 'TACO BELL', style);
    addLocalSign(g, W * 0.5 + 0.28, H - 0.55, 0, Math.PI / 2, Math.min(D * 0.62, 6.0), 1.35, 'TACO BELL', style);
    addLocalSign(g, -W * 0.5 - 0.28, H - 0.55, 0, -Math.PI / 2, Math.min(D * 0.62, 6.0), 1.35, 'TACO BELL', style);

    // Side Drive-Thru canopy with glowing purple trim + menu board
    addDriveThruCanopy(g, -W * 0.5, -D * 0.08, -1, 3.45, 0x2a2f38, 0xd946ef, true);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 2. PEARLE VISION (339 Squire Rd Unit 200 — bright warm cream stone + emerald-teal optical portal!)
  // --------------------------------------------------------------------------
  if (br === 'pearlevision') {
    const creamStoneMat = createStuccoMaterial('#f1eadc', 0.76);
    const taupeBaseMat = createBrickMaterial('#b5a996', '#8d8272', 4, 1);
    const tealMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.45, metalness: 0.12 });
    const bronzeMat = new THREE.MeshStandardMaterial({ color: 0x3b352d, roughness: 0.45, metalness: 0.48 });
    const doorGlassMat = createStorefrontGlassMaterial('#3b352d', '#e0f7f4', '#fffbeb', 2, true);
    const wingGlassMat = createStorefrontGlassMaterial('#3b352d', '#e0f7f4', '#fffbeb', 3, false);

    // Bright warm limestone/stucco retail building (completely distinct from Taco Bell & BofA!)
    const baseSkirt = new THREE.Mesh(new THREE.BoxGeometry(W + 0.12, 0.9, D + 0.12), taupeBaseMat);
    baseSkirt.position.y = 0.45;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H - 0.7, D), creamStoneMat);
    body.position.y = 0.7 + (H - 0.7) * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;

    // Classical stepped cream cornice cap around entire roof
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(W + 0.44, 0.42, D + 0.44), trimWhiteMat);
    cornice.position.y = H + 0.12;
    const tealTrim = new THREE.Mesh(new THREE.BoxGeometry(W + 0.48, 0.18, D + 0.48), tealMat);
    tealTrim.position.y = H - 0.15;

    // Centered Pearle Vision emerald-teal & white stepped pediment entrance portal!
    const portalW = Math.min(6.4, W * 0.44);
    const portal = new THREE.Mesh(new THREE.BoxGeometry(portalW, H + 1.35, 1.15), creamStoneMat);
    portal.position.set(0, (H + 1.35) * 0.5, D * 0.5 + 0.35);
    portal.castShadow = true;
    const portalCap = new THREE.Mesh(new THREE.BoxGeometry(portalW + 0.45, 0.32, 1.45), tealMat);
    portalCap.position.set(0, H + 1.38, D * 0.5 + 0.38);

    // Architectural gable triangle crowning the Pearle Vision entrance
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-portalW * 0.52, 0);
    gableShape.lineTo(portalW * 0.52, 0);
    gableShape.lineTo(0, 1.25);
    gableShape.closePath();
    const gableMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(gableShape, { depth: 0.75, bevelEnabled: false }),
      tealMat
    );
    gableMesh.position.set(0, H + 1.5, D * 0.5);

    // Flush glass entrance on the projecting center portal + flush showcase windows on left & right wings!
    const winH = Math.min(2.85, H * 0.58);
    const centerDoors = new THREE.Mesh(new THREE.PlaneGeometry(portalW * 0.68, winH), doorGlassMat);
    centerDoors.position.set(0, 1.65, D * 0.5 + 0.94);

    const wingW = Math.max(2.0, (W - portalW) * 0.5 - 0.7);
    const wingX = portalW * 0.5 + wingW * 0.5 + 0.3;
    const leftWingWin = new THREE.Mesh(new THREE.PlaneGeometry(wingW, winH - 0.2), wingGlassMat);
    leftWingWin.position.set(-wingX, 1.85, D * 0.5 + 0.05);
    const rightWingWin = new THREE.Mesh(new THREE.PlaneGeometry(wingW, winH - 0.2), wingGlassMat);
    rightWingWin.position.set(wingX, 1.85, D * 0.5 + 0.05);

    const leftGlass = new THREE.Mesh(new THREE.PlaneGeometry(D * 0.52, Math.min(2.6, H * 0.54)), wingGlassMat);
    leftGlass.position.set(-W * 0.5 - 0.05, 1.85, D * 0.12);
    leftGlass.rotation.y = -Math.PI / 2;
    const rightGlass = new THREE.Mesh(new THREE.PlaneGeometry(D * 0.52, Math.min(2.6, H * 0.54)), wingGlassMat);
    rightGlass.position.set(W * 0.5 + 0.05, 1.85, D * 0.12);
    rightGlass.rotation.y = Math.PI / 2;

    // Dark bronze entrance canopy + boutique green planter boxes flanking the front door
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(portalW * 0.92, 0.2, 1.35), bronzeMat);
    canopy.position.set(0, 3.25, D * 0.5 + 1.15);
    const planterMat = new THREE.MeshStandardMaterial({ color: 0x7c7468, roughness: 0.85 });
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x2d6a4f, roughness: 0.82 });
    for (const sx of [-1, 1]) {
      const pot = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.62, 0.85), planterMat);
      pot.position.set(sx * (portalW * 0.42), 0.31, D * 0.5 + 1.35);
      const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.5, 1), bushMat);
      bush.position.set(sx * (portalW * 0.42), 0.85, D * 0.5 + 1.35);
      g.add(pot, bush);
    }

    g.add(
      baseSkirt,
      body,
      cornice,
      tealTrim,
      portal,
      portalCap,
      gableMesh,
      centerDoors,
      leftWingWin,
      rightWingWin,
      leftGlass,
      rightGlass,
      canopy
    );
    addLocalSign(g, 0, H + 0.55, D * 0.5 + 0.98, 0, Math.min(portalW * 0.96, 6.2), 1.35, 'PEARLE VISION', style);
    addLocalSign(g, W * 0.5 + 0.16, H - 0.85, 0, Math.PI / 2, Math.min(D * 0.68, 5.2), 1.15, 'PEARLE VISION', style);
    addLocalSign(g, -W * 0.5 - 0.16, H - 0.85, 0, -Math.PI / 2, Math.min(D * 0.68, 5.2), 1.15, 'PEARLE VISION', style);

    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 3. BANK OF AMERICA WALK-UP / DRIVE-UP ATM BOOTH (Exact 339 Squire Rd Northgate Photo!)
  // --------------------------------------------------------------------------
  if (br === 'boa') {
    const brickMat = createBrickMaterial('#7d4e3d', '#4c3228', 2, 1.5);
    const redFasciaMat = new THREE.MeshStandardMaterial({ color: 0xd91b32, roughness: 0.36, metalness: 0.18 });
    const navyTrimMat = new THREE.MeshStandardMaterial({ color: 0x012169, roughness: 0.42, metalness: 0.22 });
    const glassMat = createStorefrontGlassMaterial('#22262c', '#dbeafe', '#eff6ff', 2, true);
    const steelMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.3, metalness: 0.72 });
    const atmScreenMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

    // Compact warm-brown brick vestibule kiosk (exact match to real Northgate photo!)
    const kioskH = Math.min(H, 3.6);
    const wallH = kioskH - 0.95;
    const brickBody = new THREE.Mesh(new THREE.BoxGeometry(W, wallH, D), brickMat);
    brickBody.position.y = wallH * 0.5;
    brickBody.castShadow = true;
    brickBody.receiveShadow = true;

    // Signature tall overhanging bright crimson-red Bank of America roof fascia!
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(W + 0.75, 1.1, D + 0.75), redFasciaMat);
    fascia.position.y = wallH + 0.5;
    fascia.castShadow = true;
    const navyCap = new THREE.Mesh(new THREE.BoxGeometry(W + 0.85, 0.16, D + 0.85), navyTrimMat);
    navyCap.position.y = wallH + 1.06;
    addFlatRoofMembrane(g, W + 0.45, D + 0.45, wallH + 1.08, roofDarkMat, hvacMat, false);
    const soffit = new THREE.Mesh(
      new THREE.PlaneGeometry(W + 0.65, D + 0.65),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc })
    );
    soffit.rotation.x = Math.PI / 2;
    soffit.position.y = wallH - 0.04;

    // Dark-bronze glass vestibule double door on front + glowing ATM screen bay on side
    const frontDoor = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(W * 0.56, 2.7), wallH - 0.25), glassMat);
    frontDoor.position.set(0, (wallH - 0.25) * 0.5 + 0.08, D * 0.5 + 0.04);

    const atmPanel = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.45, 1.25), steelMat);
    atmPanel.position.set(W * 0.5 + 0.04, 1.35, 0);
    const atmScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.52), atmScreenMat);
    atmScreen.position.set(W * 0.5 + 0.15, 1.52, 0);
    atmScreen.rotation.y = Math.PI / 2;

    // 4 protective safety bollards around the brick booth corners
    const bollardMat = new THREE.MeshStandardMaterial({ color: 0xd91b32, roughness: 0.45 });
    const bollardGeom = new THREE.CylinderGeometry(0.11, 0.11, 0.96, 8);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const bol = new THREE.Mesh(bollardGeom, bollardMat);
        bol.position.set(sx * (W * 0.5 + 0.48), 0.48, sz * (D * 0.5 + 0.48));
        g.add(bol);
      }
    }

    g.add(brickBody, fascia, navyCap, soffit, frontDoor, atmPanel, atmScreen);

    // Bank of America white/flag lettering on all 4 overhanging red fascia faces!
    addLocalSign(g, 0, wallH + 0.5, D * 0.5 + 0.42, 0, W + 0.35, 0.88, 'Bank of America', style);
    addLocalSign(g, 0, wallH + 0.5, -D * 0.5 - 0.42, Math.PI, W + 0.35, 0.88, 'Bank of America', style);
    addLocalSign(g, W * 0.5 + 0.42, wallH + 0.5, 0, Math.PI / 2, D + 0.25, 0.84, 'Bank of America', style);
    addLocalSign(g, -W * 0.5 - 0.42, wallH + 0.5, 0, -Math.PI / 2, D + 0.25, 0.84, 'Bank of America', style);

    // Iconic NORTHGATE Shopping Center Pylon Sign right next to the Northgate BofA ATM booth!
    if (b.ob[0] < -1400 && b.ob[1] < -780) {
      const pylonG = new THREE.Group();
      pylonG.position.set(-W * 0.5 - 4.4, 0, -D * 0.5 - 2.2);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 9.5, 10), trimWhiteMat);
      pole.position.y = 4.75;
      pole.castShadow = true;
      const signTex = createNorthgatePylonTexture();
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(4.4, 5.8, 0.55),
        new THREE.MeshStandardMaterial({ color: 0x2e7d54, roughness: 0.5 })
      );
      board.position.y = 7.4;
      board.castShadow = true;
      const faceA = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 5.6), new THREE.MeshBasicMaterial({ map: signTex }));
      faceA.position.set(0, 7.4, 0.29);
      const faceB = faceA.clone();
      faceB.position.z = -0.29;
      faceB.rotation.y = Math.PI;
      pylonG.add(pole, board, faceA, faceB);
      g.add(pylonG);
    }

    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 4. EASTERN BANK DRIVE-UP ATM BOOTH (Northgate idx=1349)
  // --------------------------------------------------------------------------
  if (br === 'easternbank') {
    const stoneMat = createRibbedPanelMaterial('#d9dfe6', '#b8c1cc', 3);
    const navyMat = new THREE.MeshStandardMaterial({ color: 0x003b71, roughness: 0.4, metalness: 0.24 });
    const cyanMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const kioskH = Math.min(H, 3.6);

    const core = new THREE.Mesh(new THREE.BoxGeometry(W * 0.72, kioskH - 0.6, D * 0.72), stoneMat);
    core.position.y = (kioskH - 0.6) * 0.5;
    core.castShadow = true;

    // Wide protective drive-up canopy cantilevered over ATM lane
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(W + 1.4, 0.75, D + 1.4), navyMat);
    canopy.position.y = kioskH - 0.15;
    canopy.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(W + 1.48, 0.16, D + 1.48), cyanMat);
    stripe.position.y = kioskH + 0.18;
    addFlatRoofMembrane(g, W + 1.1, D + 1.1, kioskH + 0.2, roofDarkMat, hvacMat, false);

    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.6), cyanMat);
    screen.position.set(0, 1.48, D * 0.36 + 0.04);

    // 4 steel support columns at canopy corners
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.26, kioskH - 0.4, 0.26), darkMetalMat);
        col.position.set(sx * (W * 0.5 + 0.4), (kioskH - 0.4) * 0.5, sz * (D * 0.5 + 0.4));
        g.add(col);
      }
    }

    g.add(core, canopy, stripe, screen);
    addLocalSign(g, 0, kioskH - 0.12, D * 0.5 + 0.78, 0, W + 0.4, 0.78, 'Eastern Bank', style);
    addLocalSign(g, W * 0.5 + 0.78, kioskH - 0.12, 0, Math.PI / 2, D + 0.4, 0.78, 'Eastern Bank', style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 5. McDONALD'S (Exact 339 Squire Rd Revere Photo: dark charcoal walls + yellow awnings + McEyebrow!)
  // --------------------------------------------------------------------------
  if (br === 'mcdonalds') {
    const charcoalMat = createStuccoMaterial('#373d47', 0.66);
    const brickPierMat = createBrickMaterial('#7d3c32', '#4a2822', 2, 2);
    const woodMat = createWoodSlatMaterial('#9e6438', 3);
    const yellowMat = new THREE.MeshStandardMaterial({
      color: 0xffc72c,
      emissive: new THREE.Color(0xffb700),
      emissiveIntensity: 0.18,
      roughness: 0.34,
      metalness: 0.14,
    });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xda291c, roughness: 0.4 });
    const glassMat = createStorefrontGlassMaterial('#1e2228', '#fde68a', '#fef3c7', 5, true);

    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), charcoalMat);
    body.position.y = H * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;

    // Warm brick corner pier & warm wood-slat accent panel cleanly framing the storefront glass
    const pier = new THREE.Mesh(new THREE.BoxGeometry(2.4, H + 0.6, 2.4), brickPierMat);
    pier.position.set(-W * 0.5 + 1.15, (H + 0.6) * 0.5, D * 0.5 - 1.15);
    const woodWall = new THREE.Mesh(new THREE.BoxGeometry(W * 0.22, H - 0.3, 0.24), woodMat);
    woodWall.position.set(W * 0.38, H * 0.5, D * 0.5 + 0.06);

    // Signature curved/tilted golden-yellow "McEyebrow" roof arch (from actual 339 Squire Rd photo!)
    const eyebrow = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, 0.42, D * 0.42), yellowMat);
    eyebrow.position.set(0, H + 0.72, D * 0.24);
    eyebrow.rotation.x = -0.15;
    eyebrow.castShadow = true;
    const redAccent = new THREE.Mesh(new THREE.BoxGeometry(W + 0.25, 0.22, D + 0.25), redMat);
    redAccent.position.y = H - 0.1;
    addFlatRoofMembrane(g, W, D, H + 0.04, roofDarkMat, hvacMat, true);

    // Bright McDonald's yellow canopies/awnings over flush storefront café glass
    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.62, Math.min(3.2, H * 0.54)), glassMat);
    frontGlass.position.set(-W * 0.04, 1.85, D * 0.5 + 0.06);
    const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(D * 0.62, Math.min(3.1, H * 0.52)), glassMat);
    sideGlass.position.set(W * 0.5 + 0.06, 1.85, 0);
    sideGlass.rotation.y = Math.PI / 2;

    for (let i = -1; i <= 1; i++) {
      const awn = new THREE.Mesh(new THREE.BoxGeometry(W * 0.22, 0.48, 1.45), yellowMat);
      awn.position.set(-W * 0.04 + i * (W * 0.24), 3.45, D * 0.5 + 0.72);
      awn.rotation.x = 0.26;
      awn.castShadow = true;
      g.add(awn);
    }

    // Glowing 3D Golden Arches crest on roofline!
    const archL = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.14, 8, 18, Math.PI), yellowMat);
    archL.position.set(-0.68, H + 1.0, D * 0.48);
    const archR = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.14, 8, 18, Math.PI), yellowMat);
    archR.position.set(0.68, H + 1.0, D * 0.48);

    g.add(body, pier, woodWall, eyebrow, redAccent, frontGlass, sideGlass, archL, archR);
    addLocalSign(g, 0, H - 0.9, D * 0.5 + 0.26, 0, Math.min(W * 0.62, 8.2), 1.55, "McDonald's", style);
    addLocalSign(g, W * 0.5 + 0.22, H - 0.9, 0, Math.PI / 2, Math.min(D * 0.66, 6.4), 1.4, "McDonald's", style);
    addLocalSign(g, -W * 0.5 - 0.22, H - 0.9, 0, -Math.PI / 2, Math.min(D * 0.66, 6.4), 1.4, "McDonald's", style);

    addDriveThruCanopy(g, -W * 0.5, 0, -1, 3.55, 0x262a30, 0xffc72c, true);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 6. IHOP (Exact 105 Squire Rd Revere Photo: steep cobalt-blue metal roof + tall vertical cedar A-frame gable!)
  // --------------------------------------------------------------------------
  if (br === 'ihop') {
    const woodMat = createWoodSlatMaterial('#b37b4c', 6);
    const blueRoofMat = new THREE.MeshStandardMaterial({ color: 0x1565c0, roughness: 0.36, metalness: 0.34 });
    const stoneBaseMat = createBrickMaterial('#8c7a69', '#5e5246', 5, 1.5);
    const glassMat = createStorefrontGlassMaterial('#7f1d1d', '#fef08a', '#fed7aa', 5, true);

    const wallH = Math.min(H * 0.58, 3.9);
    const base = new THREE.Mesh(new THREE.BoxGeometry(W + 0.12, 1.05, D + 0.12), stoneBaseMat);
    base.position.y = 0.525;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, wallH, D), woodMat);
    body.position.y = wallH * 0.5;
    body.castShadow = true;

    // Steep cobalt-blue standing-seam metal pitched roof spanning the whole diner!
    const roofPeak = 3.6;
    const sideRoofShape = new THREE.Shape();
    sideRoofShape.moveTo(-D * 0.56, 0);
    sideRoofShape.lineTo(D * 0.56, 0);
    sideRoofShape.lineTo(0, roofPeak);
    sideRoofShape.closePath();
    const mainRoof = new THREE.Mesh(
      new THREE.ExtrudeGeometry(sideRoofShape, { depth: W + 1.2, bevelEnabled: false }),
      blueRoofMat
    );
    mainRoof.rotation.y = Math.PI / 2;
    mainRoof.position.set(-(W + 1.2) * 0.5, wallH - 0.1, 0);
    mainRoof.castShadow = true;

    // Signature warm cedar-plank front A-frame gable flush with the front diner wall (exact 105 Squire Rd match!)
    const gableW = Math.min(W * 0.62, 15.5);
    const gableH = roofPeak + 1.05;
    const gShape = new THREE.Shape();
    gShape.moveTo(-gableW * 0.5, 0);
    gShape.lineTo(gableW * 0.5, 0);
    gShape.lineTo(0, gableH);
    gShape.closePath();
    const frontGable = new THREE.Mesh(
      new THREE.ExtrudeGeometry(gShape, { depth: 3.4, bevelEnabled: false }),
      woodMat
    );
    frontGable.position.set(0, wallH - 0.25, D * 0.5 - 3.25);
    frontGable.castShadow = true;

    // Blue gable fascia eaves trim along the A-frame triangle edges
    const eaveLen = Math.hypot(gableW * 0.54, gableH);
    const eaveAngle = Math.atan2(gableH, gableW * 0.54);
    for (const s of [-1, 1]) {
      const eave = new THREE.Mesh(new THREE.BoxGeometry(eaveLen, 0.34, 3.8), blueRoofMat);
      eave.position.set(s * gableW * 0.26, wallH - 0.1 + gableH * 0.5, D * 0.5 - 1.55);
      eave.rotation.z = -s * eaveAngle;
      g.add(eave);
    }

    // Burgundy-red framed diner windows + crisp white double glass entry doors flush on front wall!
    const frontWin = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.78, 2.2), glassMat);
    frontWin.position.set(0, 1.95, D * 0.5 + 0.08);
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.5, 0.18), trimWhiteMat);
    doorFrame.position.set(-gableW * 0.28, 1.35, D * 0.5 + 0.08);

    g.add(base, body, mainRoof, frontGable, frontWin, doorFrame);
    addLocalSign(g, 0, wallH + 1.85, D * 0.5 + 0.28, 0, 4.4, 1.35, 'IHOP', style);
    addLocalSign(g, W * 0.5 + 0.2, wallH - 0.5, 0, Math.PI / 2, 4.4, 1.25, 'IHOP', style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 7. MARKET BASKET (Exact 275 Squire Rd Revere Photo: brick wings + tall white fluted center tower + red letters!)
  // --------------------------------------------------------------------------
  if (br === 'marketbasket') {
    const brickMat = createBrickMaterial('#8a4b3c', '#57362c', 12, 3);
    const flutedWhiteMat = createRibbedPanelMaterial('#e9ecf0', '#c8ced8', 8);
    const centerGlassMat = createStorefrontGlassMaterial('#1f242b', '#fffbeb', '#fde68a', 6, true);
    const wingGlassMat = createStorefrontGlassMaterial('#1f242b', '#fffbeb', '#fde68a', 4, false);

    // Massive brick supermarket body
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), brickMat);
    body.position.y = H * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;

    // Dark-gray stepped parapet coping
    const coping = new THREE.Mesh(new THREE.BoxGeometry(W + 0.5, 0.55, D + 0.5), darkMetalMat);
    coping.position.y = H + 0.2;

    // Iconic tall white vertically fluted center entrance tower (exact match to Revere photo!)
    const towerW = Math.min(W * 0.44, 34);
    const tower = new THREE.Mesh(new THREE.BoxGeometry(towerW, H + 2.4, 2.2), flutedWhiteMat);
    tower.position.set(0, (H + 2.4) * 0.5, D * 0.5 + 0.4);
    tower.castShadow = true;
    const towerCap = new THREE.Mesh(new THREE.BoxGeometry(towerW + 0.8, 0.55, 2.8), darkMetalMat);
    towerCap.position.set(0, H + 2.55, D * 0.5 + 0.45);

    // Ground-floor warm-lit glass flush on white tower + flanking brick wings!
    const centerGlass = new THREE.Mesh(new THREE.PlaneGeometry(towerW * 0.86, 4.4), centerGlassMat);
    centerGlass.position.set(0, 2.25, D * 0.5 + 1.54);
    const wingW = Math.max(6, (W * 0.8 - towerW) * 0.5 - 1.0);
    const wingX = towerW * 0.5 + wingW * 0.5 + 0.8;
    const leftWin = new THREE.Mesh(new THREE.PlaneGeometry(wingW, 4.1), wingGlassMat);
    leftWin.position.set(-wingX, 2.15, D * 0.5 + 0.08);
    const rightWin = new THREE.Mesh(new THREE.PlaneGeometry(wingW, 4.1), wingGlassMat);
    rightWin.position.set(wingX, 2.15, D * 0.5 + 0.08);

    // Covered pedestrian walkway & shopping-cart overhang canopy
    const walkwayCanopy = new THREE.Mesh(new THREE.BoxGeometry(W * 0.82, 0.35, 3.2), darkMetalMat);
    walkwayCanopy.position.set(0, 4.65, D * 0.5 + 2.4);
    walkwayCanopy.castShadow = true;

    // Black Victorian-style sidewalk lamp posts along the Market Basket front curb (from photo!)
    for (let i = -3; i <= 3; i++) {
      const lx = i * (W * 0.12);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 4.1, 8), darkMetalMat);
      post.position.set(lx, 2.05, D * 0.5 + 4.4);
      const globe = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xfff5d6 })
      );
      globe.position.set(lx, 4.25, D * 0.5 + 4.4);
      g.add(post, globe);
    }

    g.add(body, coping, tower, towerCap, centerGlass, leftWin, rightWin, walkwayCanopy);
    addLocalSign(g, 0, H - 1.2, D * 0.5 + 1.62, 0, Math.min(towerW * 0.82, 22), 3.2, 'MARKET BASKET', style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 8. POPEYES (Exact photo: warm golden-yellow stucco + stacked stone base + bright red trim & awnings + green shutters!)
  // --------------------------------------------------------------------------
  if (br === 'popeyes') {
    const yellowStuccoMat = createStuccoMaterial('#f2b632', 0.76);
    const stoneSkirtMat = createBrickMaterial('#b8aa96', '#7a7064', 4, 1);
    const redMat = new THREE.MeshStandardMaterial({ color: 0xd92626, roughness: 0.42 });
    const greenShutterMat = new THREE.MeshStandardMaterial({ color: 0x115e4b, roughness: 0.65 });
    const glassMat = createStorefrontGlassMaterial('#241c18', '#fed7aa', '#fef3c7', 4, true);

    const skirt = new THREE.Mesh(new THREE.BoxGeometry(W + 0.16, 1.05, D + 0.16), stoneSkirtMat);
    skirt.position.y = 0.525;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H - 0.8, D), yellowStuccoMat);
    body.position.y = 0.8 + (H - 0.8) * 0.5;
    body.castShadow = true;

    // Bright red parapet crown wrapping the entire roof
    const redCrown = new THREE.Mesh(new THREE.BoxGeometry(W + 0.42, 0.55, D + 0.42), redMat);
    redCrown.position.y = H + 0.2;
    addFlatRoofMembrane(g, W, D, H + 0.4, roofDarkMat, hvacMat, true);

    // Raised Popeyes corner entrance tower
    const tw = Math.min(4.8, W * 0.42);
    const tower = new THREE.Mesh(new THREE.BoxGeometry(tw, H + 1.5, tw * 0.9), yellowStuccoMat);
    tower.position.set(-W * 0.5 + tw * 0.46, (H + 1.5) * 0.5, D * 0.5 - tw * 0.42);
    const towerCap = new THREE.Mesh(new THREE.BoxGeometry(tw + 0.4, 0.42, tw * 0.9 + 0.4), redMat);
    towerCap.position.set(tower.position.x, H + 1.6, tower.position.z);

    // Front glass + vibrant red sloped awnings + dark green shutters on sides
    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.72, 2.7), glassMat);
    frontGlass.position.set(0, 1.85, D * 0.5 + 0.12);
    for (const sx of [-W * 0.26, W * 0.26]) {
      const awn = new THREE.Mesh(new THREE.BoxGeometry(W * 0.36, 0.38, 1.35), redMat);
      awn.position.set(sx, 3.25, D * 0.5 + 0.68);
      awn.rotation.x = 0.28;
      g.add(awn);
    }
    for (const sz of [-D * 0.22, D * 0.22]) {
      const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.2, 0.9), greenShutterMat);
      shutter.position.set(W * 0.5 + 0.08, 2.2, sz);
      g.add(shutter);
    }

    g.add(skirt, body, redCrown, tower, towerCap, frontGlass);
    addLocalSign(g, tower.position.x, H + 0.65, D * 0.5 + 0.28, 0, Math.min(tw * 1.15, 5.4), 1.3, 'POPEYES', style);
    addLocalSign(g, W * 0.5 + 0.2, H - 0.65, 0, Math.PI / 2, Math.min(D * 0.65, 5.2), 1.25, 'POPEYES', style);
    addDriveThruCanopy(g, -W * 0.5, 0, -1, 3.35, 0xd92626, 0xf2b632, false);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 9. WENDY'S (Modern Remodel: charcoal + cedar wood + tall cantilevered crimson blade wall!)
  // --------------------------------------------------------------------------
  if (br === 'wendys') {
    const charcoalMat = createStuccoMaterial('#2b3038', 0.68);
    const woodMat = createWoodSlatMaterial('#9e6238', 4);
    const redMat = new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.36, metalness: 0.16 });
    const glassMat = createStorefrontGlassMaterial('#1b1f26', '#fef3c7', '#fde68a', 5, true);

    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), charcoalMat);
    body.position.y = H * 0.5;
    body.castShadow = true;

    const woodBay = new THREE.Mesh(new THREE.BoxGeometry(W * 0.3, H - 0.4, 0.24), woodMat);
    woodBay.position.set(-W * 0.34, H * 0.5, D * 0.5 + 0.06);

    // Signature tall crimson cantilevered vertical blade tower!
    const blade = new THREE.Mesh(new THREE.BoxGeometry(3.8, H + 2.3, 1.35), redMat);
    blade.position.set(W * 0.12, (H + 2.3) * 0.5, D * 0.5 + 0.35);
    blade.castShadow = true;

    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.54, Math.min(3.5, H * 0.62)), glassMat);
    frontGlass.position.set(W * 0.12, 1.95, D * 0.5 + 0.22);
    const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(D * 0.58, Math.min(3.3, H * 0.58)), glassMat);
    sideGlass.position.set(W * 0.5 + 0.08, 1.95, D * 0.1);
    sideGlass.rotation.y = Math.PI / 2;

    const redBar = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 0.24, D + 0.3), redMat);
    redBar.position.y = H + 0.1;
    addFlatRoofMembrane(g, W, D, H + 0.16, roofDarkMat, hvacMat, true);

    g.add(body, woodBay, blade, frontGlass, sideGlass, redBar);
    addLocalSign(g, blade.position.x, H + 1.0, D * 0.5 + 1.08, 0, 4.4, 1.3, "Wendy's", style);
    addLocalSign(g, W * 0.5 + 0.22, H - 0.85, 0, Math.PI / 2, Math.min(D * 0.6, 5.4), 1.3, "Wendy's", style);
    addDriveThruCanopy(g, -W * 0.5, 0, -1, 3.45, 0x262a30, 0xc8102e, true);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 10. KELLY'S ROAST BEEF (410 Revere Beach Blvd — coastal white stand + red/white striped awnings + iconic rooftop marquee!)
  // --------------------------------------------------------------------------
  if (br === 'kellys') {
    const whiteMat = createStuccoMaterial('#f7f5ee', 0.68);
    const navyMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.55 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.4 });
    const yellowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 });
    const stripedMat = createStripedAwningMaterial('#b91c1c', '#f8fafc');
    const counterGlassMat = createStorefrontGlassMaterial('#b91c1c', '#fff7ed', '#fde68a', 6, false);

    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), whiteMat);
    body.position.y = H * 0.5;
    body.castShadow = true;

    const navyBase = new THREE.Mesh(new THREE.BoxGeometry(W + 0.16, 1.05, D + 0.16), navyMat);
    navyBase.position.y = 0.525;
    const redTrim = new THREE.Mesh(new THREE.BoxGeometry(W + 0.4, 0.5, D + 0.4), redMat);
    redTrim.position.y = H + 0.15;
    const yellowTrim = new THREE.Mesh(new THREE.BoxGeometry(W + 0.48, 0.2, D + 0.48), yellowMat);
    yellowTrim.position.y = H + 0.46;
    addFlatRoofMembrane(g, W, D, H + 0.5, roofDarkMat, hvacMat, true);

    // Walk-up beachfront order windows & bright red/white striped awnings wrapping front & sides!
    const orderGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.84, 2.3), counterGlassMat);
    orderGlass.position.set(0, 2.15, D * 0.5 + 0.08);
    const frontAwn = new THREE.Mesh(new THREE.BoxGeometry(W + 0.6, 0.42, 2.1), stripedMat);
    frontAwn.position.set(0, 3.65, D * 0.5 + 1.05);
    frontAwn.rotation.x = 0.28;
    frontAwn.castShadow = true;
    for (const sx of [-1, 1]) {
      const sAwn = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.38, D * 0.76), stripedMat);
      sAwn.position.set(sx * (W * 0.5 + 0.85), 3.65, 0);
      sAwn.rotation.z = -sx * 0.28;
      g.add(sAwn);
    }

    // Iconic giant double-sided rooftop KELLY'S ROAST BEEF · EST. 1951 neon marquee!
    const mW = Math.min(W * 0.92, 11.5);
    const marquee = new THREE.Mesh(new THREE.BoxGeometry(mW, 2.2, 0.55), redMat);
    marquee.position.set(0, H + 1.85, 0);
    marquee.castShadow = true;
    const kTex = createBrandSignTexture("KELLY'S ROAST BEEF", style);
    const fA = new THREE.Mesh(new THREE.PlaneGeometry(mW - 0.3, 1.95), new THREE.MeshBasicMaterial({ map: kTex }));
    fA.position.set(0, H + 1.85, 0.3);
    const fB = fA.clone();
    fB.position.z = -0.3;
    fB.rotation.y = Math.PI;

    g.add(body, navyBase, redTrim, yellowTrim, orderGlass, frontAwn, marquee, fA, fB);
    addLocalSign(g, 0, H - 0.65, D * 0.5 + 0.22, 0, Math.min(W * 0.78, 9.2), 1.45, "KELLY'S ROAST BEEF", style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 11. DUNKIN' (Modern Next Gen: bright white stucco + espresso tower + orange & hot-pink stripes!)
  // --------------------------------------------------------------------------
  if (br === 'dunkin') {
    const whiteMat = createStuccoMaterial('#f7f5f0', 0.72);
    const brownMat = createWoodSlatMaterial('#5c3a28', 3);
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xff671f, roughness: 0.35 });
    const pinkMat = new THREE.MeshStandardMaterial({ color: 0xda1884, roughness: 0.35 });
    const glassMat = createStorefrontGlassMaterial('#3b2820', '#ffedd5', '#fef3c7', 4, true);

    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), whiteMat);
    body.position.y = H * 0.5;
    body.castShadow = true;

    const towerW = Math.min(4.2, W * 0.38);
    const tower = new THREE.Mesh(new THREE.BoxGeometry(towerW, H + 1.45, Math.min(4.0, D * 0.42)), brownMat);
    tower.position.set(W * 0.5 - towerW * 0.45, (H + 1.45) * 0.5, D * 0.5 - 1.6);

    const orangeBand = new THREE.Mesh(new THREE.BoxGeometry(W + 0.36, 0.32, D + 0.36), orangeMat);
    orangeBand.position.y = H + 0.22;
    addFlatRoofMembrane(g, W, D, H + 0.32, roofDarkMat, hvacMat, true);
    const pinkBand = new THREE.Mesh(new THREE.BoxGeometry(W + 0.42, 0.22, D + 0.42), pinkMat);
    pinkBand.position.y = H - 0.08;

    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.74, Math.min(3.0, H * 0.56)), glassMat);
    frontGlass.position.set(-W * 0.04, 1.75, D * 0.5 + 0.08);
    const awn = new THREE.Mesh(new THREE.BoxGeometry(W * 0.54, 0.24, 1.35), orangeMat);
    awn.position.set(-W * 0.05, 3.45, D * 0.5 + 0.68);
    awn.rotation.x = 0.2;

    g.add(body, tower, orangeBand, pinkBand, frontGlass, awn);
    addLocalSign(g, 0, H - 0.72, D * 0.5 + 0.22, 0, Math.min(W * 0.72, 6.4), 1.35, "DUNKIN'", style);
    addLocalSign(g, W * 0.5 + 0.2, H - 0.72, 0, Math.PI / 2, Math.min(D * 0.68, 5.4), 1.25, "DUNKIN'", style);
    addDriveThruCanopy(g, -W * 0.5, 0, -1, 3.35, 0x432b20, 0xff671f, true);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 12. STARBUCKS (Dark espresso stucco + warm cedar vertical wood slats + deep flat overhang!)
  // --------------------------------------------------------------------------
  if (br === 'starbucks') {
    const espressoMat = createStuccoMaterial('#242220', 0.74);
    const cedarMat = createWoodSlatMaterial('#a96e3e', 5);
    const greenMat = new THREE.MeshStandardMaterial({ color: 0x00704a, roughness: 0.38 });
    const glassMat = createStorefrontGlassMaterial('#1e1e1e', '#fef3c7', '#e2e8f0', 4, true);

    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), espressoMat);
    body.position.y = H * 0.5;
    body.castShadow = true;

    const cedarFeature = new THREE.Mesh(new THREE.BoxGeometry(W * 0.48, H - 0.3, 0.3), cedarMat);
    cedarFeature.position.set(W * 0.22, H * 0.5, D * 0.5 + 0.08);

    // Deep cantilevered flat roof canopy with warm timber soffit
    const overhang = new THREE.Mesh(new THREE.BoxGeometry(W + 1.8, 0.36, D + 1.8), darkMetalMat);
    overhang.position.y = H + 0.14;
    overhang.castShadow = true;

    // Iconic glowing circular green Siren medallion
    const medallion = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.2, 20), greenMat);
    medallion.rotation.x = Math.PI / 2;
    medallion.position.set(W * 0.28, H - 0.95, D * 0.5 + 0.3);

    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.76, Math.min(3.3, H * 0.58)), glassMat);
    frontGlass.position.set(0, 1.85, D * 0.5 + 0.14);

    g.add(body, cedarFeature, overhang, medallion, frontGlass);
    addLocalSign(g, -W * 0.12, H - 0.85, D * 0.5 + 0.24, 0, Math.min(W * 0.56, 6.2), 1.25, 'STARBUCKS', style);
    addLocalSign(g, W * 0.5 + 0.2, H - 0.85, 0, Math.PI / 2, Math.min(D * 0.65, 5.2), 1.2, 'STARBUCKS', style);
    addDriveThruCanopy(g, -W * 0.5, 0, -1, 3.4, 0x1e2220, 0x00704a, true);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 13. CVS PHARMACY (Red brick + cream EIFS cornice + corner gabled pediment entry!)
  // --------------------------------------------------------------------------
  if (br === 'cvs') {
    const brickMat = createBrickMaterial('#8c3c32', '#5b302a', 7, 3);
    const creamMat = createStuccoMaterial('#efeae0', 0.76);
    const redMat = new THREE.MeshStandardMaterial({ color: 0xcc0000, roughness: 0.38 });
    const glassMat = createStorefrontGlassMaterial('#2a2e35', '#e2e8f0', '#fef3c7', 6, true);

    const lowerH = H * 0.74;
    const brickBody = new THREE.Mesh(new THREE.BoxGeometry(W, lowerH, D), brickMat);
    brickBody.position.y = lowerH * 0.5;
    brickBody.castShadow = true;
    const upperBand = new THREE.Mesh(new THREE.BoxGeometry(W + 0.24, H - lowerH + 0.35, D + 0.24), creamMat);
    upperBand.position.y = lowerH + (H - lowerH + 0.35) * 0.5;
    const redStripe = new THREE.Mesh(new THREE.BoxGeometry(W + 0.32, 0.26, D + 0.32), redMat);
    redStripe.position.y = H + 0.22;

    // Corner gabled pharmacy entry tower
    const tw = Math.min(8.5, W * 0.34);
    const tower = new THREE.Mesh(new THREE.BoxGeometry(tw, H + 1.8, tw * 0.7), creamMat);
    tower.position.set(W * 0.5 - tw * 0.45, (H + 1.8) * 0.5, D * 0.5 - tw * 0.32);
    const gShape = new THREE.Shape();
    gShape.moveTo(-tw * 0.55, 0);
    gShape.lineTo(tw * 0.55, 0);
    gShape.lineTo(0, 2.2);
    gShape.closePath();
    const pediment = new THREE.Mesh(new THREE.ExtrudeGeometry(gShape, { depth: 1.2, bevelEnabled: false }), redMat);
    pediment.position.set(tower.position.x, H + 1.75, D * 0.5 - 0.5);

    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.62, 3.8), glassMat);
    frontGlass.position.set(0, 1.95, D * 0.5 + 0.12);

    g.add(brickBody, upperBand, redStripe, tower, pediment, frontGlass);
    addLocalSign(g, tower.position.x, H + 0.2, D * 0.5 + 0.32, 0, Math.min(tw * 0.95, 8.2), 1.85, 'CVS pharmacy', style);
    addLocalSign(g, -W * 0.16, H - 1.4, D * 0.5 + 0.25, 0, Math.min(W * 0.45, 9.5), 1.9, 'CVS pharmacy', style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 14. WALGREENS (Warm beige/tan EIFS stucco + brick pilasters + hipped corner turret tower + dark awnings!)
  // --------------------------------------------------------------------------
  if (br === 'walgreens') {
    const tanStuccoMat = createStuccoMaterial('#ddd2be', 0.78);
    const brickBaseMat = createBrickMaterial('#8a4b3a', '#593328', 6, 1.5);
    const redMat = new THREE.MeshStandardMaterial({ color: 0xe31837, roughness: 0.38 });
    const glassMat = createStorefrontGlassMaterial('#242930', '#dbeafe', '#fef3c7', 6, true);

    const skirt = new THREE.Mesh(new THREE.BoxGeometry(W + 0.18, 1.6, D + 0.18), brickBaseMat);
    skirt.position.y = 0.8;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H - 1.2, D), tanStuccoMat);
    body.position.y = 1.2 + (H - 1.2) * 0.5;
    body.castShadow = true;

    // Iconic Walgreens hipped corner entrance turret tower (from 430 Broadway & Commons photos!)
    const tw = Math.min(8.0, W * 0.34);
    const tower = new THREE.Mesh(new THREE.BoxGeometry(tw, H + 1.4, tw * 0.75), tanStuccoMat);
    tower.position.set(-W * 0.5 + tw * 0.45, (H + 1.4) * 0.5, D * 0.5 - tw * 0.34);
    const turretRoof = new THREE.Mesh(new THREE.ConeGeometry(tw * 0.66, 2.8, 4), roofDarkMat);
    turretRoof.rotation.y = Math.PI / 4;
    turretRoof.position.set(tower.position.x, H + 2.7, tower.position.z);

    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.68, 3.6), glassMat);
    frontGlass.position.set(0, 1.9, D * 0.5 + 0.12);
    const darkAwn = new THREE.Mesh(new THREE.BoxGeometry(W * 0.72, 0.34, 1.55), darkMetalMat);
    darkAwn.position.set(0, 3.85, D * 0.5 + 0.75);
    darkAwn.rotation.x = 0.24;
    const redStripe = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 0.24, D + 0.3), redMat);
    redStripe.position.y = H + 0.15;

    g.add(skirt, body, tower, turretRoof, frontGlass, darkAwn, redStripe);
    addLocalSign(g, tower.position.x, H + 0.2, D * 0.5 + 0.28, 0, Math.min(tw * 0.95, 7.6), 1.75, 'Walgreens', style);
    addLocalSign(g, W * 0.18, H - 1.3, D * 0.5 + 0.22, 0, Math.min(W * 0.45, 9.0), 1.8, 'Walgreens', style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 15. BJ's WHOLESALE CLUB & PRICE RITE (Big-Box Warehouse / Supermarket Architecture!)
  // --------------------------------------------------------------------------
  if (br === 'bjs' || br === 'pricerite') {
    const isBjs = br === 'bjs';
    const wallMat = createRibbedPanelMaterial(isBjs ? '#e2ded5' : '#f1ede4', '#c5c0b5', 14);
    const brandMat = new THREE.MeshStandardMaterial({ color: style.fasciaHex, roughness: 0.4 });
    const accentMat = new THREE.MeshStandardMaterial({ color: style.accentHex, roughness: 0.38 });
    const glassMat = createStorefrontGlassMaterial('#1e242c', '#f8fafc', '#fde68a', 8, true);

    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), wallMat);
    body.position.y = H * 0.5;
    body.castShadow = true;

    const topStripe = new THREE.Mesh(new THREE.BoxGeometry(W + 0.4, 0.95, D + 0.4), brandMat);
    topStripe.position.y = H - 0.1;

    // Prominent projecting big-box entrance portal tower
    const pW = Math.min(W * 0.32, 24);
    const portal = new THREE.Mesh(new THREE.BoxGeometry(pW, H + 2.2, 2.4), brandMat);
    portal.position.set(0, (H + 2.2) * 0.5, D * 0.5 + 0.5);
    const accentBar = new THREE.Mesh(new THREE.BoxGeometry(pW + 0.6, 0.38, 2.7), accentMat);
    accentBar.position.set(0, H + 2.25, D * 0.5 + 0.52);

    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(pW * 0.82, 4.2), glassMat);
    frontGlass.position.set(0, 2.15, D * 0.5 + 1.74);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(pW * 0.95, 0.32, 3.2), darkMetalMat);
    canopy.position.set(0, 4.45, D * 0.5 + 2.4);

    g.add(body, topStripe, portal, accentBar, frontGlass, canopy);
    addLocalSign(g, 0, H - 0.2, D * 0.5 + 1.8, 0, Math.min(pW * 0.88, 18), 3.0, style.label, style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 16. 7-ELEVEN & PIZZA HUT (Iconic Tri-Stripe & Mansard Roof!)
  // --------------------------------------------------------------------------
  if (br === 'seveneleven') {
    const whiteMat = createStuccoMaterial('#f7f7f5', 0.72);
    const greenMat = new THREE.MeshStandardMaterial({ color: 0x008053, roughness: 0.4 });
    const orangeMat = new THREE.MeshStandardMaterial({ color: 0xf36f21, roughness: 0.4 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0xee2722, roughness: 0.4 });
    const glassMat = createStorefrontGlassMaterial('#242930', '#e0f2fe', '#fef3c7', 5, true);

    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), whiteMat);
    body.position.y = H * 0.5;
    body.castShadow = true;

    // Iconic 7-Eleven horizontal orange / green / red wraparound tri-stripe!
    const s1 = new THREE.Mesh(new THREE.BoxGeometry(W + 0.34, 0.26, D + 0.34), orangeMat);
    s1.position.y = H + 0.35;
    addFlatRoofMembrane(g, W, D, H + 0.42, roofDarkMat, hvacMat, true);
    const s2 = new THREE.Mesh(new THREE.BoxGeometry(W + 0.34, 0.26, D + 0.34), greenMat);
    s2.position.y = H + 0.08;
    const s3 = new THREE.Mesh(new THREE.BoxGeometry(W + 0.34, 0.24, D + 0.34), redMat);
    s3.position.y = H - 0.18;

    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.82, Math.min(3.1, H * 0.62)), glassMat);
    frontGlass.position.set(0, 1.75, D * 0.5 + 0.08);

    g.add(body, s1, s2, s3, frontGlass);
    addLocalSign(g, 0, H - 0.8, D * 0.5 + 0.24, 0, Math.min(W * 0.66, 6.4), 1.35, '7-ELEVEN', style);
    parent.add(g);
    return;
  }

  if (br === 'pizzahut') {
    const brickMat = createBrickMaterial('#8c3d32', '#573028', 4, 2);
    const roofRedMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.55 });
    const glassMat = createStorefrontGlassMaterial('#261d1a', '#fed7aa', '#fef3c7', 4, true);

    const wallH = H * 0.66;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, wallH, D), brickMat);
    body.position.y = wallH * 0.5;
    body.castShadow = true;

    // Iconic sloped Pizza Hut red trapezoid mansard roof!
    const mansard = new THREE.Mesh(
      new THREE.CylinderGeometry(Math.min(W, D) * 0.44, Math.max(W, D) * 0.72, H * 0.48, 4),
      roofRedMat
    );
    mansard.rotation.y = Math.PI / 4;
    mansard.scale.set(W / Math.max(W, D), 1, D / Math.max(W, D));
    mansard.position.y = wallH + H * 0.24;
    mansard.castShadow = true;

    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.74, wallH * 0.68), glassMat);
    frontGlass.position.set(0, wallH * 0.42, D * 0.5 + 0.08);

    g.add(body, mansard, frontGlass);
    addLocalSign(g, 0, wallH + 0.4, D * 0.5 + 0.3, 0, Math.min(W * 0.62, 6.2), 1.35, 'PIZZA HUT', style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 17. UNO PIZZERIA & GRILL (Chicago red brick + dark green/burgundy cornice + portico!)
  // --------------------------------------------------------------------------
  if (br === 'uno') {
    const brickMat = createBrickMaterial('#8a382c', '#583127', 6, 2);
    const greenMat = solidMat(0x16422c, 0.48, 0.14);
    const burgundyMat = solidMat(0x7f1d1d, 0.46, 0.12);
    const stoneDadoMat = solidMat(0x9a9389, 0.85, 0.04);
    const glassMat = createStorefrontGlassMaterial('#1d2422', '#fde68a', '#fcd34d', 5, true);
    const awnMat = createStripedAwningMaterial('#7f1d1d', '#faf3e0');

    const dado = new THREE.Mesh(new THREE.BoxGeometry(W + 0.14, 1.0, D + 0.14), stoneDadoMat);
    dado.position.y = 0.5;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), brickMat);
    body.position.y = H * 0.5;
    body.castShadow = true;
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(W + 0.42, 0.72, D + 0.42), greenMat);
    cornice.position.y = H + 0.28;
    const band = new THREE.Mesh(new THREE.BoxGeometry(W + 0.5, 0.24, D + 0.5), burgundyMat);
    band.position.y = H + 0.64;
    addFlatRoofMembrane(g, W, D, H + 0.35, roofDarkMat, hvacMat, true);

    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.72, Math.min(2.8, H * 0.48)), glassMat);
    frontGlass.position.set(0, 1.95, D * 0.5 + 0.08);
    const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(D * 0.62, Math.min(2.6, H * 0.44)), glassMat);
    sideGlass.position.set(W * 0.5 + 0.08, 1.95, 0);
    sideGlass.rotation.y = Math.PI / 2;

    const awn = new THREE.Mesh(new THREE.BoxGeometry(W * 0.78, 0.22, 1.45), awnMat);
    awn.position.set(0, 3.45, D * 0.5 + 0.72);
    awn.rotation.x = 0.26;
    awn.castShadow = true;

    // Pitched dark-wood entry vestibule portico
    const portW = Math.min(5.2, W * 0.28);
    const port = new THREE.Mesh(new THREE.BoxGeometry(portW, 3.75, 1.85), greenMat);
    port.position.set(0, 1.875, D * 0.5 + 0.85);
    port.castShadow = true;
    const portDoor = new THREE.Mesh(new THREE.PlaneGeometry(portW * 0.64, 2.75), glassMat);
    portDoor.position.set(0, 1.45, D * 0.5 + 1.8);
    addWallLanterns(g, portW * 0.56, 2.6, D * 0.5 + 1.72);

    g.add(dado, body, cornice, band, frontGlass, sideGlass, awn, port, portDoor);
    addLocalSign(g, 0, H - 0.55, D * 0.5 + 0.3, 0, Math.min(W * 0.66, 9.6), 1.65, style.label, style);
    addLocalSign(g, W * 0.5 + 0.24, H - 0.55, 0, Math.PI / 2, Math.min(D * 0.62, 8.2), 1.45, style.label, style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 18. NINETY NINE RESTAURANT & PUB (Red brick + hunter green clapboard band + timber portico!)
  // --------------------------------------------------------------------------
  if (br === 'ninetynine') {
    const brickMat = createBrickMaterial('#853a30', '#542f26', 6, 2);
    const greenMat = solidMat(0x14532d, 0.52, 0.1);
    const goldMat = solidMat(0xd4a64a, 0.38, 0.45);
    const glassMat = createStorefrontGlassMaterial('#1b2a22', '#fde68a', '#fed7aa', 5, true);

    const lowerH = H * 0.58;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, lowerH, D), brickMat);
    body.position.y = lowerH * 0.5;
    body.castShadow = true;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(W + 0.16, H - lowerH + 0.3, D + 0.16), greenMat);
    upper.position.y = lowerH + (H - lowerH + 0.3) * 0.5;
    const trimBand = new THREE.Mesh(new THREE.BoxGeometry(W + 0.36, 0.22, D + 0.36), goldMat);
    trimBand.position.y = H + 0.32;
    addFlatRoofMembrane(g, W, D, H + 0.28, roofDarkMat, hvacMat, true);

    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.7, 2.75), glassMat);
    frontGlass.position.set(0, 1.9, D * 0.5 + 0.08);
    const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(D * 0.6, 2.6), glassMat);
    sideGlass.position.set(W * 0.5 + 0.08, 1.9, 0);
    sideGlass.rotation.y = Math.PI / 2;

    const awn = new THREE.Mesh(new THREE.BoxGeometry(W * 0.74, 0.2, 1.4), greenMat);
    awn.position.set(0, 3.38, D * 0.5 + 0.68);
    awn.rotation.x = 0.26;
    awn.castShadow = true;

    const portW = Math.min(4.8, W * 0.26);
    const port = new THREE.Mesh(new THREE.BoxGeometry(portW, 3.9, 1.7), greenMat);
    port.position.set(0, 1.95, D * 0.5 + 0.78);
    const portDoor = new THREE.Mesh(new THREE.PlaneGeometry(portW * 0.62, 2.7), glassMat);
    portDoor.position.set(0, 1.4, D * 0.5 + 1.66);
    addWallLanterns(g, portW * 0.58, 2.55, D * 0.5 + 1.56);

    g.add(body, upper, trimBand, frontGlass, sideGlass, awn, port, portDoor);
    addLocalSign(g, 0, H - 0.65, D * 0.5 + 0.32, 0, Math.min(W * 0.62, 9.2), 1.65, style.label, style);
    addLocalSign(g, W * 0.5 + 0.24, H - 0.65, 0, Math.PI / 2, Math.min(D * 0.58, 7.6), 1.45, style.label, style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 19. FLORAMO'S RESTAURANT (492 Revere Beach Blvd — crimson fascia + striped awnings + coastal patio!)
  // --------------------------------------------------------------------------
  if (br === 'floramos') {
    const brickMat = createBrickMaterial('#8c3d32', '#5b302a', 5, 2);
    const creamMat = createStuccoMaterial('#f2ece0', 0.74);
    const redMat = solidMat(0x991b1b, 0.44, 0.14);
    const goldMat = solidMat(0xfacc15, 0.35, 0.32);
    const awnMat = createStripedAwningMaterial('#991b1b', '#faf3e0');
    const glassMat = createStorefrontGlassMaterial('#241a18', '#fde68a', '#fed7aa', 5, true);

    const baseH = H * 0.56;
    const brickBase = new THREE.Mesh(new THREE.BoxGeometry(W, baseH, D), brickMat);
    brickBase.position.y = baseH * 0.5;
    brickBase.castShadow = true;
    const upper = new THREE.Mesh(new THREE.BoxGeometry(W + 0.14, H - baseH, D + 0.14), creamMat);
    upper.position.y = baseH + (H - baseH) * 0.5;
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(W + 0.36, 0.78, D + 0.36), redMat);
    fascia.position.y = H + 0.25;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(W + 0.44, 0.18, D + 0.44), goldMat);
    stripe.position.y = H + 0.62;
    addFlatRoofMembrane(g, W, D, H + 0.28, roofDarkMat, hvacMat, true);

    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.78, 2.85), glassMat);
    frontGlass.position.set(0, 1.9, D * 0.5 + 0.1);
    const awn = new THREE.Mesh(new THREE.BoxGeometry(W * 0.84, 0.22, 1.55), awnMat);
    awn.position.set(0, 3.45, D * 0.5 + 0.75);
    awn.rotation.x = 0.24;
    awn.castShadow = true;
    addWallLanterns(g, Math.min(3.4, W * 0.28), 2.55, D * 0.5 + 0.1);

    // Optional ocean-facing patio deck & umbrellas strictly when road clearance permits
    if (isLocalOffsetClearOfRoad(g, 0, D * 0.5 + 3.2, roadGrid, 4.2)) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(W * 0.72, 0.22, 2.9), solidMat(0x6b4c34, 0.82, 0.05));
      deck.position.set(0, 0.11, D * 0.5 + 1.55);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(W * 0.72, 0.08, 0.08), darkMetalMat);
      rail.position.set(0, 1.0, D * 0.5 + 2.95);
      g.add(deck, rail);
      for (const tx of [-W * 0.18, W * 0.18]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6), darkMetalMat);
        pole.position.set(tx, 1.2, D * 0.5 + 1.9);
        const umb = new THREE.Mesh(new THREE.ConeGeometry(1.15, 0.45, 8), redMat);
        umb.position.set(tx, 2.35, D * 0.5 + 1.9);
        g.add(pole, umb);
      }
    }

    g.add(brickBase, upper, fascia, stripe, frontGlass, awn);
    addLocalSign(g, 0, H - 0.65, D * 0.5 + 0.3, 0, Math.min(W * 0.72, 9.6), 1.65, style.label, style);
    addLocalSign(g, W * 0.5 + 0.22, H - 0.65, 0, Math.PI / 2, Math.min(D * 0.62, 7.8), 1.45, style.label, style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 20. THE MARINA AT THE WHARF (543 North Shore Rd — coastal navy & white clapboard wharf dining!)
  // --------------------------------------------------------------------------
  if (br === 'marina') {
    const clapMat = createRibbedPanelMaterial('#6f7e8d', '#586675', 8);
    const navyMat = solidMat(0x16314a, 0.46, 0.18);
    const awnMat = createStripedAwningMaterial('#16314a', '#f8fafc');
    const glassMat = createStorefrontGlassMaterial('#132230', '#fef3c7', '#bae6fd', 6, true);

    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), clapMat);
    body.position.y = H * 0.5;
    body.castShadow = true;
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(W + 0.4, 0.7, D + 0.4), navyMat);
    fascia.position.y = H + 0.25;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(W + 0.55, 0.22, D + 0.55), trimWhiteMat);
    trim.position.y = H + 0.62;
    addFlatRoofMembrane(g, W, D, H + 0.3, roofDarkMat, hvacMat, true);

    // Lower + upper ocean-view dining windows
    const lowGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.78, 2.75), glassMat);
    lowGlass.position.set(0, 1.85, D * 0.5 + 0.08);
    const awn = new THREE.Mesh(new THREE.BoxGeometry(W * 0.82, 0.22, 1.5), awnMat);
    awn.position.set(0, 3.4, D * 0.5 + 0.72);
    awn.rotation.x = 0.25;
    if (H >= 6.4) {
      const hiGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.72, 1.75), glassMat);
      hiGlass.position.set(0, 5.15, D * 0.5 + 0.08);
      g.add(hiGlass);
    }
    addWallLanterns(g, Math.min(3.6, W * 0.3), 2.5, D * 0.5 + 0.1);

    if (isLocalOffsetClearOfRoad(g, 0, D * 0.5 + 3.0, roadGrid, 4.2)) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(W * 0.84, 0.24, 2.6), solidMat(0x7c6248, 0.85, 0.04));
      deck.position.set(0, 0.12, D * 0.5 + 1.35);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(W * 0.84, 0.09, 0.09), trimWhiteMat);
      rail.position.set(0, 1.05, D * 0.5 + 2.6);
      g.add(deck, rail);
    }

    g.add(body, fascia, trim, lowGlass, awn);
    addLocalSign(g, 0, H - 0.65, D * 0.5 + 0.28, 0, Math.min(W * 0.72, 11.2), 1.75, style.label, style);
    addLocalSign(g, W * 0.5 + 0.24, H - 0.65, 0, Math.PI / 2, Math.min(D * 0.6, 8.8), 1.5, style.label, style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 21. STANDALONE STOP & SHOP (540 Squire Rd — purple/green/orange bands + tower!)
  // --------------------------------------------------------------------------
  if (br === 'stopandshop') {
    const wallMat = createStuccoMaterial('#edeae2', 0.76);
    const purpleMat = solidMat(0x5d287d, 0.42, 0.16);
    const greenMat = solidMat(0x78be20, 0.42, 0.1);
    const orangeMat = solidMat(0xf58220, 0.42, 0.1);
    const glassMat = createStorefrontGlassMaterial('#241c2c', '#f8fafc', '#fef3c7', 8, true);

    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), wallMat);
    body.position.y = H * 0.5;
    body.castShadow = true;
    const bandP = new THREE.Mesh(new THREE.BoxGeometry(W + 0.35, 0.75, D + 0.35), purpleMat);
    bandP.position.y = H - 0.2;
    const bandG = new THREE.Mesh(new THREE.BoxGeometry(W + 0.4, 0.26, D + 0.4), greenMat);
    bandG.position.y = H + 0.3;
    const bandO = new THREE.Mesh(new THREE.BoxGeometry(W + 0.44, 0.22, D + 0.44), orangeMat);
    bandO.position.y = H + 0.54;

    const pW = Math.min(W * 0.34, 24);
    const portal = new THREE.Mesh(new THREE.BoxGeometry(pW, H + 2.0, 2.2), purpleMat);
    portal.position.set(0, (H + 2.0) * 0.5, D * 0.5 + 0.5);
    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(pW * 0.84, 4.0), glassMat);
    frontGlass.position.set(0, 2.05, D * 0.5 + 1.64);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(Math.min(W * 0.75, pW * 1.8), 0.3, 2.8), darkMetalMat);
    canopy.position.set(0, 4.35, D * 0.5 + 2.0);
    canopy.castShadow = true;

    g.add(body, bandP, bandG, bandO, portal, frontGlass, canopy);
    addLocalSign(g, 0, H - 0.2, D * 0.5 + 1.72, 0, Math.min(pW * 0.88, 17), 2.75, style.label, style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 22. DOLLAR TREE (147 Squire Rd — tan stucco + bright green fascia & canopy!)
  // --------------------------------------------------------------------------
  if (br === 'dollartree') {
    const wallMat = createStuccoMaterial('#e7e0d2', 0.78);
    const greenMat = solidMat(0x16803c, 0.42, 0.14);
    const limeMat = solidMat(0x84cc16, 0.4, 0.1);
    const glassMat = createStorefrontGlassMaterial('#1b2a22', '#ecfdf5', '#fef9c3', 6, true);

    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), wallMat);
    body.position.y = H * 0.5;
    body.castShadow = true;
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(W + 0.32, 0.85, D + 0.32), greenMat);
    fascia.position.y = H - 0.05;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(W + 0.38, 0.22, D + 0.38), limeMat);
    stripe.position.y = H + 0.45;
    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.58, 3.6), glassMat);
    frontGlass.position.set(0, 1.85, D * 0.5 + 0.1);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(W * 0.62, 0.26, 2.0), greenMat);
    canopy.position.set(0, 3.85, D * 0.5 + 1.0);

    g.add(body, fascia, stripe, frontGlass, canopy);
    addLocalSign(g, 0, H - 0.4, D * 0.5 + 0.3, 0, Math.min(W * 0.48, 12.5), 2.1, style.label, style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 23. STANDALONE CREDIT UNION / BANK (St. Jean's Credit Union — classical pediment & columns!)
  // --------------------------------------------------------------------------
  if (br === 'bank') {
    const brickMat = createBrickMaterial('#8a4b3a', '#5d362b', 5, 2);
    const stoneMat = solidMat(0xe7e3d8, 0.68, 0.06);
    const navyMat = solidMat(0x0b2545, 0.42, 0.2);
    const glassMat = createStorefrontGlassMaterial('#1a2432', '#dbeafe', '#e2e8f0', 5, true);

    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), brickMat);
    body.position.y = H * 0.5;
    body.castShadow = true;
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(W + 0.4, 0.65, D + 0.4), stoneMat);
    cornice.position.y = H + 0.25;
    addFlatRoofMembrane(g, W, D, H + 0.22, roofDarkMat, hvacMat, true);

    const portW = Math.min(W * 0.55, 11.2);
    const portH = Math.min(H - 0.4, 5.2);
    for (let ci = 0; ci < 4; ci++) {
      const cxOff = -portW * 0.42 + (ci * portW * 0.84) / 3;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, portH, 10), stoneMat);
      col.position.set(cxOff, portH * 0.5, D * 0.5 + 1.05);
      g.add(col);
    }
    const entab = new THREE.Mesh(new THREE.BoxGeometry(portW + 0.6, 0.72, 1.9), navyMat);
    entab.position.set(0, portH + 0.32, D * 0.5 + 0.85);
    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.68, 3.2), glassMat);
    frontGlass.position.set(0, 1.85, D * 0.5 + 0.08);

    g.add(body, cornice, entab, frontGlass);
    addLocalSign(g, 0, Math.min(H - 0.6, portH + 1.25), D * 0.5 + 0.3, 0, Math.min(W * 0.66, 9.4), 1.45, displayLabel, style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 24. GAS STATION CONVENIENCE MART (Sunoco, Mobil, Shell, Speedway + forecourt canopy if unmapped!)
  // --------------------------------------------------------------------------
  if (b.bk === 'fuel') {
    const wallMat = createStuccoMaterial('#eceae3', 0.74);
    const brandMat = solidMat(style.fasciaHex, 0.38, 0.22);
    const accentMat = basicMat(style.accentHex);
    const glassMat = createStorefrontGlassMaterial('#1e242c', '#e0f2fe', '#fef9c3', 5, true);

    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), wallMat);
    body.position.y = H * 0.5;
    body.castShadow = true;
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(W + 0.32, 0.78, D + 0.32), brandMat);
    fascia.position.y = H - 0.05;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(W + 0.38, 0.2, D + 0.38), accentMat);
    stripe.position.y = H + 0.35;
    addFlatRoofMembrane(g, W, D, H + 0.22, roofDarkMat, hvacMat, true);

    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.74, Math.min(2.85, H * 0.58)), glassMat);
    frontGlass.position.set(0, 1.65, D * 0.5 + 0.08);
    // Iconic blue outdoor ice-chest freezer box beside convenience store door
    const iceBox = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.15, 0.75), solidMat(0x2563eb, 0.45, 0.15));
    iceBox.position.set(Math.min(W * 0.38, 4.2), 0.58, D * 0.5 + 0.42);
    g.add(body, fascia, stripe, frontGlass, iceBox);
    addLocalSign(g, 0, H - 0.45, D * 0.5 + 0.28, 0, Math.min(W * 0.68, 7.2), 1.35, style.label, style);

    // If no standalone OSM a===9 canopy exists nearby (e.g., Sunoco 15 Squire, Mobil Squire), add compact forecourt canopy!
    if (!hasNearbyFuelCanopy(b) && isLocalOffsetClearOfRoad(g, 0, D * 0.5 + 6.5, roadGrid, 4.0)) {
      const cW = Math.min(W * 0.92, 13.5);
      const cD = 6.0;
      const cZ = D * 0.5 + 5.8;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(cW, 0.75, cD), brandMat);
      slab.position.set(0, 4.3, cZ);
      slab.castShadow = true;
      const cStripe = new THREE.Mesh(new THREE.BoxGeometry(cW + 0.08, 0.18, cD + 0.08), accentMat);
      cStripe.position.set(0, 4.0, cZ);
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(cW - 0.8, cD - 0.8), basicMat(0xf8fafc));
      glow.rotation.x = Math.PI / 2;
      glow.position.set(0, 3.9, cZ);
      g.add(slab, cStripe, glow);
      for (const px of [-cW * 0.28, cW * 0.28]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.36, 4.1, 0.36), solidMat(0xdbe2ea, 0.38, 0.5));
        col.position.set(px, 2.05, cZ);
        const isl = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.22, 2.8), solidMat(0x9ca3af, 0.85, 0.05));
        isl.position.set(px, 0.11, cZ);
        const pump = new THREE.Mesh(new THREE.BoxGeometry(0.54, 1.75, 0.85), solidMat(0x262c34, 0.45, 0.38));
        pump.position.set(px, 1.0, cZ + 0.65);
        g.add(col, isl, pump);
      }
      addLocalSign(g, 0, 4.34, cZ + cD * 0.5 + 0.08, 0, Math.min(cW * 0.52, 5.2), 0.72, style.label, style);
    }

    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 24B. VALVOLINE INSTANT OIL CHANGE (twin drive-thru service bays + blue/red racing fascia)
  // --------------------------------------------------------------------------
  if (br === 'valvoline') {
    const wallMat = createStuccoMaterial('#f1f5f9', 0.72);
    const blueMat = solidMat(0x004b93, 0.38, 0.22);
    const redMat = solidMat(0xe31837, 0.38, 0.22);
    const bayGlassMat = createStorefrontGlassMaterial('#182230', '#cbd5e1', '#93c5fd', 3, true);
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), wallMat);
    body.position.y = H * 0.5;
    body.castShadow = true;
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(W + 0.34, 0.85, D + 0.34), blueMat);
    fascia.position.y = H + 0.22;
    const redStripe = new THREE.Mesh(new THREE.BoxGeometry(W + 0.42, 0.24, D + 0.42), redMat);
    redStripe.position.y = H - 0.24;
    addFlatRoofMembrane(g, W, D, H + 0.22, roofDarkMat, hvacMat, true);
    // Twin drive-thru oil-change service bay roll-up doors
    const bayCount = W >= 14 ? 3 : 2;
    const bayW = Math.min(3.5, (W * 0.72) / bayCount);
    for (let i = 0; i < bayCount; i++) {
      const bx = -((bayCount - 1) * (bayW + 0.8)) * 0.5 + i * (bayW + 0.8);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(bayW + 0.28, 3.5, 0.2), redMat);
      frame.position.set(bx, 1.75, D * 0.5 + 0.04);
      const bayDoor = new THREE.Mesh(new THREE.PlaneGeometry(bayW, 3.25), bayGlassMat);
      bayDoor.position.set(bx, 1.65, D * 0.5 + 0.16);
      g.add(frame, bayDoor);
    }
    g.add(body, fascia, redStripe);
    addLocalSign(g, 0, H + 0.22, D * 0.5 + 0.28, 0, Math.min(W * 0.78, 9.5), 1.48, displayLabel, style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 24C. HERTZ CAR RENTAL (sleek jet-black & bright Hertz-yellow showroom & canopy)
  // --------------------------------------------------------------------------
  if (br === 'hertz') {
    const charcoalMat = createRibbedPanelMaterial('#262930', '#181a1f', 6);
    const yellowMat = solidMat(0xffd100, 0.36, 0.18);
    const blackMat = solidMat(0x111111, 0.42, 0.35);
    const glassMat = createStorefrontGlassMaterial('#181d26', '#fef08a', '#f8fafc', 6, true);
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), charcoalMat);
    body.position.y = H * 0.5;
    body.castShadow = true;
    const crown = new THREE.Mesh(new THREE.BoxGeometry(W + 0.42, 0.88, D + 0.42), blackMat);
    crown.position.y = H + 0.24;
    const yellowBand = new THREE.Mesh(new THREE.BoxGeometry(W + 0.52, 0.36, D + 0.52), yellowMat);
    yellowBand.position.y = H + 0.62;
    const glassH = Math.min(3.4, H * 0.52);
    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.82, glassH), glassMat);
    frontGlass.position.set(0, 0.5 + glassH * 0.5, D * 0.5 + 0.08);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(Math.min(W * 0.52, 14), 0.34, 2.4), yellowMat);
    canopy.position.set(0, Math.min(H - 1.2, 4.15), D * 0.5 + 1.2);
    canopy.castShadow = true;
    addFlatRoofMembrane(g, W, D, H + 0.24, roofDarkMat, hvacMat, true);
    g.add(body, crown, yellowBand, frontGlass, canopy);
    addLocalSign(g, 0, Math.min(H - 0.15, Math.max(4.8, H * 0.78)), D * 0.5 + 0.34, 0, Math.min(W * 0.55, 11.5), 1.85, displayLabel, style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 24D. TD BANK & ROCKLAND TRUST (emerald glass bank / New England colonial brick bank)
  // --------------------------------------------------------------------------
  if (br === 'tdbank' || br === 'rocklandtrust') {
    const isTD = br === 'tdbank';
    const wallMat = isTD
      ? createStuccoMaterial('#eef2f0', 0.68)
      : createBrickMaterial('#8a3c32', '#5b2e26', 5, 2);
    const fasciaMat = solidMat(style.fasciaHex, 0.38, 0.18);
    const accentMat = solidMat(style.accentHex, 0.36, 0.24);
    const glassMat = createStorefrontGlassMaterial(isTD ? '#0f3320' : '#182436', '#d1fae5', '#fef3c7', 5, true);
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), wallMat);
    body.position.y = H * 0.5;
    body.castShadow = true;
    const crown = new THREE.Mesh(new THREE.BoxGeometry(W + 0.4, 0.85, D + 0.4), fasciaMat);
    crown.position.y = H + 0.28;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(W + 0.48, 0.2, D + 0.48), accentMat);
    trim.position.y = H + 0.72;
    const glassH = Math.min(3.3, H * 0.55);
    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.76, glassH), glassMat);
    frontGlass.position.set(0, 0.75 + glassH * 0.5, D * 0.5 + 0.08);
    // Projecting entrance vestibule with pillars
    const portW = Math.min(W * 0.44, 6.8);
    const portH = Math.min(H + 1.0, 6.2);
    const portal = new THREE.Mesh(new THREE.BoxGeometry(portW, portH, 1.15), isTD ? fasciaMat : trimWhiteMat);
    portal.position.set(0, portH * 0.5, D * 0.5 + 0.45);
    portal.castShadow = true;
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(portW + 0.9, 0.28, 2.0), fasciaMat);
    canopy.position.set(0, Math.min(H - 1.0, 3.85), D * 0.5 + 1.15);
    addFlatRoofMembrane(g, W, D, H + 0.28, roofDarkMat, hvacMat, true);
    addWallLanterns(g, portW * 0.44, 2.65, D * 0.5 + 1.05);
    g.add(body, crown, trim, frontGlass, portal, canopy);
    addLocalSign(g, 0, Math.min(H + 0.15, Math.max(4.35, portH - 0.9)), D * 0.5 + 1.12, 0, Math.min(W * 0.78, 9.4), 1.58, displayLabel, style);
    if (D >= 8.5) {
      const sideY = Math.min(H - 0.35, Math.max(4.1, H * 0.78));
      const sideW = Math.min(D * 0.62, 7.6);
      addLocalSign(g, W * 0.5 + 0.24, sideY, 0, Math.PI / 2, sideW, 1.38, displayLabel, style);
      addLocalSign(g, -W * 0.5 - 0.24, sideY, 0, -Math.PI / 2, sideW, 1.38, displayLabel, style);
    }
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 24E. TWIST & SHAKE ICE CREAM (iconic Revere Beach soft-serve stand!)
  // --------------------------------------------------------------------------
  if (br === 'twistnshake') {
    const clapMat = createStuccoMaterial('#fff7fa', 0.72);
    const pinkMat = solidMat(0xdb2777, 0.42, 0.12);
    const aquaMat = solidMat(0x38bdf8, 0.42, 0.12);
    const winMat = createStorefrontGlassMaterial('#3b1830', '#fce7f3', '#fef08a', 4, true);
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), clapMat);
    body.position.y = H * 0.5;
    body.castShadow = true;
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(W + 0.36, 0.72, D + 0.36), pinkMat);
    cornice.position.y = H + 0.22;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(W + 0.44, 0.2, D + 0.44), aquaMat);
    trim.position.y = H + 0.56;
    const serveWin = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.74, Math.min(2.2, H * 0.44)), winMat);
    serveWin.position.set(0, 1.95, D * 0.5 + 0.08);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(W * 0.78, 0.16, 0.65), trimWhiteMat);
    counter.position.set(0, 1.02, D * 0.5 + 0.32);
    const awn = new THREE.Mesh(
      new THREE.BoxGeometry(W * 0.88, 0.22, 1.65),
      createStripedAwningMaterial('#db2777', '#ffffff')
    );
    awn.position.set(0, Math.min(H - 0.75, 3.25), D * 0.5 + 0.78);
    awn.rotation.x = 0.24;
    awn.castShadow = true;
    addFlatRoofMembrane(g, W, D, H + 0.22, roofDarkMat, hvacMat, false);
    g.add(body, cornice, trim, serveWin, counter, awn);
    addLocalSign(g, 0, Math.min(H - 0.15, Math.max(3.8, H * 0.8)), D * 0.5 + 0.28, 0, Math.min(W * 0.86, 8.2), 1.48, displayLabel, style);
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 25. LOCAL STANDALONE RESTAURANTS, DINERS, CAFES, PIZZERIAS & TAVERNS
  // --------------------------------------------------------------------------
  const isFood =
    b.bk === 'restaurant' ||
    b.bk === 'fast_food' ||
    b.bk === 'cafe' ||
    br === 'newbridge' ||
    br === 'esquite' ||
    br === 'nicksbistro' ||
    br === 'murrays' ||
    br === 'demainos' ||
    br === 'pizzeria' ||
    br === 'dominos' ||
    br === 'papajohns';
  if (isFood) {
    const lowName = (b.n ?? '').toLowerCase();
    const isDiner = lowName.includes('diner');
    const isCafe = b.bk === 'cafe' || br === 'esquite' || lowName.includes('chocolaffee') || lowName.includes('valsos') || lowName.includes('santa fe');

    const wallMat = isDiner
      ? createRibbedPanelMaterial('#d6dbe2', '#aab3bf', 8)
      : isCafe
        ? createStuccoMaterial('#ede6da', 0.76)
        : createBrickMaterial('#853d33', '#543028', 5, 2);
    const dadoMat = solidMat(isDiner ? 0x991b1b : 0x5c5852, 0.65, isDiner ? 0.35 : 0.05);
    const fasciaMat = solidMat(style.fasciaHex, 0.44, 0.18);
    const accentMat = solidMat(style.accentHex, 0.38, 0.18);
    const glassMat = createStorefrontGlassMaterial(
      isDiner ? '#1f242c' : '#261d18',
      isCafe ? '#fef3c7' : '#fde68a',
      isDiner ? '#e0f2fe' : '#fed7aa',
      5,
      true
    );

    const dado = new THREE.Mesh(new THREE.BoxGeometry(W + 0.12, 0.85, D + 0.12), dadoMat);
    dado.position.y = 0.425;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), wallMat);
    body.position.y = H * 0.5;
    body.castShadow = true;

    if (isCafe) {
      const cedarPanel = new THREE.Mesh(
        new THREE.BoxGeometry(W * 0.34, H - 0.25, 0.24),
        createWoodSlatMaterial('#9f683a', 3)
      );
      cedarPanel.position.set(W * 0.28, H * 0.5, D * 0.5 + 0.06);
      g.add(cedarPanel);
    }

    const cornice = new THREE.Mesh(new THREE.BoxGeometry(W + 0.34, 0.66, D + 0.34), fasciaMat);
    cornice.position.y = H + 0.22;
    const accentBand = new THREE.Mesh(new THREE.BoxGeometry(W + 0.42, 0.18, D + 0.42), accentMat);
    accentBand.position.y = H + 0.56;
    addFlatRoofMembrane(g, W, D, H + 0.22, roofDarkMat, hvacMat, true);

    const glassH = Math.min(2.85, H * 0.52);
    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.78, glassH), glassMat);
    frontGlass.position.set(0, 0.8 + glassH * 0.5, D * 0.5 + 0.08);
    if (D >= 8.5) {
      const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(D * 0.62, glassH * 0.92), glassMat);
      sideGlass.position.set(W * 0.5 + 0.08, 0.8 + glassH * 0.48, 0);
      sideGlass.rotation.y = Math.PI / 2;
      g.add(sideGlass);
    }

    const awnMat = style.stripedAwning
      ? createStripedAwningMaterial(style.stripedAwning[0], style.stripedAwning[1])
      : fasciaMat;
    const awn = new THREE.Mesh(new THREE.BoxGeometry(Math.min(W * 0.84, 16), 0.22, 1.45), awnMat);
    awn.position.set(0, Math.min(H - 0.85, 3.45), D * 0.5 + 0.72);
    awn.rotation.x = 0.24;
    awn.castShadow = true;
    addWallLanterns(g, Math.min(3.2, W * 0.32), 2.55, D * 0.5 + 0.1);

    g.add(dado, body, cornice, accentBand, frontGlass, awn);
    addLocalSign(g, 0, Math.min(H - 0.35, Math.max(3.95, H * 0.78)), D * 0.5 + 0.28, 0, Math.min(W * 0.78, 9.2), 1.48, displayLabel, style);
    if (D >= 10) {
      const sideY = Math.min(H - 0.4, Math.max(3.95, H * 0.78));
      const sideW = Math.min(D * 0.6, 6.8);
      addLocalSign(g, W * 0.5 + 0.22, sideY, 0, Math.PI / 2, sideW, 1.28, displayLabel, style);
      addLocalSign(g, -W * 0.5 - 0.22, sideY, 0, -Math.PI / 2, sideW, 1.28, displayLabel, style);
    }
    parent.add(g);
    return;
  }

  // --------------------------------------------------------------------------
  // 26. STANDALONE LOCAL RETAIL (New Deal Fruit, Blanchards, Convenient, Pine River Fish Market, etc.)
  // --------------------------------------------------------------------------
  {
    const isMarket = br === 'newdeal' || br === 'convenient' || (b.n ?? '').toLowerCase().includes('market');
    const wallMat = isMarket
      ? createBrickMaterial('#8d473a', '#59332a', 5, 2)
      : createStuccoMaterial('#eae5db', 0.76);
    const fasciaMat = solidMat(style.fasciaHex, 0.46, 0.16);
    const accentMat = solidMat(style.accentHex, 0.42, 0.14);
    const glassMat = createStorefrontGlassMaterial('#202630', '#f8fafc', '#fef3c7', 5, true);

    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), wallMat);
    body.position.y = H * 0.5;
    body.castShadow = true;
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(W + 0.32, 0.68, D + 0.32), fasciaMat);
    cornice.position.y = H + 0.2;
    const band = new THREE.Mesh(new THREE.BoxGeometry(W + 0.38, 0.18, D + 0.38), accentMat);
    band.position.y = H + 0.52;
    addFlatRoofMembrane(g, W, D, H + 0.2, roofDarkMat, hvacMat, true);

    const glassH = Math.min(3.0, H * 0.55);
    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.76, glassH), glassMat);
    frontGlass.position.set(0, 0.65 + glassH * 0.5, D * 0.5 + 0.08);
    const awnMat = style.stripedAwning
      ? createStripedAwningMaterial(style.stripedAwning[0], style.stripedAwning[1])
      : br === 'newdeal'
        ? createStripedAwningMaterial('#166534', '#dc2626')
        : fasciaMat;
    const awn = new THREE.Mesh(new THREE.BoxGeometry(Math.min(W * 0.82, 16), 0.22, 1.45), awnMat);
    awn.position.set(0, Math.min(H - 0.85, 3.45), D * 0.5 + 0.72);
    awn.rotation.x = 0.24;
    awn.castShadow = true;

    g.add(body, cornice, band, frontGlass, awn);
    addLocalSign(g, 0, Math.min(H - 0.35, Math.max(4.0, H * 0.76)), D * 0.5 + 0.28, 0, Math.min(W * 0.78, 9.6), 1.5, displayLabel, style);
    if (D >= 8.5) {
      const sideY = Math.min(H - 0.38, Math.max(3.95, H * 0.76));
      const sideW = Math.min(D * 0.6, 6.4);
      addLocalSign(g, W * 0.5 + 0.22, sideY, 0, Math.PI / 2, sideW, 1.24, displayLabel, style);
      addLocalSign(g, -W * 0.5 - 0.22, sideY, 0, -Math.PI / 2, sideW, 1.24, displayLabel, style);
    }
    parent.add(g);
    return;
  }
}

/**
 * Mounts an architectural illuminated channel-letter fascia sign & optional colored awning
 * FLUSH against a building's actual exterior wall (zero floating stick billboards!).
 */
function mountFlushFacadeSign(
  parent: THREE.Group,
  x: number,
  y: number,
  z: number,
  nx: number,
  nz: number,
  signW: number,
  signH: number,
  label: string,
  style: BrandStyle,
  withAwning = true
): void {
  const holder = new THREE.Group();
  holder.position.set(x + nx * 0.18, y, z + nz * 0.18);
  holder.rotation.y = Math.atan2(nx, nz);

  const tex = createBrandSignTexture(label, style);
  const backing = new THREE.Mesh(
    new THREE.BoxGeometry(signW + 0.25, signH + 0.18, 0.28),
    solidMat(style.fasciaHex, 0.48, 0.22)
  );
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(signW, signH),
    new THREE.MeshBasicMaterial({ map: tex })
  );
  face.position.z = 0.155;
  holder.add(backing, face);

  if (withAwning && y >= 3.2) {
    const awnW = Math.min(signW * 1.05, 13);
    const awn = new THREE.Mesh(
      new THREE.BoxGeometry(awnW, 0.22, 1.55),
      solidMat(style.accentHex, 0.65, 0.12)
    );
    awn.position.set(0, -signH * 0.5 - 0.45, 0.72);
    awn.rotation.x = 0.22;
    awn.castShadow = true;
    holder.add(awn);
  }

  parent.add(holder);
}

/**
 * Mounts a grounded 3D street-level storefront (bulkhead, pilasters, illuminated glass
 * display windows + double doors, sloped striped/accent awning, wall lanterns & fascia sign)
 * across y = 0..4.35m on mixed-use multi-story buildings and plaza/tower ground-floor bays.
 */
function mountGroundFloorStorefront(
  parent: THREE.Group,
  x: number,
  z: number,
  nx: number,
  nz: number,
  maxW: number,
  baseY: number,
  label: string,
  style: BrandStyle
): void {
  if (maxW < 2.4) return;
  const storeW = Math.min(maxW, Math.max(3.4, 7.6 * Math.min(style.signScale ?? 1.0, 1.15)));
  const holder = new THREE.Group();
  holder.position.set(x + nx * 0.12, baseY, z + nz * 0.12);
  holder.rotation.y = Math.atan2(nx, nz);

  const bulkheadMat = solidMat(style.fasciaHex, 0.56, 0.18);
  const trimMat = solidMat(0x262b33, 0.45, 0.35);
  const awnMat = solidMat(style.accentHex, 0.68, 0.08);
  const stripeMat = solidMat(0xf8fafc, 0.62, 0.06);
  const glassBays = Math.min(4, Math.max(2, Math.round(storeW / 2.4)));
  const glassMat = createStorefrontGlassMaterial('#242933', '#f8f2e4', '#fde68a', glassBays, true);

  // Bulkhead knee-wall across ground sill (y = 0..0.64, z = -0.05..0.17)
  const bulkhead = new THREE.Mesh(new THREE.BoxGeometry(storeW, 0.64, 0.22), bulkheadMat);
  bulkhead.position.set(0, 0.32, 0.06);

  // Flanking pilasters framing the bay (y = 0..4.35)
  const pilasterGeom = new THREE.BoxGeometry(0.28, 4.35, 0.3);
  const leftPil = new THREE.Mesh(pilasterGeom, trimMat);
  leftPil.position.set(-storeW * 0.5 + 0.14, 2.175, 0.08);
  const rightPil = new THREE.Mesh(pilasterGeom, trimMat);
  rightPil.position.set(storeW * 0.5 - 0.14, 2.175, 0.08);

  // Warm illuminated storefront display glazing + double entrance doors (y = 0.64..3.16)
  const glassW = Math.max(1.8, storeW - 0.56);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(glassW, 2.52), glassMat);
  glass.position.set(0, 1.9, 0.175);

  holder.add(bulkhead, leftPil, rightPil, glass);

  // Slim open doorway framing mullions (no opaque center covering the glass)
  if (storeW >= 4.2) {
    const jambGeom = new THREE.BoxGeometry(0.09, 2.46, 0.08);
    const leftJamb = new THREE.Mesh(jambGeom, trimMat);
    leftJamb.position.set(-0.92, 1.24, 0.195);
    const rightJamb = new THREE.Mesh(jambGeom, trimMat);
    rightJamb.position.set(0.92, 1.24, 0.195);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.09, 0.08), trimMat);
    lintel.position.set(0, 2.46, 0.195);
    holder.add(leftJamb, rightJamb, lintel);
  }

  // Upper dark sign-band transom beam (y = 3.38..4.35)
  const signBand = new THREE.Mesh(new THREE.BoxGeometry(storeW + 0.12, 0.96, 0.32), bulkheadMat);
  signBand.position.set(0, 3.88, 0.1);

  // Sloped storefront awning at y = 3.22m with thin front valance trim
  const awnW = Math.min(storeW * 0.98, 12.5);
  const awn = new THREE.Mesh(new THREE.BoxGeometry(awnW, 0.18, 1.38), awnMat);
  awn.position.set(0, 3.22, 0.68);
  awn.rotation.x = 0.24;
  awn.castShadow = true;

  const valance = new THREE.Mesh(new THREE.BoxGeometry(awnW + 0.02, 0.18, 0.06), stripeMat);
  valance.position.set(0, 2.96, 1.36);

  holder.add(signBand, awn, valance);

  // Flanking warm architectural wall lanterns at pedestrian eye height
  if (storeW >= 4.8) {
    addWallLanterns(holder, Math.min(storeW * 0.44, 4.8), 2.55, 0.14);
  }

  // Crisp illuminated sign centered cleanly inside the ground-floor fascia band (y = 3.92)
  const signW = Math.min(storeW * 0.88, 9.6);
  const signH = Math.min(0.84, Math.max(0.68, signW * 0.14));
  addLocalSign(holder, 0, 3.92, 0.28, 0, signW, signH, label, style);

  parent.add(holder);
}

/**
 * Helper to mount a clearance-checked hotel drive-up porte-cochère canopy at street level.
 */
function mountHotelPorteCochere(
  parent: THREE.Group,
  x: number,
  z: number,
  nx: number,
  nz: number,
  baseY: number,
  style: BrandStyle,
  roadGrid: RoadClearanceGrid | undefined,
  maxW: number
): void {
  const canopyW = Math.min(maxW * 0.65, 9.6);
  const canopyD = 5.4;
  const checkX = x + nx * (canopyD + 0.6);
  const checkZ = z + nz * (canopyD + 0.6);
  if (roadGrid && roadGrid.minCurbClearance(checkX, checkZ) < 4.5) return;
  if (!roadGrid) return;

  const holder = new THREE.Group();
  holder.position.set(x + nx * 0.1, baseY, z + nz * 0.1);
  holder.rotation.y = Math.atan2(nx, nz);

  const roofMat = solidMat(style.fasciaHex, 0.44, 0.24);
  const trimMat = solidMat(style.accentHex, 0.38, 0.28);
  const colMat = solidMat(0xe5e7eb, 0.58, 0.12);
  const glowMat = basicMat(0xfff4d6);

  const slab = new THREE.Mesh(new THREE.BoxGeometry(canopyW, 0.58, canopyD), roofMat);
  slab.position.set(0, 4.15, canopyD * 0.5);
  slab.castShadow = true;
  const band = new THREE.Mesh(new THREE.BoxGeometry(canopyW + 0.12, 0.16, canopyD + 0.12), trimMat);
  band.position.set(0, 3.92, canopyD * 0.5);
  const underLight = new THREE.Mesh(new THREE.PlaneGeometry(canopyW - 0.8, canopyD - 0.8), glowMat);
  underLight.rotation.x = Math.PI / 2;
  underLight.position.set(0, 3.84, canopyD * 0.5);
  holder.add(slab, band, underLight);

  const colGeom = new THREE.BoxGeometry(0.42, 4.0, 0.42);
  for (const sx of [-1, 1]) {
    const col = new THREE.Mesh(colGeom, colMat);
    col.position.set(sx * (canopyW * 0.42), 2.0, canopyD - 0.45);
    col.castShadow = true;
    holder.add(col);
  }

  parent.add(holder);
}

let cachedUsFlagTex: THREE.CanvasTexture | null = null;
function getUsFlagTexture(): THREE.CanvasTexture {
  if (cachedUsFlagTex) return cachedUsFlagTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 144;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const sh = c.height / 13;
  for (let i = 0; i < 13; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#b22234' : '#ffffff';
    ctx.fillRect(0, i * sh, c.width, sh + 0.5);
  }
  ctx.fillStyle = '#3c3b6e';
  ctx.fillRect(0, 0, c.width * 0.42, sh * 7);
  ctx.fillStyle = '#ffffff';
  for (let r = 0; r < 5; r++) {
    for (let col = 0; col < 6; col++) {
      ctx.fillRect(7 + col * 16, 6 + r * 14, 4, 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedUsFlagTex = tex;
  return tex;
}

/**
 * Mounts an authentic New England school campus entrance portico (fluted limestone columns,
 * crimson/navy & gold pediment, illuminated double entrance doors, granite steps) plus
 * a clearance-checked aluminum flagpole flying the US flag — and for Revere High School,
 * a signature Patriots rooftop clock pediment above the main School Street facade!
 */
function mountSchoolEntranceCampus(
  parent: THREE.Group,
  x: number,
  z: number,
  nx: number,
  nz: number,
  baseY: number,
  buildingH: number,
  frontLen: number,
  br: string | undefined,
  style: BrandStyle,
  roadGrid: RoadClearanceGrid | undefined
): void {
  const portW = Math.min(Math.max(7.2, frontLen * 0.34), 12.6);
  const portD = 2.35;
  const portH = Math.min(Math.max(4.4, buildingH * 0.48), 5.6);

  // Skip protruding portico only if literally touching curb (< 2.4m)
  if (roadGrid && roadGrid.minCurbClearance(x + nx * (portD + 0.5), z + nz * (portD + 0.5)) < 2.2) {
    return;
  }

  const holder = new THREE.Group();
  holder.position.set(x + nx * 0.12, baseY, z + nz * 0.12);
  holder.rotation.y = Math.atan2(nx, nz);

  const stoneMat = solidMat(0xebe6da, 0.72, 0.04);
  const graniteMat = solidMat(0x9ca3af, 0.82, 0.06);
  const fasciaMat = solidMat(style.fasciaHex, 0.42, 0.18);
  const goldTrimMat = solidMat(style.accentHex, 0.32, 0.48);
  const entryGlassMat = createStorefrontGlassMaterial('#1e293b', '#e0f2fe', '#fef3c7', 4, true);

  // Granite entry landing & steps
  const step1 = new THREE.Mesh(new THREE.BoxGeometry(portW + 0.9, 0.32, portD + 0.8), graniteMat);
  step1.position.set(0, 0.16, portD * 0.5 + 0.2);
  const step2 = new THREE.Mesh(new THREE.BoxGeometry(portW + 0.4, 0.24, portD + 0.35), graniteMat);
  step2.position.set(0, 0.44, portD * 0.5);
  holder.add(step1, step2);

  // Recessed illuminated school vestibule glass & double entry doors flush on facade
  const vestW = portW * 0.76;
  const vestH = Math.min(3.5, portH - 0.85);
  const vestFrame = new THREE.Mesh(new THREE.BoxGeometry(vestW + 0.4, vestH + 0.3, 0.24), fasciaMat);
  vestFrame.position.set(0, 0.56 + vestH * 0.5, 0.08);
  const vestGlass = new THREE.Mesh(new THREE.PlaneGeometry(vestW, vestH), entryGlassMat);
  vestGlass.position.set(0, 0.56 + vestH * 0.5, 0.22);
  holder.add(vestFrame, vestGlass);

  // 4 classical limestone columns supporting the portico canopy
  const colH = portH - 0.56;
  const colGeom = new THREE.CylinderGeometry(0.22, 0.26, colH, 10);
  const colOffsets = [-portW * 0.44, -portW * 0.16, portW * 0.16, portW * 0.44];
  for (const cxOff of colOffsets) {
    const col = new THREE.Mesh(colGeom, stoneMat);
    col.position.set(cxOff, 0.56 + colH * 0.5, portD - 0.35);
    col.castShadow = true;
    holder.add(col);
  }

  // Entablature roof slab + school-color frieze + gold cornice trim
  const slab = new THREE.Mesh(new THREE.BoxGeometry(portW + 0.6, 0.58, portD + 0.35), stoneMat);
  slab.position.set(0, portH + 0.22, portD * 0.5);
  slab.castShadow = true;
  const frieze = new THREE.Mesh(new THREE.BoxGeometry(portW + 0.66, 0.24, portD + 0.4), fasciaMat);
  frieze.position.set(0, portH + 0.52, portD * 0.5);
  const goldStrip = new THREE.Mesh(new THREE.BoxGeometry(portW + 0.72, 0.12, portD + 0.44), goldTrimMat);
  goldStrip.position.set(0, portH + 0.68, portD * 0.5);
  holder.add(slab, frieze, goldStrip);

  // Warm flanking wall lanterns
  addWallLanterns(holder, vestW * 0.52, 2.75, 0.14);

  // Signature Revere High School Patriots rooftop clock cupola pediment!
  if (br === 'revere_high') {
    const pedW = Math.min(portW * 1.15, 13.5);
    const pedBox = new THREE.Mesh(new THREE.BoxGeometry(pedW, 2.2, 1.4), stoneMat);
    pedBox.position.set(0, buildingH + 1.1, -0.5);
    const pedCap = new THREE.Mesh(new THREE.BoxGeometry(pedW + 0.5, 0.32, 1.7), fasciaMat);
    pedCap.position.set(0, buildingH + 2.3, -0.5);
    const pedGold = new THREE.Mesh(new THREE.BoxGeometry(pedW + 0.58, 0.14, 1.76), goldTrimMat);
    pedGold.position.set(0, buildingH + 2.5, -0.5);
    const clockMat = new THREE.MeshStandardMaterial({
      color: 0xfff8dc,
      emissive: 0xffe4a0,
      emissiveIntensity: 0.75,
      roughness: 0.3,
    });
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.16, 18), clockMat);
    dial.rotation.x = Math.PI * 0.5;
    dial.position.set(0, buildingH + 1.15, 0.22);
    holder.add(pedBox, pedCap, pedGold, dial);
  }

  // Clearance-checked brushed-aluminum school flagpole + US flag on front lawn/plaza
  const poleLocalX = portW * 0.5 + 2.6;
  const poleLocalZ = 3.8;
  const ry = holder.rotation.y;
  const poleWX = holder.position.x + poleLocalX * Math.cos(ry) + poleLocalZ * Math.sin(ry);
  const poleWZ = holder.position.z - poleLocalX * Math.sin(ry) + poleLocalZ * Math.cos(ry);
  if (!roadGrid || roadGrid.minCurbClearance(poleWX, poleWZ) >= 3.0) {
    const poleMat = solidMat(0xd1d5db, 0.28, 0.85);
    const poleH = 8.8;
    const poleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.45, 10), graniteMat);
    poleBase.position.set(poleLocalX, 0.225, poleLocalZ);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, poleH, 8), poleMat);
    pole.position.set(poleLocalX, poleH * 0.5, poleLocalZ);
    pole.castShadow = true;
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), goldTrimMat);
    finial.position.set(poleLocalX, poleH + 0.1, poleLocalZ);
    const flagMat = new THREE.MeshStandardMaterial({
      map: getUsFlagTexture(),
      roughness: 0.75,
      side: THREE.DoubleSide,
    });
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.18), flagMat);
    flag.position.set(poleLocalX + 1.08, poleH - 0.68, poleLocalZ);
    holder.add(poleBase, pole, finial, flag);
  }

  parent.add(holder);
}

/**
 * Builds a rich 3D architectural storefront entrance portal flush onto a multi-tenant shopping plaza wall
 * (e.g., Target arch + red spheres, Burlington red tower, CVS pediment, Bank of America Financial Center,
 *  Stop & Shop canopy, Harley-Davidson showroom, Hook & Reel coastal facade, Dunkin', Dollar Tree!).
 */
function mountPlazaTenantPortal(
  parent: THREE.Group,
  x: number,
  z: number,
  nx: number,
  nz: number,
  buildingH: number,
  maxW: number,
  label: string,
  br: string | undefined,
  style: BrandStyle,
  baseY = 0
): void {
  const portalW = Math.min(maxW, Math.max(8.5, 9.2 * (style.signScale ?? 1.0)));
  const portalH = Math.min(buildingH + 1.4, 13.6);
  const holder = new THREE.Group();
  holder.position.set(x + nx * 0.12, baseY, z + nz * 0.12);
  holder.rotation.y = Math.atan2(nx, nz);

  const wallColor =
    br === 'target'
      ? '#dfd5c5'
      : br === 'burlington'
        ? '#f0ece4'
        : br === 'cvs'
          ? '#8c3c32'
          : br === 'boa'
            ? '#e5e8ee'
            : br === 'stopandshop'
              ? '#f3f1f6'
              : br === 'harley'
                ? '#22252a'
                : br === 'hookandreel'
                  ? '#1e3a5f'
                  : br === 'dunkin'
                    ? '#fff7ed'
                    : br === 'dollartree'
                      ? '#edf7ee'
                      : br === 'tmobile'
                        ? '#f5edf4'
                        : br === 'verizon'
                          ? '#f0f1f3'
                          : br === 'planetfitness'
                            ? '#3b1670'
                            : br === 'staples'
                              ? '#f4f0ec'
                              : br === 'advanceauto'
                                ? '#262930'
                                : br === 'ninetynine'
                                  ? '#183a26'
                                  : '#ece9e1';
  const wallMat =
    br === 'cvs'
      ? createBrickMaterial('#8c3c32', '#5a2f28', 3, 2)
      : br === 'harley' || br === 'advanceauto'
        ? solidMat(0x22252a, 0.52, 0.35)
        : br === 'planetfitness'
          ? solidMat(0x4c1d95, 0.48, 0.16)
          : br === 'ninetynine'
            ? createBrickMaterial('#6e362c', '#47261f', 3, 2)
            : createStuccoMaterial(wallColor, 0.74);
  const accentMat = solidMat(style.fasciaHex, 0.42, 0.18);
  const trimAccentMat = solidMat(style.accentHex, 0.4, 0.22);
  const glassMat = createStorefrontGlassMaterial(
    br === 'target' || br === 'staples' ? '#cc0000' : br === 'harley' ? '#ea580c' : br === 'planetfitness' ? '#5b21b6' : '#1f242c',
    '#f8fafc',
    br === 'planetfitness' ? '#fef08a' : '#fef3c7',
    4,
    true
  );

  // Projecting storefront bay surround
  const surround = new THREE.Mesh(new THREE.BoxGeometry(portalW, portalH, 1.35), wallMat);
  surround.position.set(0, portalH * 0.5, 0.55);
  surround.castShadow = true;
  const crown = new THREE.Mesh(new THREE.BoxGeometry(portalW + 0.45, 0.65, 1.65), accentMat);
  crown.position.set(0, portalH + 0.15, 0.58);

  // Ground-floor illuminated glass entrance doors & vestibule canopy
  const doors = new THREE.Mesh(new THREE.PlaneGeometry(portalW * 0.72, 3.8), glassMat);
  doors.position.set(0, 1.95, 1.25);
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(portalW * 0.84, 0.28, 2.2), accentMat);
  canopy.position.set(0, 4.15, 1.85);
  canopy.castShadow = true;

  holder.add(surround, crown, doors, canopy);

  // Iconic brand-specific architectural portal details
  if (br === 'target') {
    const sphereMat = solidMat(0xcc0000, 0.45, 0.08);
    for (let i = -2; i <= 2; i++) {
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), sphereMat);
      ball.position.set(i * 2.1, 0.42, 3.4);
      ball.castShadow = true;
      holder.add(ball);
    }
  } else if (br === 'planetfitness') {
    // Iconic vibrant yellow Judgement Free Zone cornice band & vertical purple/gold fins!
    const pfYellow = solidMat(0xfacc15, 0.34, 0.18);
    const topBand = new THREE.Mesh(new THREE.BoxGeometry(portalW + 0.6, 0.42, 1.76), pfYellow);
    topBand.position.set(0, portalH + 0.52, 0.62);
    const midBand = new THREE.Mesh(new THREE.BoxGeometry(portalW + 0.52, 0.28, 1.72), pfYellow);
    midBand.position.set(0, 4.44, 0.64);
    holder.add(topBand, midBand);
  } else if (br === 'harley') {
    const orangeBar = new THREE.Mesh(new THREE.BoxGeometry(portalW + 0.55, 0.34, 1.72), solidMat(0xf97316, 0.38, 0.22));
    orangeBar.position.set(0, 4.45, 0.62);
    const finGeom = new THREE.BoxGeometry(0.42, portalH + 0.6, 1.95);
    const steelMat = solidMat(0x111317, 0.38, 0.62);
    for (const sx of [-1, 1]) {
      const fin = new THREE.Mesh(finGeom, steelMat);
      fin.position.set(sx * (portalW * 0.5 - 0.15), portalH * 0.5 + 0.2, 0.7);
      holder.add(fin);
    }
    holder.add(orangeBar);
  } else if (br === 'hookandreel') {
    const whiteTrim = solidMat(0xf8fafc, 0.5, 0.08);
    const ropeBand = new THREE.Mesh(new THREE.BoxGeometry(portalW + 0.5, 0.28, 1.7), solidMat(0xd97706, 0.55, 0.12));
    ropeBand.position.set(0, 4.48, 0.65);
    const gable = new THREE.Mesh(new THREE.CylinderGeometry(0.08, portalW * 0.42, 1.5, 3), whiteTrim);
    gable.rotation.y = Math.PI / 6;
    gable.scale.set(1, 1, 0.22);
    gable.position.set(0, portalH + 0.9, 1.0);
    holder.add(ropeBand, gable);
    addWallLanterns(holder, portalW * 0.4, 2.7, 1.24);
  } else if (br === 'dunkin') {
    const orangeBand = new THREE.Mesh(new THREE.BoxGeometry(portalW + 0.5, 0.34, 1.72), solidMat(0xff671f, 0.42, 0.08));
    orangeBand.position.set(0, portalH - 0.25, 0.62);
    const magentaBand = new THREE.Mesh(new THREE.BoxGeometry(portalW + 0.5, 0.26, 1.74), solidMat(0xda1884, 0.42, 0.08));
    magentaBand.position.set(0, 4.42, 0.64);
    holder.add(orangeBand, magentaBand);
  } else if (br === 'dollartree') {
    const greenCap = new THREE.Mesh(new THREE.BoxGeometry(portalW + 0.52, 0.52, 1.72), solidMat(0x15803d, 0.42, 0.1));
    greenCap.position.set(0, portalH + 0.4, 0.6);
    const pilGeom = new THREE.BoxGeometry(0.36, portalH, 0.36);
    const whiteMat = solidMat(0xf8fafc, 0.52, 0.05);
    for (const sx of [-1, 1]) {
      const pil = new THREE.Mesh(pilGeom, whiteMat);
      pil.position.set(sx * (portalW * 0.48), portalH * 0.5, 1.28);
      holder.add(pil);
    }
    holder.add(greenCap);
  } else {
    const subStripe = new THREE.Mesh(new THREE.BoxGeometry(portalW + 0.48, 0.2, 1.68), trimAccentMat);
    subStripe.position.set(0, 4.38, 0.62);
    holder.add(subStripe);
  }

  // Crisp illuminated brand channel-letter sign mounted on upper portal facade
  const signW = Math.min(portalW * 0.88, 12.5);
  const signH = Math.min(2.55, 1.6 * Math.sqrt(style.signScale ?? 1));
  addLocalSign(holder, 0, Math.min(portalH - 1.5, Math.max(6.2, portalH * 0.68)), 1.3, 0, signW, signH, label, style);

  parent.add(holder);
}

/**
 * Builds a REAL open-sided 3D illuminated gas station canopy (Shell, Sunoco, Mobil, Speedway, BJ's Gas)
 * with structural columns, wraparound brand fascia, glowing white ceiling lights, fuel pump islands & price pylon!
 */
function buildGasStationCanopy(parent: THREE.Group, b: BuildingData, style: BrandStyle): void {
  if (!b.ob) return;
  const [cx, cz, ux, uz, hl, hw] = b.ob;
  const len = Math.max(8, hl * 2);
  const wid = Math.max(6, hw * 2);
  const canopyY = 4.6;
  const fasciaH = 1.05;

  const g = new THREE.Group();
  g.position.set(cx, getTerrainHeight(cx, cz), cz);
  g.rotation.y = Math.atan2(ux, uz);

  const fasciaMat = new THREE.MeshStandardMaterial({
    color: style.fasciaHex,
    roughness: 0.35,
    metalness: 0.25,
  });
  const accentMat = new THREE.MeshBasicMaterial({ color: style.accentHex });
  const whiteGlowMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xdbe2ea, roughness: 0.38, metalness: 0.55 });
  const pumpMat = new THREE.MeshStandardMaterial({ color: 0x262c34, roughness: 0.45, metalness: 0.4 });

  const roofSlab = new THREE.Mesh(new THREE.BoxGeometry(wid, fasciaH, len), fasciaMat);
  roofSlab.position.y = canopyY;
  roofSlab.castShadow = true;
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(wid + 0.08, 0.22, len + 0.08), accentMat);
  stripe.position.y = canopyY - fasciaH * 0.32;
  const underLight = new THREE.Mesh(new THREE.PlaneGeometry(wid - 0.8, len - 0.8), whiteGlowMat);
  underLight.rotation.x = Math.PI / 2;
  underLight.position.y = canopyY - fasciaH * 0.5 - 0.02;
  g.add(roofSlab, stripe, underLight);

  const tex = createBrandSignTexture(style.label, style);
  const signMat = new THREE.MeshBasicMaterial({ map: tex });
  const sideW = Math.min(len * 0.72, 6.2);
  const endW = Math.min(wid * 0.72, 5.2);
  for (const s of [-1, 1]) {
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(sideW, 0.88), signMat);
    sm.position.set(s * (wid * 0.5 + 0.06), canopyY + 0.04, 0);
    sm.rotation.y = s > 0 ? Math.PI / 2 : -Math.PI / 2;
    const em = new THREE.Mesh(new THREE.PlaneGeometry(endW, 0.88), signMat);
    em.position.set(0, canopyY + 0.04, s * (len * 0.5 + 0.06));
    em.rotation.y = s > 0 ? 0 : Math.PI;
    g.add(sm, em);
  }

  const colZ = len > 11 ? [-len * 0.3, 0, len * 0.3] : [-len * 0.26, len * 0.26];
  const colGeom = new THREE.BoxGeometry(0.42, canopyY + 0.4, 0.42);
  const islandGeom = new THREE.BoxGeometry(1.15, 0.84, 3.2);
  const pumpGeom = new THREE.BoxGeometry(0.56, 1.85, 0.92);
  for (const czOff of colZ) {
    const col = new THREE.Mesh(colGeom, steelMat);
    col.position.set(0, (canopyY - 0.4) * 0.5 - 0.4, czOff);
    col.castShadow = true;
    const island = new THREE.Mesh(islandGeom, steelMat);
    island.position.set(0, -0.18, czOff);
    const pump = new THREE.Mesh(pumpGeom, pumpMat);
    pump.position.set(0, 1.05, czOff + 0.95);
    const pumpTop = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.28, 0.96), accentMat);
    pumpTop.position.set(0, 2.02, czOff + 0.95);
    g.add(col, island, pump, pumpTop);
  }

  const pylonTex = createGasPricePylonTexture(style);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 7.2, 8), steelMat);
  pole.position.set(wid * 0.5 + 2.2, 2.8, len * 0.45);
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(1.65, 3.2, 0.32),
    new THREE.MeshBasicMaterial({ map: pylonTex })
  );
  board.position.set(wid * 0.5 + 2.2, 5.2, len * 0.45);
  g.add(pole, board);

  parent.add(g);
}

/**
 * Builds signature true-to-photo 3D bespoke company buildings, plaza anchor portals,
 * gas canopies, civic landmarks & flush brand signage across all of Revere!
 */
export async function buildBrandedBuildings(parent: THREE.Group, roadGrid?: RoadClearanceGrid): Promise<void> {
  const brandGroup = new THREE.Group();

  const whiteStoneMat = solidMat(0xf0ece0, 0.72, 0.04);
  const goldMat = solidMat(0xfacc15, 0.28, 0.65);

  for (const b of REVERE_CITY.buildings) {
    // Footprints rebuilt by heroLandmarks.ts (Library, Fire HQ, churches, Bianchi's...)
    if (isHeroLandmarkFootprint(b)) continue;
    await breathe();
    const br = b.br;
    const name = b.n;
    const tenants = b.tn;

    // 1. Open-sided 3D illuminated Gas Station Canopy (Shell, Sunoco, Speedway, Mobil, BJ's Gas)
    if (b.a === 9 && br) {
      const st = BRAND_STYLES[br] ?? BRAND_STYLES.shell;
      buildGasStationCanopy(brandGroup, b, st);
      continue;
    }

    // 2. Full Bespoke True-to-Photo 3D Standalone Company Buildings!
    // (Taco Bell, Pearle Vision, Bank of America ATM, Eastern Bank ATM, McDonald's, IHOP, Market Basket,
    //  Popeyes, Wendy's, Kelly's Roast Beef, Dunkin', Starbucks, CVS, Walgreens, BJ's, Price Rite, 7-Eleven, Pizza Hut,
    //  Uno, 99, Floramo's, Marina at the Wharf, Stop & Shop, Dollar Tree, banks, gas marts & local restaurants/retail)
    if (isBespokeStandaloneBrand(b)) {
      buildBespokeCompanyBuilding(brandGroup, b, roadGrid);
      continue;
    }

    const { baseY } = getBuildingBaseY(b);

    // 3. Churches: graceful white New England belfry & steeple spire above roof!
    if (br === 'church' && b.ob) {
      const [cx, cz, ux, uz, hl] = b.ob;
      const steeple = new THREE.Group();
      steeple.position.set(cx + ux * (hl * 0.45), baseY + b.h, cz + uz * (hl * 0.45));
      const base = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.2, 2.8), whiteStoneMat);
      base.position.y = 1.6;
      const belfry = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.35, 2.6, 8), whiteStoneMat);
      belfry.position.y = 4.5;
      const spire = new THREE.Mesh(new THREE.ConeGeometry(1.25, 7.5, 8), whiteStoneMat);
      spire.position.y = 9.5;
      spire.castShadow = true;
      steeple.add(base, belfry, spire);
      brandGroup.add(steeple);
      continue;
    }

    if (!br && !name && (!tenants || tenants.length === 0)) continue;
    const edges = getBuildingEdges(b.p);
    const front = pickFrontEdge(edges, b.f);
    if (!front) continue;

    // 4. Multi-Tenant Shopping Plazas & Ground-Floor Mixed-Use Towers
    // (Northgate, Suffolk Downs, Wonderland, Dryft/500 Ocean, SpringHill Suites, Everett Ave plazas...)
    if (tenants && tenants.length >= 2) {
      const isDryftTower = br === 'dryft' || /dryft/i.test(name ?? '');
      const isTallHotel = b.h >= 16 && b.bk === 'hotel';
      for (const tn of tenants) {
        if (isTallHotel && tn.br && tn.br === br) continue;
        const tStyle = (tn.br && BRAND_STYLES[tn.br]) || getFallbackLocalStyle(tn.n, b.bk);
        const hit = projectTenantToWall(edges, tn.x, tn.z, b.f);
        if (!hit) continue;
        const label = tStyle.label === 'PIZZERIA' ? tn.n.toUpperCase() : tStyle.label;
        const isPlazaAnchor =
          tn.br === 'target' ||
          tn.br === 'burlington' ||
          tn.br === 'cvs' ||
          tn.br === 'boa' ||
          tn.br === 'stopandshop' ||
          tn.br === 'marshalls' ||
          tn.br === 'harley' ||
          tn.br === 'dollartree' ||
          tn.br === 'hookandreel' ||
          tn.br === 'buffet' ||
          tn.br === 'dunkin' ||
          tn.br === 'tmobile' ||
          tn.br === 'verizon' ||
          tn.br === 'pizzeria' ||
          tn.br === 'petco' ||
          tn.br === 'rainbow' ||
          tn.br === 'snipes' ||
          tn.br === 'skechers' ||
          tn.br === 'subway' ||
          tn.br === 'planetfitness' ||
          tn.br === 'staples' ||
          tn.br === 'stjeans' ||
          tn.br === 'ninetynine' ||
          tn.br === 'advanceauto' ||
          tn.br === 'famousfootwear' ||
          tn.br === 'mattressfirm';
        if (b.h < 13 && isPlazaAnchor) {
          mountPlazaTenantPortal(brandGroup, hit.x, hit.z, hit.nx, hit.nz, b.h, hit.maxW, label, tn.br, tStyle, baseY);
        } else {
          mountGroundFloorStorefront(brandGroup, hit.x, hit.z, hit.nx, hit.nz, hit.maxW, baseY, label, tStyle);
        }
      }
      if (br && BRAND_STYLES[br] && b.h >= 16 && !isDryftTower) {
        const hStyle = BRAND_STYLES[br];
        mountFlushFacadeSign(
          brandGroup,
          front.mx,
          baseY + b.h - 1.4,
          front.mz,
          front.nx,
          front.nz,
          Math.min(front.len * 0.75, 13),
          2.2,
          hStyle.label,
          hStyle,
          false
        );
        if (isTallHotel) {
          mountHotelPorteCochere(
            brandGroup,
            front.mx,
            front.mz,
            front.nx,
            front.nz,
            baseY,
            hStyle,
            roadGrid,
            front.len
          );
        }
      }
      continue;
    }

    // 5. Remaining Local Restaurants, Mixed-Use Storefronts, Hotels & Civic Landmarks
    if (hasShopSign(b)) continue;
    const style = (br && BRAND_STYLES[br]) || (name ? getFallbackLocalStyle(name, b.bk) : null);
    if (!style) continue;
    const displayLabel =
      br && BRAND_STYLES[br] && br !== 'pizzeria' && br !== 'buffet' && br !== 'school'
        ? style.label
        : (name ?? style.label).toUpperCase();

    const isSchoolBuilding = b.bk === 'school' || br === 'school' || br === 'revere_high' || br === 'ic_school';
    const isUpperSignBuilding =
      b.bk === 'hotel' ||
      b.bk === 'civic' ||
      b.bk === 'fire' ||
      b.bk === 'police' ||
      isSchoolBuilding ||
      b.bk === 'church' ||
      b.bk === 'industrial' ||
      br === 'cityhall' ||
      br === 'library' ||
      br === 'fire' ||
      br === 'police' ||
      br === 'church' ||
      br === 'springhill' ||
      br === 'hampton' ||
      br === 'comfortinn' ||
      br === 'staybridge' ||
      br === 'haaswellness' ||
      br === 'oceanside';

    // Restaurants, cafes, bars, retail, pharmacies & banks inside multi-story mixed-use shells
    // (e.g., Volare, Nick's Place, Margaritas & Martinis, Shirley Ave brick blocks)
    // get grounded street-level storefronts instead of floating upper-floor signs!
    if ((b.h >= 9.0 || b.a === 0) && !isUpperSignBuilding) {
      mountGroundFloorStorefront(
        brandGroup,
        front.mx,
        front.mz,
        front.nx,
        front.nz,
        front.len * 0.88,
        baseY,
        displayLabel,
        style
      );
      continue;
    }

    const scale = style.signScale ?? 1.0;
    const signW = Math.min(front.len * 0.84, 7.6 * scale);
    const signH = Math.min(2.7, 1.55 * Math.sqrt(scale));
    const signY = b.h >= 14 ? b.h - 1.5 : Math.min(b.h - 0.85, Math.max(3.8, b.h * 0.76));

    mountFlushFacadeSign(
      brandGroup,
      front.mx,
      baseY + signY,
      front.mz,
      front.nx,
      front.nz,
      signW,
      signH,
      displayLabel,
      style,
      !isUpperSignBuilding && b.h < 13
    );

    if (b.bk === 'hotel') {
      mountHotelPorteCochere(
        brandGroup,
        front.mx,
        front.mz,
        front.nx,
        front.nz,
        baseY,
        style,
        roadGrid,
        front.len
      );
    } else if (isSchoolBuilding && b.h <= 16) {
      mountSchoolEntranceCampus(
        brandGroup,
        front.mx,
        front.mz,
        front.nx,
        front.nz,
        baseY,
        b.h,
        front.len,
        br,
        style,
        roadGrid
      );
      if (!b.ob || b.p.length > 4) {
        const schoolSideEdges = edges
          .filter((e) => e !== front && e.len >= 16)
          .sort((a, b2) => b2.len - a.len)
          .slice(0, 2);
        for (const sideEdge of schoolSideEdges) {
          mountFlushFacadeSign(
            brandGroup,
            sideEdge.mx,
            baseY + signY,
            sideEdge.mz,
            sideEdge.nx,
            sideEdge.nz,
            Math.min(sideEdge.len * 0.65, signW * 0.88),
            signH * 0.9,
            displayLabel,
            style,
            false
          );
        }
      }
    }

    if (br && b.ob && b.h <= 14 && !(isSchoolBuilding && b.p.length > 4)) {
      const [cx, cz, ux, uz, hl, hw] = b.ob;
      const g = new THREE.Group();
      g.position.set(cx, baseY, cz);
      g.rotation.y = Math.atan2(ux, uz);
      const bLen = hl * 2;
      const bWid = hw * 2;

      const fasciaMat = new THREE.MeshStandardMaterial({
        color: style.fasciaHex,
        roughness: 0.42,
        metalness: 0.2,
      });
      const accentMat = new THREE.MeshStandardMaterial({
        color: style.accentHex,
        roughness: 0.35,
      });

      const parapet = new THREE.Mesh(new THREE.BoxGeometry(bWid + 0.36, 0.72, bLen + 0.36), fasciaMat);
      parapet.position.y = b.h + 0.28;
      const accentBand = new THREE.Mesh(new THREE.BoxGeometry(bWid + 0.44, 0.2, bLen + 0.44), accentMat);
      accentBand.position.y = b.h + 0.56;
      g.add(parapet, accentBand);

      if (br === 'cityhall') {
        const copperDomeMat = new THREE.MeshStandardMaterial({
          color: 0x3b7a6c, // Historic oxidized New England copper patina!
          roughness: 0.48,
          metalness: 0.55,
        });
        const clockFaceMat = new THREE.MeshStandardMaterial({
          color: 0xfff8dc,
          emissive: 0xffe4a0,
          emissiveIntensity: 0.95,
          roughness: 0.25,
        });
        // Tiered limestone clock tower + belfry + illuminated 4-sided clock faces + copper cupola spire!
        const towerBase = new THREE.Mesh(new THREE.BoxGeometry(5.2, 3.6, 5.2), whiteStoneMat);
        towerBase.position.y = b.h + 2.0;
        const belfry = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.8, 3.8), whiteStoneMat);
        belfry.position.y = b.h + 5.0;
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(2.05, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
          copperDomeMat
        );
        dome.position.y = b.h + 6.35;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(0.18, 2.4, 8), goldMat);
        spire.position.y = b.h + 9.2;
        g.add(towerBase, belfry, dome, spire);

        // 4 glowing clock dials facing all 4 cardinal directions
        const clockGeom = new THREE.CylinderGeometry(0.88, 0.88, 0.14, 16);
        clockGeom.rotateX(Math.PI * 0.5);
        for (const [cxOff, czOff, ry] of [
          [0, 2.62, 0],
          [0, -2.62, Math.PI],
          [2.62, 0, Math.PI * 0.5],
          [-2.62, 0, -Math.PI * 0.5],
        ]) {
          const dial = new THREE.Mesh(clockGeom, clockFaceMat);
          dial.position.set(cxOff, b.h + 2.35, czOff);
          dial.rotation.y = ry;
          g.add(dial);
        }

        // Classical portico columns + triangular pediment + tiered granite entrance steps
        for (let ci = -2; ci <= 2; ci++) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, b.h * 0.72, 10), whiteStoneMat);
          col.position.set(ci * 2.1, b.h * 0.36 + 0.55, bLen * 0.5 + 1.1);
          g.add(col);
        }
        const entab = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.72, 2.2), whiteStoneMat);
        entab.position.set(0, b.h * 0.72 + 0.85, bLen * 0.5 + 0.95);
        const pediment = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 5.6, 1.85, 3), whiteStoneMat);
        pediment.rotation.y = Math.PI / 6;
        pediment.scale.set(1, 1, 0.28);
        pediment.position.set(0, b.h * 0.72 + 1.95, bLen * 0.5 + 1.15);
        g.add(entab, pediment);

        for (let st = 0; st < 3; st++) {
          const step = new THREE.Mesh(
            new THREE.BoxGeometry(11.2 + st * 0.9, 0.24, 1.4 + st * 0.65),
            whiteStoneMat
          );
          step.position.set(0, 0.12 + (2 - st) * 0.22, bLen * 0.5 + 1.2 + st * 0.32);
          g.add(step);
        }
      } else if (br === 'kellys') {
        // Kelly's Roast Beef signature warm retro neon cornice glow & coastal overhang!
        const neonGoldMat = new THREE.MeshBasicMaterial({ color: 0xffd54f, toneMapped: false });
        const neonStrip = new THREE.Mesh(
          new THREE.BoxGeometry(bWid + 0.62, 0.22, bLen + 0.62),
          neonGoldMat
        );
        neonStrip.position.y = b.h + 0.68;
        const patioCanopy = new THREE.Mesh(
          new THREE.BoxGeometry(bWid * 0.92, 0.24, 2.9),
          accentMat
        );
        patioCanopy.position.set(0, 3.65, bLen * 0.5 + 1.45);
        g.add(neonStrip, patioCanopy);
      } else if (br === 'library') {
        // 1903 Carnegie Neo-Classical Library portico columns + triangular limestone pediment
        const portDepth = 2.1;
        const portW = Math.min(bWid * 0.68, 8.6);
        const portH = Math.min(b.h * 0.84, 5.8);
        for (let ci = 0; ci < 4; ci++) {
          const xCol = -portW * 0.42 + (ci * portW * 0.84) / 3;
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, portH, 8), whiteStoneMat);
          col.position.set(xCol, portH * 0.5, bLen * 0.5 + portDepth * 0.72);
          g.add(col);
        }
        const entab = new THREE.Mesh(new THREE.BoxGeometry(portW + 0.5, 0.62, portDepth + 0.3), whiteStoneMat);
        entab.position.set(0, portH + 0.3, bLen * 0.5 + portDepth * 0.5);
        const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.1, portW * 0.58, 1.45, 3), whiteStoneMat);
        ped.rotation.y = Math.PI / 6;
        ped.scale.set(1, 1, 0.25);
        ped.position.set(0, portH + 1.15, bLen * 0.5 + portDepth * 0.65);
        g.add(entab, ped);
      } else if (br === 'fire') {
        // Authentic Revere Fire Department twin bright-red overhead apparatus bay doors
        const bayRedMat = new THREE.MeshLambertMaterial({ color: 0xb91c1c });
        const bayGlassMat = new THREE.MeshLambertMaterial({ color: 0xdbeafe });
        const bayCount = bWid >= 14 ? 3 : 2;
        const bayW = Math.min(3.5, (bWid * 0.74) / bayCount);
        for (let bi = 0; bi < bayCount; bi++) {
          const bx = -((bayCount - 1) * (bayW + 0.75)) * 0.5 + bi * (bayW + 0.75);
          const door = new THREE.Mesh(new THREE.BoxGeometry(bayW, 3.55, 0.16), bayRedMat);
          door.position.set(bx, 1.85, bLen * 0.5 + 0.12);
          const win = new THREE.Mesh(new THREE.BoxGeometry(bayW * 0.82, 0.78, 0.19), bayGlassMat);
          win.position.set(bx, 2.55, bLen * 0.5 + 0.13);
          g.add(door, win);
        }
      }

      const extraEdges = edges
        .filter((e) => e !== front && e.len >= 5.5)
        .sort((a, b2) => b2.len - a.len)
        .slice(0, 2);
      for (const sideEdge of extraEdges) {
        mountFlushFacadeSign(
          brandGroup,
          sideEdge.mx,
          baseY + signY,
          sideEdge.mz,
          sideEdge.nx,
          sideEdge.nz,
          Math.min(sideEdge.len * 0.72, signW * 0.88),
          signH * 0.9,
          displayLabel,
          style,
          false
        );
      }

      brandGroup.add(g);
    }
  }

  // 6. Fill Verified Missing Iconic Revere Transit & Civic Landmarks (Audited vs MassDOT/MBTA GIS!)
  buildMissingRevereLandmarks(brandGroup);

  parent.add(brandGroup);
}

/**
 * Builds missing real-world Revere landmarks caught in the MassDOT / MBTA corridor audit:
 * - Alden A. Mills Point of Pines Fire Station (140 Lynnway)
 * - Hampton Inn Boston-Logan (230 Lee Burbank Hwy)
 * (MBTA Blue Line tracks, overhead catenary & stations are built in blueLine.ts!)
 */
function hasBuildingNear(tx: number, tz: number, radius = 30): boolean {
  const r2 = radius * radius;
  for (const b of REVERE_CITY.buildings) {
    let cx = 0;
    let cz = 0;
    if (b.ob) {
      cx = b.ob[0];
      cz = b.ob[1];
    } else if (b.p && b.p.length > 0) {
      for (const pt of b.p) {
        cx += pt[0];
        cz += pt[1];
      }
      cx /= b.p.length;
      cz /= b.p.length;
    } else {
      continue;
    }
    const dx = cx - tx;
    const dz = cz - tz;
    if (dx * dx + dz * dz <= r2) return true;
  }
  return false;
}

function buildMissingRevereLandmarks(parent: THREE.Group): void {
  const whiteSteelMat = new THREE.MeshLambertMaterial({ color: 0xe2e8f0 });
  const blueLineMat = new THREE.MeshLambertMaterial({ color: 0x003da5 });
  const glassBlueMat = new THREE.MeshLambertMaterial({ color: 0x7dd3fc });
  const brickRedMat = new THREE.MeshLambertMaterial({ color: 0x8f342b });
  const bayRedMat = new THREE.MeshLambertMaterial({ color: 0xdc2626 });
  const plinthMat = solidMat(0x7b7a75, 0.94, 0.04);

  // 1. Alden A. Mills Point of Pines Fire Station (140 Lynnway / Alden Ave) — only if missing in OSM footprints
  if (!hasBuildingNear(2229, -2282, 30)) {
    const fg = new THREE.Group();
    fg.position.set(2229, getTerrainHeight(2229, -2282), -2282);
    fg.rotation.y = -0.58;
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(14.7, 2.0, 16.7), plinthMat);
    plinth.position.y = -0.95;
    const body = new THREE.Mesh(new THREE.BoxGeometry(14.5, 7.4, 16.5), brickRedMat);
    body.position.y = 3.7;
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.65, 17.2), whiteSteelMat);
    cornice.position.y = 7.55;
    fg.add(plinth, body, cornice);
    for (const bx of [-3.3, 3.3]) {
      const bay = new THREE.Mesh(new THREE.BoxGeometry(4.4, 3.8, 0.25), bayRedMat);
      bay.position.set(bx, 1.9, 8.3);
      const win = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.85, 0.3), glassBlueMat);
      win.position.set(bx, 2.7, 8.32);
      fg.add(bay, win);
    }
    const fStyle = BRAND_STYLES.fire;
    addLocalSign(fg, 0, 5.8, 8.45, 0, 10.5, 1.5, 'POINT OF PINES FIRE DEPT', fStyle);
    parent.add(fg);
  }

  // 3. Hampton Inn Boston-Logan Airport (230 Lee Burbank Hwy) — only if missing in OSM footprints
  if (!hasBuildingNear(-906, 2024, 30)) {
    const hg = new THREE.Group();
    hg.position.set(-906, getTerrainHeight(-906, 2024), 2024);
    hg.rotation.y = 0.42;
    const creamMat = new THREE.MeshLambertMaterial({ color: 0xeae5db });
    const slateMat = new THREE.MeshLambertMaterial({ color: 0x334155 });
    const winBandMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(34.2, 2.2, 16.2), plinthMat);
    plinth.position.y = -1.05;
    const main = new THREE.Mesh(new THREE.BoxGeometry(34, 16.5, 16), creamMat);
    main.position.y = 8.25;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(10.5, 18.2, 17.2), slateMat);
    tower.position.set(0, 9.1, 0.3);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.6, 6.2), blueLineMat);
    canopy.position.set(0, 4.2, 10.4);
    hg.add(plinth, main, tower, canopy);
    for (let fl = 0; fl < 4; fl++) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(34.2, 1.25, 16.2), winBandMat);
      band.position.y = 4.6 + fl * 3.1;
      hg.add(band);
    }
    addLocalSign(hg, 0, 15.8, 9.0, 0, 9.2, 1.85, 'HAMPTON INN', BRAND_STYLES.hampton);
    parent.add(hg);
  }
}

