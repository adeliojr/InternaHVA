import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { CircleDollarSign, Download, Search, Settings, X } from 'lucide-react';
import {
  ensureDefaultHighCostMedications,
  queryHighCostMedicationUsage,
  subscribeHighCostMedications,
  type HighCostUsageEntry,
} from '../services/firestoreService';
import type {
  HighCostMedicationConfig,
  HospitalSettingsRecord,
  MedicationRecord,
  PatientRecord,
} from '../types/vet';
import { formatarDataChave } from '../utils/clinicalReports';
import { HighCostConfigModal } from './HighCostConfigModal';

interface HighCostMedicationsModalProps {
  user: User;
  settings: HospitalSettingsRecord | null;
  allPatients: PatientRecord[];
  medsByPatient: Record<string, MedicationRecord[]>;
  onClose: () => void;
}

function formatDayBr(dayKey: string): string {
  const parts = dayKey.split('-');
  if (parts.length !== 3) return dayKey;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function formatBrl(val: number): string {
  return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export const HighCostMedicationsModal: React.FC<HighCostMedicationsModalProps> = ({
  user,
  settings,
  allPatients,
  medsByPatient,
  onClose,
}) => {
  const settingId = settings?.id || '';
  const authorizedUids = settings?.authorizedUids || [user.uid];

  const [rules, setRules] = useState<HighCostMedicationConfig[]>([]);
  const [rulesLoaded, setRulesLoaded] = useState(false);
  const [seedChecked, setSeedChecked] = useState(false);
  const [showConfigModal, setShowConfigModal] = useState(false);

  // Date range search state (default: yesterday to today)
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return formatarDataChave(d);
  });
  const [endDate, setEndDate] = useState(() => formatarDataChave(new Date()));
  const [includeUnchecked, setIncludeUnchecked] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [results, setResults] = useState<HighCostUsageEntry[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  useEffect(() => {
    if (!settingId) return;
    const unsub = subscribeHighCostMedications(settingId, user, (items) => {
      setRules(items);
      setRulesLoaded(true);
    });
    return () => unsub();
  }, [settingId, user]);

  // Seed default HVA table medications once if missing
  useEffect(() => {
    if (!settingId || !rulesLoaded || seedChecked) return;
    setSeedChecked(true);
    ensureDefaultHighCostMedications(settingId, user, authorizedUids, rules, false)
      .then((created) => {
        if (created > 0) {
          setHasSearched(false);
        }
      })
      .catch(() => {
        // Errors handled inside service
      });
  }, [settingId, rulesLoaded, seedChecked, user, authorizedUids, rules]);

  const runSearch = useCallback(
    async (activeRules: HighCostMedicationConfig[]) => {
      if (activeRules.length === 0) {
        setResults([]);
        setHasSearched(true);
        return;
      }
      if (!startDate || !endDate || startDate > endDate) {
        setSearchError('Selecione uma data inicial anterior ou igual à data final.');
        return;
      }
      setSearching(true);
      setSearchError('');
      try {
        const list = await queryHighCostMedicationUsage(
          user,
          allPatients,
          medsByPatient,
          activeRules,
          startDate,
          endDate,
          includeUnchecked
        );
        setResults(list);
        setHasSearched(true);
      } catch (err) {
        setSearchError(
          err instanceof Error ? err.message : 'Erro ao buscar uso de medicamentos no período.'
        );
      } finally {
        setSearching(false);
      }
    },
    [user, allPatients, medsByPatient, startDate, endDate, includeUnchecked]
  );

  useEffect(() => {
    if (rulesLoaded && rules.length > 0 && !hasSearched) {
      runSearch(rules);
    }
  }, [rulesLoaded, rules, hasSearched, runSearch]);

  const summary = useMemo(() => {
    const uniquePatients = new Set(results.map((r) => r.patient.id)).size;
    const totalApplications = results.reduce((acc, r) => acc + r.appliedCount, 0);
    const totalValor = results.reduce((acc, r) => acc + r.valorTotal, 0);
    return { uniquePatients, totalApplications, totalValor };
  }, [results]);

  const handleExportCsv = () => {
    if (results.length === 0) return;
    const header = [
      'Paciente',
      'Peso (kg)',
      'Baia',
      'Espécie',
      'Status',
      'Veterinário',
      'Medicamento Prescrito',
      'Dose Prescrita',
      'Via',
      'Aplicações no Mapa',
      'Total Volume Estimado',
      'Faixa / Regra Aplicada',
      'Valor Unitário (R$)',
      'Valor Total (R$)',
      '% Unitário (R$)',
      '% Total (R$)',
      'Datas/Horários Aplicados',
    ];
    const rows = results.map((r) => {
      const statusLabel =
        r.patient.status === 'internado'
          ? 'Internado'
          : r.patient.status === 'alta'
            ? 'Alta'
            : 'Óbito';
      const totalText =
        r.totalEstimado !== null ? `${r.totalEstimado} ${r.unidadeEstimada}` : 'Consultar dose';
      const appsText =
        r.applications.length > 0
          ? r.applications
              .map((a) => `${formatDayBr(a.dayKey)} ${String(a.hora).padStart(2, '0')}h`)
              .join(' | ')
          : 'Prescrito no período (sem baixa no mapa)';
      return [
        r.patient.nome,
        String(r.patient.peso),
        r.patient.baia,
        r.patient.especie,
        statusLabel,
        r.patient.veterinario,
        r.med.nome,
        r.dosePrescrita,
        r.med.via,
        String(r.appliedCount),
        totalText,
        r.faixaAplicadaLabel,
        r.valorUnitario !== null ? r.valorUnitario.toFixed(2).replace('.', ',') : '-',
        r.valorTotal.toFixed(2).replace('.', ','),
        r.valorPercentualUnitario !== null
          ? r.valorPercentualUnitario.toFixed(2).replace('.', ',')
          : '-',
        r.valorPercentualTotal.toFixed(2).replace('.', ','),
        appsText,
      ]
        .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
        .join(';');
    });

    const csv = '\uFEFF' + [header.join(';'), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `alto-custo-hva-${startDate}-a-${endDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div
        className="fixed inset-0 bg-slate-900/60 flex items-center justify-center z-50 p-4"
        onClick={(ev) => {
          if (ev.target === ev.currentTarget) onClose();
        }}
      >
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-white">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                <CircleDollarSign className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-semibold text-slate-900 truncate">
                  Medicamentos de Alto Custo
                </h3>
                <p className="text-xs text-slate-500">
                  Busca por período com cálculo automático pelo Mapa de Medicações
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowConfigModal(true)}
                title="Alterar medicações e valores em outra janela"
                className="px-3 py-2 rounded-lg text-xs font-semibold border bg-white text-slate-700 border-slate-300 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <Settings className="h-4 w-4" />
                <span>Configurar</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Search & Results Area (No Medication/Price Catalog Shown Here) */}
          <div className="p-6 overflow-y-auto space-y-5">
            {/* Date Range Filter */}
            <section className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-col md:flex-row md:items-end gap-3">
                <div className="grid grid-cols-2 gap-3 flex-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Data Inicial
                    </label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Data Final
                    </label>
                    <input
                      type="date"
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums bg-white"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={searching}
                    onClick={() => runSearch(rules)}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Search className="h-4 w-4" />
                    <span>{searching ? 'Buscando...' : 'Buscar no Período'}</span>
                  </button>

                  {results.length > 0 && (
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Download className="h-4 w-4" />
                      <span>CSV</span>
                    </button>
                  )}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeUnchecked}
                  onChange={(e) => setIncludeUnchecked(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>
                  Incluir também prescrições ativas no período que ainda não tiveram baixa no Mapa
                  de Medicações
                </span>
              </label>

              {searchError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
                  {searchError}
                </div>
              )}
            </section>

            {/* Results Section */}
            {!hasSearched && searching ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Consultando aplicações no Mapa de Medicações...
              </div>
            ) : (
              <section className="space-y-4">
                {/* Summary Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-white">
                  <div className="p-3.5">
                    <div className="text-xs text-slate-500">Pacientes Identificados</div>
                    <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                      {summary.uniquePatients}
                    </div>
                  </div>
                  <div className="p-3.5">
                    <div className="text-xs text-slate-500">Aplicações no Mapa</div>
                    <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                      {summary.totalApplications}
                    </div>
                  </div>
                  <div className="p-3.5">
                    <div className="text-xs text-slate-500">Valor Total Calculado</div>
                    <div className="text-xl font-bold text-emerald-700 font-mono tabular-nums mt-0.5">
                      {formatBrl(summary.totalValor)}
                    </div>
                  </div>
                </div>

                {results.length === 0 ? (
                  <div className="border border-slate-200 rounded-xl py-10 px-6 text-center">
                    <p className="text-sm font-semibold text-slate-900">
                      Nenhum uso registrado entre {formatDayBr(startDate)} e {formatDayBr(endDate)}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Ajuste as datas ou marque a opção para incluir prescrições sem baixa confirmada no Mapa.
                    </p>
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-xl overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                          <th className="py-3 px-4">Paciente</th>
                          <th className="py-3 px-4">Medicação e Dose</th>
                          <th className="py-3 px-4">Aplicações (Mapa)</th>
                          <th className="py-3 px-4 text-right">Valor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-xs">
                        {results.map((entry) => {
                          const statusText =
                            entry.patient.status === 'internado'
                              ? 'Internado'
                              : entry.patient.status === 'alta'
                                ? 'Alta'
                                : 'Óbito';

                          return (
                            <tr key={entry.key} className="bg-white hover:bg-slate-50/70 align-top">
                              <td className="py-3.5 px-4">
                                <div className="font-bold text-sm text-slate-900">
                                  {entry.patient.nome}
                                </div>
                                <div className="text-slate-600 mt-0.5 font-mono tabular-nums">
                                  Baia {entry.patient.baia} · {entry.patient.peso} kg
                                </div>
                                <div className="text-slate-500 mt-0.5">
                                  {entry.patient.especie} ·{' '}
                                  <span
                                    className={
                                      entry.patient.status === 'internado'
                                        ? 'text-emerald-700 font-semibold'
                                        : 'text-slate-600 font-medium'
                                    }
                                  >
                                    {statusText}
                                  </span>
                                </div>
                              </td>

                              <td className="py-3.5 px-4">
                                <div className="font-semibold text-sm text-slate-900">
                                  {entry.med.nome}
                                </div>
                                <div className="font-mono tabular-nums text-amber-800 font-semibold mt-0.5">
                                  Dose: {entry.dosePrescrita} ({entry.med.via})
                                </div>
                                <div className="text-slate-500 mt-0.5">
                                  Vet: {entry.patient.veterinario}
                                </div>
                              </td>

                              <td className="py-3.5 px-4">
                                {entry.source === 'mapa' ? (
                                  <>
                                    <div className="font-semibold text-emerald-800 font-mono tabular-nums">
                                      {entry.appliedCount} aplicação(ões)
                                      {entry.totalEstimado !== null &&
                                        ` · ${entry.totalEstimado} ${entry.unidadeEstimada}`}
                                    </div>
                                    <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5 max-w-xs">
                                      {entry.applications
                                        .slice(0, 6)
                                        .map(
                                          (a) =>
                                            `${formatDayBr(a.dayKey).slice(0, 5)} ${String(a.hora).padStart(2, '0')}h`
                                        )
                                        .join(', ')}
                                      {entry.applications.length > 6 &&
                                        ` (+${entry.applications.length - 6})`}
                                    </div>
                                  </>
                                ) : (
                                  <div className="text-amber-700 font-medium">
                                    Sem baixa no Mapa (0 aplicações)
                                  </div>
                                )}
                              </td>

                              <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                <div className="text-sm font-bold text-slate-900 font-mono tabular-nums">
                                  {formatBrl(entry.valorTotal)}
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                                  {entry.valorUnitario !== null
                                    ? `${entry.faixaAplicadaLabel} · ${formatBrl(entry.valorUnitario)}/aplic.`
                                    : entry.faixaAplicadaLabel}
                                </div>
                                {entry.valorPercentualTotal > 0 && (
                                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                                    % Ref: {formatBrl(entry.valorPercentualTotal)}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </div>

      {/* Third Modal: Medication & Cost Configuration */}
      {showConfigModal && (
        <HighCostConfigModal
          user={user}
          settingId={settingId}
          authorizedUids={authorizedUids}
          rules={rules}
          medsByPatient={medsByPatient}
          onConfirmed={() => setHasSearched(false)}
          onClose={() => setShowConfigModal(false)}
        />
      )}
    </>
  );
};
