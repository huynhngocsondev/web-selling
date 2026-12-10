import type { ProvinceCatalogueEntry } from './locality-import.js';

const tenThousandCodes = new Set(['01', '79']);
const twentyThousandCodes = new Set(['31', '46', '48', '92']);
const cityCodes = new Set([...tenThousandCodes, ...twentyThousandCodes]);

export function planLocalDemoRates(
  localities: Pick<ProvinceCatalogueEntry, 'sourceLocalityCode' | 'name'>[],
) {
  const codes = localities.map((locality) => locality.sourceLocalityCode);
  if (
    localities.length !== 34 ||
    new Set(codes).size !== 34 ||
    codes.some((code) => !/^\d{2}$/.test(code)) ||
    [...cityCodes].some((code) => !codes.includes(code)) ||
    localities.some(
      (locality) =>
        locality.name.startsWith('Thành phố ') !== cityCodes.has(locality.sourceLocalityCode) ||
        (!locality.name.startsWith('Thành phố ') && !locality.name.startsWith('Tỉnh ')),
    )
  ) {
    throw new Error(
      'The current Decision 19 provincial catalogue does not match the reviewed local display rate plan.',
    );
  }
  return localities.map(({ sourceLocalityCode, name }) => ({
    sourceLocalityCode,
    name,
    baseFeeVnd: tenThousandCodes.has(sourceLocalityCode)
      ? 10_000n
      : twentyThousandCodes.has(sourceLocalityCode)
        ? 20_000n
        : 30_000n,
  }));
}
