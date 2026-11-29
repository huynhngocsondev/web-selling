import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface CommuneWardOption {
  code: string;
  name: string;
}

interface ProvinceWardList {
  provinceCode: string;
  wards: CommuneWardOption[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function loadWardCatalog(): Map<string, readonly CommuneWardOption[]> {
  const dataUrl = new URL('../../data/vietnamese-commune-wards-v5.2.0.json', import.meta.url);
  const candidates = [fileURLToPath(dataUrl), '/var/data/vietnamese-commune-wards-v5.2.0.json'];
  let raw: string | undefined;
  for (const candidate of candidates) {
    try { raw = readFileSync(candidate, 'utf8'); break; } catch { /* try next */ }
  }
  if (!raw) throw new Error(`Unable to read pinned commune/ward catalogue. Tried: ${candidates.join(', ')}`);
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length !== 34) {
    throw new Error('The pinned commune/ward catalogue must contain 34 provinces.');
  }

  const provinces = new Map<string, readonly CommuneWardOption[]>();
  const wardCodes = new Set<string>();
  let wardCount = 0;
  for (const entry of parsed) {
    if (!isRecord(entry) || typeof entry.provinceCode !== 'string' ||
      !/^\d{2}$/u.test(entry.provinceCode) || !Array.isArray(entry.wards) ||
      provinces.has(entry.provinceCode)) {
      throw new Error('The pinned commune/ward catalogue contains an invalid province entry.');
    }

    const wards: CommuneWardOption[] = [];
    for (const ward of entry.wards) {
      if (!isRecord(ward) || typeof ward.code !== 'string' || !/^\d{5}$/u.test(ward.code) ||
        typeof ward.name !== 'string' || ward.name.trim() === '' || wardCodes.has(ward.code)) {
        throw new Error('The pinned commune/ward catalogue contains an invalid or duplicate ward.');
      }
      wardCodes.add(ward.code);
      wards.push({ code: ward.code, name: ward.name });
    }
    if (wards.length === 0) throw new Error(`Province ${entry.provinceCode} has no commune/ward entries.`);
    wardCount += wards.length;
    provinces.set(entry.provinceCode, wards);
  }

  if (wardCount !== 3321) {
    throw new Error(`The pinned commune/ward catalogue must contain 3321 entries; found ${wardCount}.`);
  }
  return provinces;
}

const wardsByProvince = loadWardCatalog();

export function listCommuneWards(provinceCode: string): readonly CommuneWardOption[] | null {
  return wardsByProvince.get(provinceCode) ?? null;
}

export function findCommuneWard(provinceCode: string, wardCode: string): CommuneWardOption | null {
  return listCommuneWards(provinceCode)?.find((ward) => ward.code === wardCode) ?? null;
}
