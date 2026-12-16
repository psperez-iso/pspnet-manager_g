import type { DeviceRole } from '../../domain/models/catalogs';
import { normalizeForSearch, sanitizeText } from '../../utils/sanitize';

const LEARNING_STORAGE_KEY = 'pspnet_diagram_import_learning_v1';

export interface LearnedDevicePatternRule {
  normalizedPattern: string;
  originalSampleName: string;
  role: DeviceRole;
  vendor?: string;
  preferredHostNormalizedPattern?: string;
  timesConfirmed: number;
  updatedAt: string;
}

export interface LocalDiagramLearningMemory {
  deviceRules: Record<string, LearnedDevicePatternRule>;
  totalDocumentsLearned: number;
}

function createEmptyMemory(): LocalDiagramLearningMemory {
  return {
    deviceRules: {},
    totalDocumentsLearned: 0,
  };
}

export function normalizeLearningDeviceKey(rawName: string): string {
  return normalizeForSearch(rawName)
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '')
    .replace(/\s*\(\d+\)\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function loadLocalDiagramLearningMemory(): LocalDiagramLearningMemory {
  if (typeof localStorage === 'undefined') return createEmptyMemory();
  try {
    const raw = localStorage.getItem(LEARNING_STORAGE_KEY);
    if (!raw) return createEmptyMemory();
    const parsed = JSON.parse(raw) as Partial<LocalDiagramLearningMemory>;
    return {
      deviceRules: parsed.deviceRules ?? {},
      totalDocumentsLearned: Number(parsed.totalDocumentsLearned) || 0,
    };
  } catch {
    return createEmptyMemory();
  }
}

export function saveLocalDiagramLearningMemory(
  mem: LocalDiagramLearningMemory
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LEARNING_STORAGE_KEY, JSON.stringify(mem));
  } catch {
    // Ignorar cuotas restringidas
  }
}

export function recordConfirmedDraftIntoLearningMemory(
  devices: Array<{
    selected: boolean;
    name: string;
    role: DeviceRole;
    vendor: string;
    unifyIntoDeviceId?: string;
    id: string;
  }>
): { learnedRulesCount: number; totalDocumentsLearned: number } {
  const mem = loadLocalDiagramLearningMemory();
  const byId = new Map(devices.map((d) => [d.id, d]));
  const now = new Date().toISOString();

  for (const dev of devices) {
    if (!dev.selected || !dev.name.trim()) continue;
    const key = normalizeLearningDeviceKey(dev.name);
    if (!key || key.length < 2) continue;

    const hostDev = dev.unifyIntoDeviceId
      ? byId.get(dev.unifyIntoDeviceId)
      : undefined;
    const hostKey = hostDev
      ? normalizeLearningDeviceKey(hostDev.name)
      : undefined;

    const prev = mem.deviceRules[key];
    mem.deviceRules[key] = {
      normalizedPattern: key,
      originalSampleName: sanitizeText(dev.name),
      role: dev.role,
      vendor: sanitizeText(dev.vendor) || prev?.vendor,
      preferredHostNormalizedPattern:
        hostKey || prev?.preferredHostNormalizedPattern,
      timesConfirmed: (prev?.timesConfirmed ?? 0) + 1,
      updatedAt: now,
    };
  }

  mem.totalDocumentsLearned += 1;
  saveLocalDiagramLearningMemory(mem);
  return {
    learnedRulesCount: Object.keys(mem.deviceRules).length,
    totalDocumentsLearned: mem.totalDocumentsLearned,
  };
}

export function applyLearnedRulesToDraftDevices<
  T extends {
    id: string;
    name: string;
    role: DeviceRole;
    vendor: string;
    unifyIntoDeviceId?: string;
  },
>(devices: T[]): { appliedCount: number; rulesTotal: number } {
  const mem = loadLocalDiagramLearningMemory();
  const rulesTotal = Object.keys(mem.deviceRules).length;
  if (rulesTotal === 0) return { appliedCount: 0, rulesTotal: 0 };

  let appliedCount = 0;

  for (const dev of devices) {
    const key = normalizeLearningDeviceKey(dev.name);
    const exact = mem.deviceRules[key];
    const fuzzy =
      exact ??
      Object.values(mem.deviceRules).find(
        (r) =>
          r.normalizedPattern.length >= 4 &&
          (key.includes(r.normalizedPattern) ||
            r.normalizedPattern.includes(key))
      );

    if (fuzzy) {
      let touched = false;
      if (dev.role !== fuzzy.role) {
        dev.role = fuzzy.role;
        touched = true;
      }
      if (!dev.vendor && fuzzy.vendor) {
        dev.vendor = fuzzy.vendor;
        touched = true;
      }
      if (touched) appliedCount += 1;
    }
  }

  for (const dev of devices) {
    if (dev.unifyIntoDeviceId) continue;
    const key = normalizeLearningDeviceKey(dev.name);
    const rule = mem.deviceRules[key];
    if (!rule?.preferredHostNormalizedPattern) continue;

    const targetHost = devices.find((cand) => {
      if (cand.id === dev.id || cand.unifyIntoDeviceId) return false;
      const ck = normalizeLearningDeviceKey(cand.name);
      return (
        ck === rule.preferredHostNormalizedPattern ||
        ck.includes(rule.preferredHostNormalizedPattern!)
      );
    });
    if (targetHost) {
      dev.unifyIntoDeviceId = targetHost.id;
      appliedCount += 1;
    }
  }

  return { appliedCount, rulesTotal };
}
