import { beforeEach, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { workspaceStorage } from '../src/lib/workspaceStorage';
import { buildImportacionTable } from '../src/lib/excelExportService';
import { createEfiTariff, setEfiRowActive, setEfiTariffActive, addEfiRow, listEfiTariffs, EFI_TARIFFS_KEY } from '../src/lib/efiExportManagement';

const date = '2026-12-03';
const stations = [{ id: 73, name: 'TORREJON', isZero: false }, { id: 0, name: 'VACIA', isZero: true }];
const put = (data: Record<string, unknown>) => Object.entries(data).forEach(([key, value]) => workspaceStorage.setItem(key, JSON.stringify(value)));
const config = (): Record<string, any> => Object.fromEntries(Array.from({ length: workspaceStorage.length }, (_, i) => workspaceStorage.key(i)!).map(key => [key, workspaceStorage.readJson(key)]));
const find = (rows = buildImportacionTable(date)) => rows.find(row => row[8] === 'TARIFA NUEVA' && row[1] === 73);
const definition = { name: 'nueva', codeA: 93, prod: 1, pago: 'MENSUAL', sourceType: 'UNASSIGNED', markupDiff: 0 };
beforeEach(() => {
  (globalThis as any).window = {};
  workspaceStorage.clear();
  put({ efi_compras_data: { data: { TORREJON_GOA: { curr: '1,2', sale: '1,4', isCustomSale: true } } } });
});
afterEach(() => { workspaceStorage.clear(); delete (globalThis as any).window; });

test('independent tariff remains visible pending, accepts manual zero, then follows a live source without inheriting a stale manual price', () => {
  put(createEfiTariff({}, definition, stations, [], date, date));
  assert.equal(find()?.[5], null);
  assert.equal(find()?.[0], 93);
  const key = 'TARIFA NUEVA::73::1';
  put({ efi_export_custom_overrides_v1: { [key]: { priceMode: 'DIRECT', manualPriceConIva: 0 } } });
  assert.equal(find()?.[5], 0);
  put({ efi_export_custom_overrides_v1: { [key]: { priceMode: 'SOURCE', sourceType: 'COMPRAS_VENTA_SUGERIDO', markupDiff: .01 } } });
  assert.equal(find()?.[5], 1.704);
  put({ efi_compras_data: { data: { TORREJON_GOA: { sale: '1,5', isCustomSale: true } } } });
  assert.equal(find()?.[5], 1.825);
  const rows = buildImportacionTable(date);
  assert.throws(() => createEfiTariff(config(), definition, stations, rows, date, date), /ya existe/);
  assert.throws(() => addEfiRow(config(), workspaceStorage.readJson<any[]>('efi_export_added_rows_v1')![0], rows), /ya existen/);
  // Sábana may later define the same tariff; it must never duplicate EFI rows or sources.
  put({ efi_sabana_custom_block_tariffs_v1: [{ id: 'later', name: 'NUEVA', markup: .12 }] });
  assert.equal(buildImportacionTable(date).filter(r => r[8] === 'TARIFA NUEVA' && r[1] === 73).length, 1);
});

test('individual exclusions preserve definitions, whole tariffs restore, and recreating a deleted tariff cannot inherit tombstones or old manual overrides', () => {
  put(createEfiTariff({}, definition, stations, [], date, date));
  const row = find()!;
  put(setEfiRowActive(config(), row, false, buildImportacionTable(date)));
  assert.equal(find(), undefined);
  assert.ok(listEfiTariffs(config(), buildImportacionTable(date)).includes('TARIFA NUEVA'));
  const management = buildImportacionTable(date, undefined, undefined, true, true);
  assert.ok(find(management));
  put(setEfiRowActive(config(), row, true, management));
  assert.ok(find());
  put({ efi_export_custom_overrides_v1: { 'TARIFA NUEVA::73::1': { priceMode: 'DIRECT', pvp: 9.999 } } });
  put(setEfiTariffActive(config(), 'TARIFA NUEVA', false));
  assert.equal(find(), undefined);
  put(setEfiTariffActive(config(), 'TARIFA NUEVA', true));
  assert.equal(find()?.[5], 9.999);
  put(setEfiTariffActive(config(), 'TARIFA NUEVA', false));
  put(createEfiTariff(config(), definition, stations, buildImportacionTable(date), date, date));
  assert.equal(find()?.[5], null);
  assert.equal(Object.keys(config()[EFI_TARIFFS_KEY]).length, 1);
  // A deleted added row must not leak its price configuration onto the previous active row.
  const active = find()!;
  put({ efi_export_added_rows_v1: [
    { ...workspaceStorage.readJson<any[]>('efi_export_added_rows_v1')![0], priceMode: 'DIRECT', pvp: 1.2 },
    { ...workspaceStorage.readJson<any[]>('efi_export_added_rows_v1')![0], prod: 2, priceMode: 'DIRECT', pvp: 8.888 },
  ], efi_export_deleted_rows_v1: ['TARIFA NUEVA::73::2'] });
  assert.equal(find()?.[5], 1.2);
  assert.equal(active[2], 1);
});
