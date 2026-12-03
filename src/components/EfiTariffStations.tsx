'use client';
import { useState } from 'react';
import { efiRowKey, efiTariffDeleted, isEfiRowDeleted } from '@/lib/efiExportManagement';

export function EfiTariffStations({ tariffs, selected, onSelect, rows, deletedRows, deletedTariffs, saving, onSetActive, onRestore, onEdit }: {
  tariffs: string[]; selected: string; onSelect: (name: string) => void; rows: (string | number | null)[][];
  deletedRows: string[]; deletedTariffs: string[]; saving: boolean;
  onSetActive: (key: string, active: boolean) => void; onRestore: (name: string) => void;
  onEdit: (row: (string | number | null)[]) => void;
}) {
  const [search, setSearch] = useState('');
  const tariff = tariffs.includes(selected) ? selected : tariffs[0] || '';
  const removed = efiTariffDeleted(deletedTariffs, tariff);
  const stationRows = rows.slice(1).filter(row => row[8] === tariff);
  return <div className="space-y-4">
    <p className="text-sm text-slate-400">Gestiona cada estación y producto de esta tarifa. Quitar una fila solo la excluye de EFI Export; sus fórmulas se conservan para poder recuperarla.</p>
    <label className="block text-xs font-bold">Tarifa para gestionar estaciones
      <select aria-label="Tarifa para gestionar estaciones" value={tariff} onChange={event => onSelect(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm">
        {!tariffs.length && <option value="">No hay tarifas</option>}
        {tariffs.map(name => <option key={name}>{name}</option>)}
      </select>
    </label>
    {removed && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 p-3 text-sm text-amber-300">
      <span>Esta tarifa está eliminada de la exportación.</span>
      <button type="button" disabled={saving} onClick={() => onRestore(tariff)} className="rounded-xl bg-slate-800 px-3 py-2 font-bold">Restaurar tarifa EFI</button>
    </div>}
    <input aria-label="Buscar estación en tarifa EFI" value={search} onChange={event => setSearch(event.target.value)} placeholder="Buscar estación o ID"
      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
    <div className="max-h-80 overflow-auto rounded-xl border border-slate-700">
      <table className="w-full text-left text-xs">
        <thead className="sticky top-0 bg-slate-950 text-slate-400"><tr>
          {['Estación', 'Producto', 'Precio con IVA', 'Estado', 'Acciones'].map(label => <th key={label} className="p-3">{label}</th>)}
        </tr></thead>
        <tbody className="divide-y divide-slate-700">
          {stationRows.filter(row => `${row[1]} ${row[6]}`.toLowerCase().includes(search.toLowerCase().trim())).map(row => {
            const key = efiRowKey(String(row[8]), Number(row[1]), Number(row[2]));
            const active = !removed && !isEfiRowDeleted(deletedRows, String(row[8]), Number(row[1]), Number(row[2]), String(row[6]));
            const price = typeof row[5] === 'number' && Number.isFinite(row[5]) ? row[5].toFixed(3).replace('.', ',') + ' €' : 'Pendiente de configurar';
            return <tr key={key}>
              <td className="p-3 font-semibold">{row[1]} · {row[6]}</td>
              <td className="p-3">{row[2] === 1 ? 'GOA' : row[2] === 2 ? 'Gasolina' : 'Gasóleo B'}</td>
              <td className="p-3 font-mono">{price}</td><td className="p-3">{active ? 'Incluida' : 'Excluida'}</td>
              <td className="p-3"><div className="flex gap-2">
                <button type="button" disabled={saving || removed} aria-label={`${active ? 'Quitar' : 'Incluir'} ${row[6]} producto ${row[2]}`}
                  className="rounded-lg border border-slate-700 px-3 py-2 disabled:opacity-40" onClick={() => onSetActive(key, !active)}>{active ? 'Quitar' : 'Incluir'}</button>
                <button type="button" disabled={saving || !active} aria-label={`Editar origen ${row[6]} producto ${row[2]}`}
                  className="rounded-lg bg-blue-600 px-3 py-2 font-bold text-white disabled:opacity-40" onClick={() => onEdit(row)}>Editar origen / precio</button>
              </div></td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
    {!stationRows.length && <p className="text-sm text-slate-400">La tarifa no tiene filas. Puedes añadirlas desde Agregar Filas o Tarifas.</p>}
  </div>;
}
