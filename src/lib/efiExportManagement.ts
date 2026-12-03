import type { EfiExportAddedRow, EfiExportRowOverride } from './excelExportService';
import type { ImportStationDef } from './stationsService';
import { normalizePriceName } from './publishedPrices';

export const EFI_TARIFFS_KEY = 'efi_export_tariffs_v1';
export const EFI_ADDED_KEY = 'efi_export_added_rows_v1';
export const EFI_DELETED_KEY = 'efi_export_deleted_rows_v1';
export const EFI_DELETED_TARIFFS_KEY = 'efi_export_deleted_tariffs_v1';
export const EFI_OVERRIDES_KEY = 'efi_export_custom_overrides_v1';
export interface EfiTariffDefinition {
  name: string; codeA: number; prod: number; pago: string; sourceType: string; markupDiff: number;
}
export function mergeEfiRowConfig(added?: EfiExportRowOverride, override?: EfiExportRowOverride): EfiExportRowOverride | undefined {
  if (!added) return override;
  const merged = { ...added, ...override };
  if (override?.priceMode === 'DIRECT' || (override && !override.sourceType && !override.priceMode &&
    (override.manualPriceConIva !== undefined || override.pvp !== undefined))) {
    merged.priceMode = 'DIRECT'; delete merged.sourceType; delete merged.markupDiff;
  } else if (override?.priceMode === 'SOURCE' || override?.sourceType) {
    merged.priceMode = 'SOURCE'; delete merged.manualPriceConIva; delete merged.pvp;
  }
  return merged;
}
export type EfiManagementState = Record<string, any>;
export const efiRowKey = (tariff: string, station: number, product: number) => `${tariff}::${station}::${product}`;
export const efiTariffName = (name: string) => {
  const clean = normalizePriceName(name);
  if (!clean || clean.length > 100 || clean.includes('::')) throw new Error('Indica un nombre de tarifa de hasta 100 caracteres, sin ::.');
  return /^TARIFA(?:\s|$)/.test(clean) ? clean : 'TARIFA ' + clean;
};
export const efiTariffDeleted = (names: string[], name: string) => names.some(n => normalizePriceName(n) === normalizePriceName(name));
const shortTariff = (name: string) => name.replace(/^TARIFA\s+/, '').trim();
export function efiRowAliases(tariff: string, id: number, product: number, station: string) {
  return [...new Set([tariff, shortTariff(tariff)])].flatMap(name => [
    `${name}::${id}`, `${name}::${id}::${product}`, `${name}::${station.trim()}::${product}`,
  ]);
}
export function isEfiRowDeleted(keys: string[], tariff: string, id: number, product: number, station: string) {
  return efiRowAliases(tariff, id, product, station).some(key => keys.includes(key));
}
export function listEfiTariffs(state: EfiManagementState, rows: (string | number | null)[][]): string[] {
  return [...new Set([
    ...rows.slice(1).map(row => String(row[8] || '')),
    ...Object.keys(state[EFI_TARIFFS_KEY] || {}),
    ...(state[EFI_ADDED_KEY] || []).map((row: EfiExportAddedRow) => row.tarifa),
    ...(state[EFI_DELETED_TARIFFS_KEY] || []),
  ].filter(Boolean))];
}
export function assertEfiTariffs(value: unknown): asserts value is Record<string, EfiTariffDefinition> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 500) throw new Error('El catálogo de tarifas EFI no es válido.');
  for (const [key, def] of Object.entries(value)) {
    if (!def || typeof def !== 'object' || key !== def.name || efiTariffName(key) !== key ||
      !Number.isSafeInteger(def.codeA) || def.codeA < 0 || ![1, 2, 5].includes(def.prod) ||
      !['MENSUAL', 'PREPAGO', ''].includes(def.pago) || typeof def.sourceType !== 'string' || !def.sourceType ||
      !Number.isFinite(def.markupDiff)) throw new Error('Revisa el código, producto, pago y origen de la tarifa EFI.');
  }
}

export function createEfiTariff(state: EfiManagementState, definition: EfiTariffDefinition, stations: ImportStationDef[],
  existingRows: (string | number | null)[][], initial: string, final: string): EfiManagementState {
  const name = efiTariffName(definition.name);
  const def = { ...definition, name };
  assertEfiTariffs({ [name]: def });
  const deleted: string[] = state[EFI_DELETED_TARIFFS_KEY] || [];
  const active = !efiTariffDeleted(deleted, name);
  const inExistingRows = existingRows.slice(1).some(row => normalizePriceName(String(row[8])) === name);
  const customExists = Object.keys(state[EFI_TARIFFS_KEY] || {}).some(key => normalizePriceName(key) === name) ||
    (state[EFI_ADDED_KEY] || []).some((row: EfiExportAddedRow) => normalizePriceName(row.tarifa) === name);
  if (!active && inExistingRows && !customExists) {
    throw new Error('Esta tarifa pertenece al catálogo existente. Usa Gestionar estaciones para restaurarla o elige otro nombre.');
  }
  if (active && listEfiTariffs(state, existingRows).some(tariff => normalizePriceName(tariff) === name)) {
    throw new Error('Esta tarifa ya existe. Selecciónala para gestionar sus estaciones o sus precios.');
  }
  const targets = stations.filter(station => !station.isZero);
  if (!targets.length) throw new Error('El catálogo no tiene estaciones para esta tarifa.');
  const same = (tariff: string) => normalizePriceName(tariff) === name;
  const belongs = (key: string) => [name, shortTariff(name)].some(tariff => key.startsWith(tariff + '::'));
  const rows: EfiExportAddedRow[] = (state[EFI_ADDED_KEY] || []).filter((row: EfiExportAddedRow) => !same(row.tarifa));
  for (const station of targets) rows.push({
    id: 'efi_' + efiRowKey(name, station.id, def.prod), codeA: def.codeA, stationId: station.id, prod: def.prod,
    initialDate: initial, finalDate: final, pvp: 0, stationName: station.name, pago: def.pago, tarifa: name,
    priceMode: 'SOURCE', sourceType: def.sourceType, markupDiff: def.markupDiff,
  });
  return {
    [EFI_TARIFFS_KEY]: { ...state[EFI_TARIFFS_KEY], [name]: def },
    [EFI_ADDED_KEY]: rows,
    [EFI_DELETED_KEY]: (state[EFI_DELETED_KEY] || []).filter((key: string) => !belongs(key)),
    [EFI_DELETED_TARIFFS_KEY]: deleted.filter(tariff => !same(tariff)),
    [EFI_OVERRIDES_KEY]: Object.fromEntries(Object.entries(state[EFI_OVERRIDES_KEY] || {}).filter(([key]) => !belongs(key))),
  };
}

export function addEfiRow(state: EfiManagementState, row: EfiExportAddedRow, existingRows: (string | number | null)[][]) {
  if (!row.tarifa || row.tarifa.includes('::') || !Number.isSafeInteger(row.codeA) || row.codeA < 0 || ![1, 2, 5].includes(row.prod) ||
    !Number.isSafeInteger(row.stationId) || !Number.isFinite(row.pvp) || row.pvp < 0) throw new Error('Revisa la tarifa, estación, código y precio de la nueva fila.');
  const already = existingRows.slice(1).some(r => r[8] === row.tarifa && r[1] === row.stationId && r[2] === row.prod);
  if (already) throw new Error('La estación y el producto ya existen en esta tarifa. Usa Gestionar estaciones para activarlos o Modificar para editar su precio.');
  if (efiTariffDeleted(state[EFI_DELETED_TARIFFS_KEY] || [], row.tarifa)) throw new Error('La tarifa está eliminada. Restáurala antes de añadir filas.');
  const aliases = efiRowAliases(row.tarifa, row.stationId, row.prod, row.stationName);
  return {
    [EFI_ADDED_KEY]: [...(state[EFI_ADDED_KEY] || []), { ...row, priceMode: 'DIRECT', manualPriceConIva: row.pvp }],
    [EFI_DELETED_KEY]: (state[EFI_DELETED_KEY] || []).filter((key: string) => !aliases.includes(key)),
  };
}

export function setEfiRowActive(state: EfiManagementState, row: (string | number | null)[], active: boolean,
  allRows: (string | number | null)[][]) {
  const tariff = String(row[8]), id = Number(row[1]), prod = Number(row[2]), station = String(row[6]);
  const deleted: string[] = [...(state[EFI_DELETED_KEY] || [])];
  const key = efiRowKey(tariff, id, prod);
  if (!active) return { [EFI_DELETED_KEY]: [...new Set([...deleted, key])] };
  const aliases = efiRowAliases(tariff, id, prod, station);
  // Turn broad legacy station exclusions into product exclusions, preserving the other products.
  const next = new Set(deleted.filter(value => !aliases.includes(value)));
  if (deleted.includes(`${tariff}::${id}`) || deleted.includes(`${shortTariff(tariff)}::${id}`)) {
    for (const other of allRows.slice(1).filter(r => r[8] === tariff && r[1] === id && r[2] !== prod)) next.add(efiRowKey(tariff, id, Number(other[2])));
  }
  return { [EFI_DELETED_KEY]: [...next] };
}

export function setEfiTariffActive(state: EfiManagementState, name: string, active: boolean) {
  const deleted: string[] = state[EFI_DELETED_TARIFFS_KEY] || [];
  return { [EFI_DELETED_TARIFFS_KEY]: active ? deleted.filter(tariff => normalizePriceName(tariff) !== normalizePriceName(name)) : [...new Set([...deleted, name])] };
}
