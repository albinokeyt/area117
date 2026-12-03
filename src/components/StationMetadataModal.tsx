'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { commitReviewedPatch, getReviewSnapshot } from '@/lib/serverSyncService';
import { STATION_METADATA_KEY, resolveStationMetadata, type StationMetadataOverrides, type StationMetadata } from '@/lib/stationMetadata';
import { stationKey, normalizePriceName } from '@/lib/publishedPrices';
import { mergeState } from '@/lib/stateMerge';

export function StationMetadataModal({ stations, editable, onClose }: {
  stations: { name: string; type: string }[]; editable: boolean; onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);
  const [base, setBase] = useState<StationMetadataOverrides | null>(null);
  const [draft, setDraft] = useState<StationMetadataOverrides>({});
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const element = ref.current!;
    let active = true;
    element.showModal();
    getReviewSnapshot().then(snapshot => { if (active) setBase(snapshot.data[STATION_METADATA_KEY] || {}); })
      .catch(error => { if (active) setError((error as Error).message); });
    return () => { active = false; element.close(); };
  }, []);
  const edit = (name: string, field: keyof StationMetadata, value: string) => {
    const key = stationKey(name);
    setDraft(before => ({ ...before, [key]: { ...before[key], [field]: value } }));
  };
  const save = async () => {
    if (!editable || base === null || busy.current) return;
    busy.current = true; setSaving(true); setError('');
    try {
      const desired = { ...base };
      for (const [station, fields] of Object.entries(draft)) {
        desired[station] = { ...base[station], ...fields };
      }
      const fresh = await getReviewSnapshot();
      const merged = mergeState(base, desired, fresh.data[STATION_METADATA_KEY] || {}, 'direcciones y banderas');
      await commitReviewedPatch({ [STATION_METADATA_KEY]: merged }, fresh);
      onClose();
    } catch (e) { setError('No se pudo guardar: ' + (e as Error).message); }
    finally { busy.current = false; setSaving(false); }
  };
  return createPortal(<dialog ref={ref} aria-label="Direcciones y banderas de estaciones"
    onCancel={event => { event.preventDefault(); if (!busy.current) onClose(); }}
    className="w-[calc(100%_-_2rem)] max-w-5xl rounded-3xl border border-slate-700 bg-slate-900 p-0 text-slate-200 shadow-2xl backdrop:bg-slate-950/70">
    <div className="flex max-h-[88dvh] flex-col gap-4 p-5 sm:p-6">
      <h2 className="text-xl font-bold">Direcciones y banderas de estaciones</h2>
      <p className="text-sm text-slate-400">Se aplican a todas las tarifas, a la vista previa y a las descargas individuales y conjuntas de PDF. Permanecen guardadas hasta que las vuelvas a editar.</p>
      {!editable && <p className="text-sm text-amber-300">Tu cuenta permite consultar estos datos.</p>}
      <input aria-label="Buscar estación para editar dirección" placeholder="Buscar estación" value={search} onChange={event => setSearch(event.target.value)}
        className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
      {base === null && !error && <p role="status">Cargando datos de PostgreSQL…</p>}
      <div className="min-h-0 overflow-y-auto divide-y divide-slate-700">
        {base !== null && stations.filter(st => normalizePriceName(st.name).includes(normalizePriceName(search))).map(st => {
          const value = { ...resolveStationMetadata(st.name, st.type === 'PROPIA', base), ...draft[stationKey(st.name)] };
          return <div key={st.name} className="grid gap-3 py-3 sm:grid-cols-[12rem_1fr_2fr]">
            <strong className="text-sm">{st.name}</strong>
            <label className="text-xs font-semibold">Bandera
              <input aria-label={`Bandera ${st.name}`} disabled={!editable || saving} maxLength={120} value={value.bandera}
                onChange={event => edit(st.name, 'bandera', event.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-normal" />
            </label>
            <label className="text-xs font-semibold">Dirección
              <textarea aria-label={`Dirección ${st.name}`} disabled={!editable || saving} maxLength={500} rows={2} value={value.ubicacion}
                onChange={event => edit(st.name, 'ubicacion', event.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-normal" />
            </label>
          </div>;
        })}
      </div>
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      <div className="flex justify-end gap-3">
        <button type="button" disabled={saving} onClick={onClose} className="rounded-xl border border-slate-700 px-4 py-2 text-sm">Cerrar</button>
        {editable && <button type="button" disabled={base === null || saving} onClick={() => void save()} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-bold text-white">{saving ? 'Guardando…' : 'Guardar direcciones y banderas'}</button>}
      </div>
    </div>
  </dialog>, document.querySelector('.efi-app') || document.body);
}
