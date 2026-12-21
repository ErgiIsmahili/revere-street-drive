import * as THREE from 'three';
import { BuildingData, REVERE_CITY } from '../data/revereCity';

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
  logo?: 'mcdonalds' | 'tacobell' | 'dunkin' | 'starbucks' | 'target' | 'shell' | 'sunoco' | 'kellys' | 'ihop' | 'wendys' | 'marketbasket' | 'stopandshop' | 'seveneleven' | 'cvs' | 'boa' | 'harley' | 'bjs';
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
    accent: '#00a896',
    text: '#ffffff',
    fasciaHex: 0xf15a22,
    accentHex: 0x00a896,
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
    bg: '#f8fafc',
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
    sub: 'FINANCIAL CENTER',
    bg: '#012169',
    accent: '#e31837',
    text: '#ffffff',
    fasciaHex: 0x012169,
    accentHex: 0xe31837,
    logo: 'boa',
  },
  easternbank: {
    label: 'Eastern Bank',
    sub: 'JOIN US FOR GOOD',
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
    bg: '#0f766e',
    accent: '#ffffff',
    text: '#ffffff',
    fasciaHex: 0x0f766e,
    accentHex: 0xffffff,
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
};

const signTexCache = new Map<string, THREE.CanvasTexture>();

function createBrandSignTexture(label: string, style: BrandStyle): THREE.CanvasTexture {
  const key = `${label}|${style.bg}|${style.accent}|${style.logo ?? ''}`;
  const cached = signTexCache.get(key);
  if (cached) return cached;

  const W = 512;
  const H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = style.bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle architectural top-to-bottom illumination sheen
  const sheen = ctx.createLinearGradient(0, 0, 0, H);
  sheen.addColorStop(0, 'rgba(255,255,255,0.16)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  // Brand top/bottom accent stripes
  ctx.fillStyle = style.accent;
  ctx.fillRect(0, 0, W, 10);
  ctx.fillStyle = style.accent2 ?? style.accent;
  ctx.fillRect(0, H - 10, W, 10);

  // Signature vector brand emblem on left side!
  let textStartX = W * 0.5;
  if (style.logo) {
    textStartX = W * 0.56;
    ctx.save();
    if (style.logo === 'mcdonalds') {
      // Iconic Golden Arches M!
      ctx.strokeStyle = '#ffc72c';
      ctx.lineWidth = 11;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(30, 96);
      ctx.quadraticCurveTo(46, 18, 62, 74);
      ctx.quadraticCurveTo(78, 18, 94, 96);
      ctx.stroke();
    } else if (style.logo === 'tacobell') {
      // Iconic glowing Taco Bell purple/pink bell silhouette!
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
    } else if (style.logo === 'dunkin') {
      // Iconic Dunkin' coffee cup in orange & magenta!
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
      // Classic New England Market Basket red/white checker badge!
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
      ctx.fillStyle = '#e31837';
      ctx.fillRect(30, 44, 62, 10);
      ctx.fillRect(38, 60, 54, 10);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(30, 76, 62, 10);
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
    }
    ctx.restore();
  }

  // Main brand text
  const maxTextW = style.logo ? 375 : 464;
  let fontSize = 46;
  ctx.font = `900 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  while (ctx.measureText(label).width > maxTextW && fontSize > 20) {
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
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = style.bg;
  ctx.fillRect(0, 0, 160, 120);
  ctx.fillStyle = style.text;
  ctx.font = '900 30px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(style.label.slice(0, 8), 80, 62);

  // Illuminated LED fuel price board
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
  if (lower.includes('pizza') || lower.includes('italian') || lower.includes('bar') || lower.includes('grill')) {
    return {
      label: name.toUpperCase(),
      sub: 'REVERE, MA · DINING',
      bg: '#7f1d1d',
      accent: '#f5c26b',
      text: '#fffaf0',
      fasciaHex: 0x7f1d1d,
      accentHex: 0xf5c26b,
    };
  }
  if (bk === 'cafe' || lower.includes('cafe') || lower.includes('coffee') || lower.includes('bakery')) {
    return {
      label: name.toUpperCase(),
      sub: 'COFFEE & BAKERY · REVERE',
      bg: '#3b2419',
      accent: '#f5a642',
      text: '#fff7ec',
      fasciaHex: 0x3b2419,
      accentHex: 0xf5a642,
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
  // Ensure CCW winding so outward normal is (dz, -dx)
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

/**
 * Projects a tenant's GPS point (tx, tz) onto the nearest street-facing exterior wall edge of a plaza building!
 */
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
    new THREE.MeshStandardMaterial({ color: style.fasciaHex, roughness: 0.48, metalness: 0.22 })
  );
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(signW, signH),
    new THREE.MeshBasicMaterial({ map: tex })
  );
  face.position.z = 0.155;
  holder.add(backing, face);

  if (withAwning && y >= 3.2) {
    const awnW = Math.min(signW * 1.05, 13);
    const awnMat = new THREE.MeshStandardMaterial({
      color: style.accentHex,
      roughness: 0.65,
      metalness: 0.12,
    });
    const awn = new THREE.Mesh(new THREE.BoxGeometry(awnW, 0.22, 1.55), awnMat);
    awn.position.set(0, -signH * 0.5 - 0.45, 0.72);
    awn.rotation.x = 0.22;
    awn.castShadow = true;
    holder.add(awn);
  }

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
  g.position.set(cx, 0, cz);
  g.rotation.y = Math.atan2(ux, uz);

  // Wraparound brand-colored canopy roof fascia + glowing accent trim stripe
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

  // Illuminated brand signs on all 4 canopy sides!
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

  // Structural canopy columns + raised concrete fuel pump islands + modern fuel dispensers!
  const colZ = len > 11 ? [-len * 0.3, 0, len * 0.3] : [-len * 0.26, len * 0.26];
  const colGeom = new THREE.BoxGeometry(0.42, canopyY - 0.4, 0.42);
  const islandGeom = new THREE.BoxGeometry(1.15, 0.24, 3.2);
  const pumpGeom = new THREE.BoxGeometry(0.56, 1.85, 0.92);
  for (const czOff of colZ) {
    const col = new THREE.Mesh(colGeom, steelMat);
    col.position.set(0, (canopyY - 0.4) * 0.5, czOff);
    col.castShadow = true;
    const island = new THREE.Mesh(islandGeom, steelMat);
    island.position.set(0, 0.12, czOff);
    const pump = new THREE.Mesh(pumpGeom, pumpMat);
    pump.position.set(0, 1.05, czOff + 0.95);
    const pumpTop = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.28, 0.96), accentMat);
    pumpTop.position.set(0, 2.02, czOff + 0.95);
    g.add(col, island, pump, pumpTop);
  }

  // Roadside illuminated fuel price pylon sign
  const pylonTex = createGasPricePylonTexture(style);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 6.4, 8), steelMat);
  pole.position.set(wid * 0.5 + 2.2, 3.2, len * 0.45);
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(1.65, 3.2, 0.32),
    new THREE.MeshBasicMaterial({ map: pylonTex })
  );
  board.position.set(wid * 0.5 + 2.2, 5.2, len * 0.45);
  g.add(pole, board);

  parent.add(g);
}

/**
 * Builds signature 3D architectural wraps, rooflines, drive-thrus, columns, steeples & flush brand signage
 * onto ALL real Revere chains, restaurants, shopping plazas, civic landmarks, and gas stations!
 */
export function buildBrandedBuildings(parent: THREE.Group): void {
  const brandGroup = new THREE.Group();

  const whiteStoneMat = new THREE.MeshStandardMaterial({ color: 0xf0ece0, roughness: 0.72 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x1e242b, roughness: 0.45, metalness: 0.55 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.28, metalness: 0.65 });

  for (const b of REVERE_CITY.buildings) {
    const br = b.br;
    const name = b.n;
    const tenants = b.tn;

    // 1. Open-sided 3D illuminated Gas Station Canopy (Shell, Sunoco, Speedway, Mobil, BJ's Gas)
    if (b.a === 9 && br) {
      const st = BRAND_STYLES[br] ?? BRAND_STYLES.shell;
      buildGasStationCanopy(brandGroup, b, st);
      continue;
    }

    // 2. Churches: graceful white New England belfry & steeple spire above roof!
    if (br === 'church' && b.ob) {
      const [cx, cz, ux, uz, hl] = b.ob;
      const steeple = new THREE.Group();
      steeple.position.set(cx + ux * (hl * 0.45), b.h, cz + uz * (hl * 0.45));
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

    // 3. Multi-Tenant Shopping Plazas (Northgate: Burlington/CVS/BofA, Furlong Dr: Stop&Shop/Target, Wonderland, etc.)
    if (tenants && tenants.length >= 2) {
      for (const tn of tenants) {
        const tStyle = (tn.br && BRAND_STYLES[tn.br]) || getFallbackLocalStyle(tn.n, b.bk);
        const hit = projectTenantToWall(edges, tn.x, tn.z, b.f);
        if (!hit) continue;
        const scale = tStyle.signScale ?? 1.0;
        const signW = Math.min(hit.maxW, 6.8 * scale);
        const signH = Math.min(2.6, 1.55 * Math.sqrt(scale));
        const signY = b.h >= 16 ? 4.8 : Math.min(b.h - 1.2, Math.max(4.1, b.h * 0.72));
        mountFlushFacadeSign(
          brandGroup,
          hit.x,
          signY,
          hit.z,
          hit.nx,
          hit.nz,
          signW,
          signH,
          tStyle.label === 'PIZZERIA' ? tn.n.toUpperCase() : tStyle.label,
          tStyle,
          b.h < 16
        );
      }
      // If it's a beachfront hotel tower like SpringHill Suites, also crown the rooftop with the hotel brand!
      if (br && BRAND_STYLES[br] && b.h >= 16) {
        const hStyle = BRAND_STYLES[br];
        mountFlushFacadeSign(
          brandGroup,
          front.mx,
          b.h - 1.4,
          front.mz,
          front.nx,
          front.nz,
          Math.min(front.len * 0.75, 13),
          2.2,
          hStyle.label,
          hStyle,
          false
        );
      }
      continue;
    }

    // 4. Standalone Branded Chains, Restaurants, Supermarkets & Civic Landmarks!
    const style = (br && BRAND_STYLES[br]) || (name ? getFallbackLocalStyle(name, b.bk) : null);
    if (!style) continue;
    const displayLabel =
      br && BRAND_STYLES[br] && br !== 'pizzeria' && br !== 'buffet'
        ? style.label
        : (name ?? style.label).toUpperCase();

    const scale = style.signScale ?? 1.0;
    const signW = Math.min(front.len * 0.84, 7.6 * scale);
    const signH = Math.min(2.7, 1.55 * Math.sqrt(scale));
    const signY = b.h >= 14 ? b.h - 1.5 : Math.min(b.h - 0.85, Math.max(3.8, b.h * 0.76));

    // Flush main facade brand sign + awning on street-facing front wall
    mountFlushFacadeSign(
      brandGroup,
      front.mx,
      signY,
      front.mz,
      front.nx,
      front.nz,
      signW,
      signH,
      displayLabel,
      style,
      b.h < 13 && br !== 'cityhall' && br !== 'library' && br !== 'fire'
    );

    // Also add wraparound architectural parapet / brand trim around the top of standalone chain buildings!
    if (br && b.ob && b.h <= 14) {
      const [cx, cz, ux, uz, hl, hw] = b.ob;
      const g = new THREE.Group();
      g.position.set(cx, 0, cz);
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
        emissive: new THREE.Color(style.accentHex),
        emissiveIntensity: br === 'tacobell' || br === 'mcdonalds' || br === 'dunkin' ? 0.45 : 0.14,
        roughness: 0.35,
      });

      // Raised colored architectural parapet crown around roofline
      const parapet = new THREE.Mesh(
        new THREE.BoxGeometry(bWid + 0.36, 0.85, bLen + 0.36),
        fasciaMat
      );
      parapet.position.y = b.h + 0.32;
      const accentBand = new THREE.Mesh(
        new THREE.BoxGeometry(bWid + 0.48, 0.24, bLen + 0.48),
        accentMat
      );
      accentBand.position.y = b.h + 0.62;
      g.add(parapet, accentBand);

      // Iconic signature 3D architectural elements per major chain!
      if (br === 'mcdonalds') {
        // Signature yellow McDonald's angled eyebrow canopy & glowing rooftop Golden Arches blade!
        const eyebrow = new THREE.Mesh(
          new THREE.BoxGeometry(bWid + 1.2, 0.32, bLen * 0.45),
          accentMat
        );
        eyebrow.position.set(0, b.h + 0.92, bLen * 0.28);
        eyebrow.rotation.x = -0.14;
        // Glowing 3D golden arch crest above roofline
        const archLeft = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.12, 8, 16, Math.PI), accentMat);
        archLeft.position.set(-0.56, b.h + 1.15, bLen * 0.48);
        const archRight = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.12, 8, 16, Math.PI), accentMat);
        archRight.position.set(0.56, b.h + 1.15, bLen * 0.48);
        g.add(eyebrow, archLeft, archRight);
      } else if (br === 'tacobell') {
        // Signature Taco Bell tall purple corner tower + glowing magenta neon rim!
        const tower = new THREE.Mesh(
          new THREE.BoxGeometry(4.2, 2.2, 4.2),
          new THREE.MeshStandardMaterial({ color: 0x4b1e73, roughness: 0.45 })
        );
        tower.position.set(bWid * 0.32, b.h + 1.2, bLen * 0.32);
        const neonRing = new THREE.Mesh(
          new THREE.BoxGeometry(4.36, 0.22, 4.36),
          new THREE.MeshBasicMaterial({ color: 0xe879f9 })
        );
        neonRing.position.set(bWid * 0.32, b.h + 2.15, bLen * 0.32);
        g.add(tower, neonRing);
      } else if (br === 'dunkin') {
        // Signature Dunkin' hot-pink secondary parapet stripe!
        const pinkBand = new THREE.Mesh(
          new THREE.BoxGeometry(bWid + 0.5, 0.2, bLen + 0.5),
          new THREE.MeshStandardMaterial({ color: 0xda1884, roughness: 0.35 })
        );
        pinkBand.position.y = b.h + 0.32;
        g.add(pinkBand);
      } else if (br === 'ihop') {
        // Unmistakable IHOP steeply-pitched cobalt blue gable crown!
        const blueRoof = new THREE.Mesh(
          new THREE.ConeGeometry(Math.min(bWid, bLen) * 0.62, 3.2, 4),
          new THREE.MeshStandardMaterial({ color: 0x0066b2, roughness: 0.42 })
        );
        blueRoof.rotation.y = Math.PI / 4;
        blueRoof.position.y = b.h + 2.1;
        g.add(blueRoof);
      } else if (br === 'wendys') {
        // Modern Wendy's tall crimson vertical blade tower
        const blade = new THREE.Mesh(
          new THREE.BoxGeometry(3.4, 2.1, 1.2),
          new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.38 })
        );
        blade.position.set(0, b.h + 1.2, bLen * 0.46);
        g.add(blade);
      } else if (br === 'kellys') {
        // Kelly's Roast Beef iconic beachfront rooftop marquee!
        const marquee = new THREE.Mesh(
          new THREE.BoxGeometry(Math.min(bWid * 0.9, 9.5), 1.85, 0.45),
          new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.4 })
        );
        marquee.position.set(0, b.h + 1.45, 0);
        const kTex = createBrandSignTexture("KELLY'S ROAST BEEF", style);
        const kFaceA = new THREE.Mesh(
          new THREE.PlaneGeometry(Math.min(bWid * 0.86, 9.0), 1.65),
          new THREE.MeshBasicMaterial({ map: kTex })
        );
        kFaceA.position.set(0, b.h + 1.45, 0.25);
        const kFaceB = kFaceA.clone();
        kFaceB.position.z = -0.25;
        kFaceB.rotation.y = Math.PI;
        g.add(marquee, kFaceA, kFaceB);
      } else if (br === 'cityhall') {
        // Historic Revere City Hall Neoclassical portico columns & gold-trimmed cupola clock tower!
        const cupolaBase = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.8, 4.2), whiteStoneMat);
        cupolaBase.position.y = b.h + 1.8;
        const dome = new THREE.Mesh(new THREE.SphereGeometry(1.8, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), goldMat);
        dome.position.y = b.h + 3.2;
        g.add(cupolaBase, dome);
        for (let ci = -2; ci <= 2; ci++) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, b.h * 0.72, 10), whiteStoneMat);
          col.position.set(ci * 2.1, b.h * 0.36, bLen * 0.5 + 0.8);
          g.add(col);
        }
      }

      // Drive-thru side canopy for fast-food chains (McDonald's, Taco Bell, Dunkin', Wendy's, Popeyes)
      if (style.hasDriveThru) {
        const dtCanopy = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.24, 5.2), darkMetalMat);
        dtCanopy.position.set(bWid * 0.5 + 1.35, 3.45, 0);
        const dtTrim = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.14, 5.3), accentMat);
        dtTrim.position.set(bWid * 0.5 + 1.35, 3.6, 0);
        g.add(dtCanopy, dtTrim);
      }

      // Mount brand signage on up to 2 additional exterior walls so drivers see McDonald's / Taco Bell / Kelly's from every direction!
      const extraEdges = edges
        .filter((e) => e !== front && e.len >= 5.5)
        .sort((a, b2) => b2.len - a.len)
        .slice(0, 2);
      for (const sideEdge of extraEdges) {
        mountFlushFacadeSign(
          brandGroup,
          sideEdge.mx,
          signY,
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

  parent.add(brandGroup);
}
