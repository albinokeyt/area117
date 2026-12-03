import { test, expect } from './fixtures';
import { navigate } from './navigation';
import { openPdfActions } from './pdf-actions';
import { getDefaultStationsCatalog } from '../../src/lib/stationsService';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { unzipSync } from 'fflate';
import type { APIRequestContext } from '@playwright/test';

test.use({ actionTimeout: 20000 });
const admin = { email: 'admin@efidataoil.com', password: 'admin123' };
const date = '2026-12-03';
async function state(api: APIRequestContext) { return (await (await api.get('/api/sync', { timeout: 15000 })).json()).data; }
async function patch(api: APIRequestContext, data: Record<string, any>) { return api.post('/api/sync', { data: { data, baseData: await state(api) } }); }
async function seed(api: APIRequestContext) {
  await api.post('/api/auth', { data: admin });
  const before = await state(api);
  const catalog = getDefaultStationsCatalog();
  catalog.importStations = [{ id: 73, name: 'TORREJON', isZero: false }, { id: 2, name: 'MADRID', isZero: false }];
  const formula = { rawFormula: '1.999', evaluatedValue: 1.999, updatedAt: date };
  expect((await patch(api, {
    ...Object.fromEntries(Object.keys(before).map(key => [key, null])),
    efi_stations_catalog_v1: catalog, efi_compras_valid_from: date, efi_global_valid_from_date: date,
    efi_compras_data: { data: { TORREJON_GOA: { curr: '1,200', prev: '1,200', sale: '1,400', prevSale: '1,300', isCustomSale: true, porte: '0,006', pase: '0,010', fin: '0,010' } }, modified: [], updatedAt: date },
    efi_custom_tariffs_catalog_v5: [{ name: 'TARIFA 12', markup: .012 }, { name: 'TARIFA 18', markup: .018 }],
    efi_tariff_active_stations_map: { 'TARIFA 12': ['TORREJON'], 'TARIFA 18': ['TORREJON'] },
    efi_pdf_include_hvo_map: { 'TARIFA 12': false, 'TARIFA 18': false },
    efi_sabana_custom_formulas_global: { STD_TORREJON_T12_conIva: formula },
  })).ok()).toBe(true);
  return before;
}
async function restore(api: APIRequestContext, before: Record<string, any>) {
  const current = await state(api); await patch(api, { ...Object.fromEntries(Object.keys(current).map(key => [key, null])), ...before });
}
function pdfContent(bytes: Buffer) {
  const raw = bytes.toString('latin1');
  const streams = [...raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)];
  return streams.map(match => { try { const content = inflateSync(Buffer.from(match[1], 'latin1')).toString('latin1'); return content.includes(' Tj') ? content : ''; } catch { return ''; } }).join('\n');
}

test('station address and flag save once for every tariff, PDF and ZIP; a failed save keeps the edits for retry', async ({ page, request }, info) => {
  test.setTimeout(120000);
  const before = await seed(request);
  try {
    await page.request.post('/api/auth', { data: admin }); await page.goto('/'); await navigate(page, 'PDFs & Clientes');
    await openPdfActions(page); await page.getByRole('button', { name: 'Direcciones y banderas', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Direcciones y banderas de estaciones' });
    await dialog.getByLabel('Buscar estación para editar dirección').fill('TORREJON');
    await dialog.getByLabel('Bandera TORREJON', { exact: true }).fill('NUEVA BANDERA');
    await dialog.getByLabel('Dirección TORREJON', { exact: true }).fill('Calle Nueva 117, Madrid');
    await page.route('**/api/sync', route => route.request().method() === 'POST'
      ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Fallo de prueba' }) }) : route.continue());
    await dialog.getByRole('button', { name: 'Guardar direcciones y banderas' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Fallo de prueba');
    await expect(dialog.getByLabel('Bandera TORREJON', { exact: true })).toHaveValue('NUEVA BANDERA');
    expect((await state(request)).efi_pdf_station_metadata_v1).toBeUndefined();
    await page.unroute('**/api/sync');
    await dialog.getByRole('button', { name: 'Guardar direcciones y banderas' }).click(); await expect(dialog).toBeHidden();
    const station = page.getByTestId('pdf-price-TORREJON-sinIva').locator('..');
    await expect(station).toContainText('NUEVA BANDERA'); await expect(station).toContainText('Calle Nueva 117, Madrid');
    await page.getByRole('button', { name: 'TARIFA 18', exact: true }).click();
    await expect(station).toContainText('NUEVA BANDERA');
    await openPdfActions(page);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /Descargar todos los PDF/ }).click();
    const zip = unzipSync(await readFile((await (await download).path())!));
    expect(Object.keys(zip)).toHaveLength(2);
    for (const [name, content] of Object.entries(zip)) {
      expect(pdfContent(Buffer.from(content))).toMatch(/\(NUEVA\) Tj[\s\S]*\(BANDERA\) Tj/);
      expect(pdfContent(Buffer.from(content))).toContain('Calle Nueva 117, Madrid');
    }
    await page.reload(); await navigate(page, 'PDFs & Clientes');
    await expect(station).toContainText('Calle Nueva 117, Madrid');
    const saved = await state(request);
    expect(saved.efi_pdf_station_metadata_v1.TORREJON).toEqual({ bandera: 'NUEVA BANDERA', ubicacion: 'Calle Nueva 117, Madrid' });
    expect(saved.efi_sabana_custom_formulas_global.STD_TORREJON_T12_conIva.rawFormula).toBe('1.999');
    await page.screenshot({ path: info.outputPath('pdf-station-metadata.png'), fullPage: false });
  } finally { await page.close(); await restore(request, before); }
});

test('an independent EFI tariff saves, appears despite filters, supports each station and keeps origins through exclusion and restoration', async ({ page, request }, info) => {
  test.setTimeout(150000);
  const before = await seed(request);
  page.on('dialog', dialog => dialog.accept());
  try {
    await page.request.post('/api/auth', { data: admin }); await page.goto('/'); await navigate(page, 'EFI Export');
    const search = page.getByPlaceholder('Buscar estación, ID, tarifa, pago...');
    await search.fill('filtro que oculta todo');
    await page.getByRole('button', { name: 'Modificar Datos', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Modificar exportación EFI' });
    await dialog.getByRole('button', { name: /Agregar Filas o Tarifas/ }).click();
    await dialog.getByRole('button', { name: /Añadir Bloque de Tarifa Completo/ }).click();
    await dialog.getByLabel('Nombre de nueva tarifa EFI').fill('RUTA DEMO');
    await expect(dialog.getByLabel('Origen inicial de nueva tarifa EFI')).toHaveValue('UNASSIGNED');
    await dialog.getByLabel('Margen de nueva tarifa EFI').fill('0');
    await page.route('**/api/sync', route => route.request().method() === 'POST'
      ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Fallo de creación' }) }) : route.continue());
    await dialog.getByRole('button', { name: /Generar e Insertar Bloque Completo/ }).click();
    await expect(dialog.getByRole('alert')).toContainText('Fallo de creación');
    expect((await state(request)).efi_export_tariffs_v1).toBeUndefined();
    await page.unroute('**/api/sync');
    await dialog.getByRole('button', { name: /Generar e Insertar Bloque Completo/ }).click();
    await expect(dialog.getByLabel('Tarifa para gestionar estaciones')).toHaveValue('TARIFA RUTA DEMO');
    await expect(dialog.getByText('Pendiente de configurar', { exact: true })).toHaveCount(2);
    expect((await state(request)).efi_sabana_custom_block_tariffs_v1).toBeUndefined();
    await dialog.getByRole('button', { name: 'Editar origen TORREJON producto 1', exact: true }).click();
    await dialog.getByLabel('Origen de datos base', { exact: true }).selectOption('COMPRAS_VENTA_SUGERIDO');
    await dialog.getByRole('button', { name: 'Aplicar y Guardar Modificación' }).click();
    await expect(dialog.getByText(/Modificación guardada/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Gestionar estaciones', exact: true }).click();
    await dialog.getByRole('button', { name: 'Quitar MADRID producto 1', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Incluir MADRID producto 1' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cerrar modificación EFI' }).click();
    await expect(search).toHaveValue('');
    const row = page.getByTestId('efi-row-TARIFA RUTA DEMO-73-1');
    await expect(row).toContainText('1,694');
    await expect(page.getByTestId('efi-row-TARIFA RUTA DEMO-2-1')).toHaveCount(0);
    const override = (await state(request)).efi_export_custom_overrides_v1['TARIFA RUTA DEMO::73::1'];
    await navigate(page, 'Compras');
    await page.getByLabel('TORREJON GOA sale', { exact: true }).fill('1,500');
    await page.getByRole('button', { name: 'Guardar Precios', exact: true }).click();
    await expect(page.getByRole('button', { name: '¡Guardado!', exact: true })).toBeVisible();
    await navigate(page, 'EFI Export'); await expect(row).toContainText('1,815');
    await row.getByRole('button').click();
    await dialog.getByRole('button', { name: 'Gestionar estaciones', exact: true }).click();
    await dialog.getByRole('button', { name: 'Quitar TORREJON producto 1' }).click();
    await expect(dialog.getByRole('button', { name: 'Incluir TORREJON producto 1' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Incluir TORREJON producto 1' }).click();
    await expect(dialog.getByRole('button', { name: 'Quitar TORREJON producto 1' })).toBeVisible();
    expect((await state(request)).efi_export_custom_overrides_v1['TARIFA RUTA DEMO::73::1']).toEqual(override);
    await dialog.getByRole('button', { name: /Quitar Datos y Restablecer/ }).click();
    await dialog.getByLabel('Tarifa EFI para eliminar').selectOption('TARIFA RUTA DEMO');
    await dialog.getByRole('button', { name: 'Eliminar Bloque Seleccionado' }).click();
    await expect(dialog.getByRole('button', { name: 'Restaurar tarifa EFI' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Restaurar tarifa EFI' }).click();
    await expect(dialog.getByRole('button', { name: 'Quitar TORREJON producto 1' })).toBeVisible();
    await page.screenshot({ path: info.outputPath('efi-station-management.png'), fullPage: false });
    await dialog.getByRole('button', { name: 'Cerrar modificación EFI' }).click();
    await expect(row).toContainText('1,815');
    await page.reload(); await navigate(page, 'EFI Export'); await search.fill('RUTA DEMO');
    await expect(row).toContainText('1,815');
    const csvDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Descargar CSV', exact: true }).click();
    const csv = await readFile((await (await csvDownload).path())!, 'utf8');
    expect(csv).toContain('1,815;TORREJON;MENSUAL;TARIFA RUTA DEMO');
    expect(csv).not.toContain(';MADRID;MENSUAL;TARIFA RUTA DEMO');
  } finally { await page.close(); await restore(request, before); }
});
