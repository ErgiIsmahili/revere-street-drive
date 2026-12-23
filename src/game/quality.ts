export type QualityLevel = 'low' | 'medium' | 'high' | 'ultra';

export interface QualityPresetConfig {
  id: QualityLevel;
  label: string;
  dprCap: number;
  shadows: boolean;
  shadowMapSize: number;
  shadowFrustum: number;
  bloom: boolean;
  ssao: boolean;
  smaa: boolean;
  envMap: boolean;
  viewScale: number;
  shadowScale: number;
  fogScale: number;
}

export const QUALITY_PRESETS: Record<QualityLevel, QualityPresetConfig> = {
  low: {
    id: 'low',
    label: 'Low',
    dprCap: 1.0,
    shadows: false,
    shadowMapSize: 512,
    shadowFrustum: 60,
    bloom: false,
    ssao: false,
    smaa: false,
    envMap: false,
    viewScale: 0.58,
    shadowScale: 0.0,
    fogScale: 0.65,
  },
  medium: {
    id: 'medium',
    label: 'Medium',
    dprCap: 1.35,
    shadows: true,
    shadowMapSize: 1536,
    shadowFrustum: 76,
    bloom: false,
    ssao: false,
    smaa: false,
    envMap: true,
    viewScale: 0.85,
    shadowScale: 0.85,
    fogScale: 0.90,
  },
  high: {
    id: 'high',
    label: 'High',
    dprCap: 1.75,
    shadows: true,
    shadowMapSize: 2048,
    shadowFrustum: 82,
    bloom: true,
    ssao: true,
    smaa: true,
    envMap: true,
    viewScale: 1.05,
    shadowScale: 1.15,
    fogScale: 1.05,
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra',
    dprCap: 2.0,
    shadows: true,
    shadowMapSize: 3072,
    shadowFrustum: 96,
    bloom: true,
    ssao: true,
    smaa: true,
    envMap: true,
    viewScale: 1.28,
    shadowScale: 1.35,
    fogScale: 1.18,
  },
};

export const QUALITY_ORDER: QualityLevel[] = ['low', 'medium', 'high', 'ultra'];

const STORAGE_KEY = 'revere_quality_preset';

export function isQualityLevel(v: string | null | undefined): v is QualityLevel {
  return v === 'low' || v === 'medium' || v === 'high' || v === 'ultra';
}

export function detectInitialQuality(isTouchDevice: boolean): QualityLevel {
  try {
    const params = new URLSearchParams(window.location.search);
    const qp = params.get('quality')?.toLowerCase();
    if (isQualityLevel(qp)) return qp;
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isQualityLevel(saved)) return saved;
  } catch {
    // ignore storage/URL errors
  }

  if (isTouchDevice) {
    QUALITY_PRESETS.medium.dprCap = 1.25;
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    const isMobileUa = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');
    if ((mem !== undefined && mem <= 4) || (isMobileUa && (window.devicePixelRatio || 1) >= 2 && (mem === undefined || mem <= 6))) {
      return 'low';
    }
    return 'medium';
  }
  const cores = navigator.hardwareConcurrency ?? 4;
  return cores >= 8 ? 'high' : 'medium';
}

export function saveQualityPreference(level: QualityLevel): void {
  try {
    localStorage.setItem(STORAGE_KEY, level);
  } catch {
    // ignore
  }
}
