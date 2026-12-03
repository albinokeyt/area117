import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertStationMetadata, resolveStationMetadata, STATIONS_METADATA } from '../src/lib/stationMetadata';
import { mergeState } from '../src/lib/stateMerge';
import { stationKey } from '../src/lib/publishedPrices';

test('one saved station identity updates its metadata across aliases without changing other stations or default catalog', () => {
  const original = { ...STATIONS_METADATA.TORREJON };
  const overrides = { [stationKey('TORREJON')]: { bandera: 'NUEVA BANDERA', ubicacion: 'Nueva dirección, 117' } };
  for (const name of ['TORREJON', 'Torrejón', 'GANESHA TORREJON']) {
    assert.deepEqual(resolveStationMetadata(name, true, overrides), { bandera: 'NUEVA BANDERA', ubicacion: 'Nueva dirección, 117' });
  }
  assert.deepEqual(STATIONS_METADATA.TORREJON, original);
  assert.equal(resolveStationMetadata('ALFAJARIN', true, overrides).bandera, 'ALFA ENERGIA');
  assert.equal(resolveStationMetadata('TORREJON', true, { TORREJON: { bandera: '' } }).bandera, '');
});
test('concurrent address and flag edits merge independently; conflicting edits and invalid metadata do not save', () => {
  const base = { TORREJON: { bandera: 'ANTES', ubicacion: 'CALLE 1' } };
  const local = { TORREJON: { bandera: 'NUEVA', ubicacion: 'CALLE 1' } };
  const remote = { TORREJON: { bandera: 'ANTES', ubicacion: 'CALLE 2' } };
  const merged = mergeState(base, local, remote);
  assert.deepEqual({ ...merged.TORREJON }, { bandera: 'NUEVA', ubicacion: 'CALLE 2' });
  assert.throws(() => mergeState(base, local, { TORREJON: { bandera: 'OTRA', ubicacion: 'CALLE 2' } }), /Otro usuario/);
  assert.throws(() => assertStationMetadata({ TORREJON: { ubicacion: 7 } }), /Revisa/);
  assert.throws(() => assertStationMetadata({ TORREJON: { bandera: 'x'.repeat(121) } }), /Revisa/);
});
