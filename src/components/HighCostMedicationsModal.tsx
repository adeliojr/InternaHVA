import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CircleDollarSign,
  Download,
  Edit3,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { MEDICAMENTOS_SUGESTAO } from '../constants/clinical';
import {
  createHighCostMedication,
  deleteHighCostMedication,
  queryHighCostMedicationUsage,
  subscribeHighCostMedications,
  updateHighCostMedication,
  type HighCostUsageEntry,
} from '../services/firestoreService';
import {
  FIELD_LIMITS,
  type HighCostMedicationConfig,
  type HighCostThresholdMode,
  type HighCostUnit,
  type HospitalSettingsRecord,
  type MedicationRecord,
  type PatientRecord,
} from '../types/vet';
import { formatarDataChave } from '../utils/clinicalReports';

interface HighCostMedicationsModalProps {
  user: User;
  settings: HospitalSettingsRecord | null;
  allPatients: PatientRecord[];
  medsByPatient: Record<string, MedicationRecord[]>;
  onClose: () => void;
}

const CRITERIO_LABELS: Record<HighCostThresholdMode, string> = {
  sempre: 'Qualquer dose aplicada (sempre alto custo)',
  dose_maior: 'Dose por aplicação maior que (> volume da ampola)',
  dose_igual_maior: 'Dose por aplicação igual ou maior que (≥ volume)',
  total_maior: 'Total usado no período maior que (> volume)',
};

function formatRuleSummary(rule: HighCostMedicationConfig): string {
  if (rule.criterio === 'sempre') return 'Qualquer dose';
  if (rule.criterio === 'dose_maior') {
    return `Dose > ${rule.volumeLimite} ${rule.unidade}`;
  }
  if (rule.criterio === 'dose_igual_maior') {
    return `Dose ≥ ${rule.volumeLimite} ${rule.unidade}`;
  }
  return `Total no período > ${rule.volumeLimite} ${rule.unidade}`;
}

function formatDayBr(dayKey: string): string {
  const parts = dayKey.split('-');
  if (parts.length !== 3) return dayKey;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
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
  const [showConfig, setShowConfig] = useState(false);

  // Config form state
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [nome, setNome] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [criterio, setCriterio] = useState<HighCostThresholdMode>('sempre');
  const [volumeLimiteStr, setVolumeLimiteStr] = useState('1');
  const [unidade, setUnidade] = useState<HighCostUnit>('ml');
  const [observacao, setObservacao] = useState('');
  const [savingRule, setSavingRule] = useState(false);
  const [ruleError, setRuleError] = useState('');
  const [ruleSuccess, setRuleSuccess] = useState('');

  // Date range search state
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return formatarDataChave(d);
  });
  const [endDate, setEndDate] = useState(() => formatarDataChave(new Date()));
  const [includeUnchecked, setIncludeUnchecked] = useState(true);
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

  // If no rules exist yet on initial load, open the configuration panel automatically so the user can add them right away
  useEffect(() => {
    if (rulesLoaded && rules.length === 0) {
      setShowConfig(true);
    }
  }, [rulesLoaded, rules.length]);

  const medicationSuggestions = useMemo(() => {
    const dynamic = new Set<string>(MEDICAMENTOS_SUGESTAO);
    Object.values(medsByPatient).forEach((list) => {
      list.forEach((m) => {
        if (m.nome.trim()) dynamic.add(m.nome.trim());
      });
    });
    const all = Array.from(dynamic).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const q = nome.trim().toLowerCase();
    if (!q) return all.slice(0, 10);
    return all.filter((item) => item.toLowerCase().includes(q)).slice(0, 10);
  }, [medsByPatient, nome]);

  const runSearch = useCallback(
    async (activeRules: HighCostMedicationConfig[]) => {
      if (activeRules.length === 0) {
        setResults([]);
        setHasSearched(false);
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

  // Auto-run search once rules load if rules exist
  useEffect(() => {
    if (rulesLoaded && rules.length > 0 && !hasSearched) {
      runSearch(rules);
    }
  }, [rulesLoaded, rules, hasSearched, runSearch]);

  const resetForm = () => {
    setEditingRuleId(null);
    setNome('');
    setCriterio('sempre');
    setVolumeLimiteStr('1');
    setUnidade('ml');
    setObservacao('');
    setRuleError('');
  };

  const handleEditRule = (rule: HighCostMedicationConfig) => {
    setEditingRuleId(rule.id);
    setNome(rule.nome);
    setCriterio(rule.criterio);
    setVolumeLimiteStr(String(rule.volumeLimite || 1));
    setUnidade(rule.unidade);
    setObservacao(rule.observacao || '');
    setRuleError('');
    setRuleSuccess('');
    setShowConfig(true);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingId) return;
    setRuleError('');
    setRuleSuccess('');

    const cleanNome = nome.trim();
    if (!cleanNome) {
      setRuleError('Informe o nome do medicamento.');
      return;
    }

    const parsedVolume = Number(volumeLimiteStr.trim().replace(',', '.'));
    if (criterio !== 'sempre' && (!Number.isFinite(parsedVolume) || parsedVolume <= 0)) {
      setRuleError('Informe um volume/limite numérico maior que zero (ex.: 2 para 2 ml).');
      return;
    }

    setSavingRule(true);
    try {
      const payload = {
        nome: cleanNome,
        criterio,
        volumeLimite: criterio === 'sempre' ? 0 : parsedVolume,
        unidade,
        observacao: observacao.trim(),
      };
      if (editingRuleId) {
        await updateHighCostMedication(settingId, editingRuleId, payload);
        setRuleSuccess(`Regra de "${cleanNome}" atualizada.`);
      } else {
        await createHighCostMedication(settingId, user, authorizedUids, payload);
        setRuleSuccess(`"${cleanNome}" cadastrado como medicamento de alto custo.`);
      }
      resetForm();
      setHasSearched(false);
    } catch (err) {
      setRuleError(
        err instanceof Error ? err.message : 'Erro ao salvar configuração do medicamento.'
      );
    } finally {
      setSavingRule(false);
    }
  };

  const handleDeleteRule = async (rule: HighCostMedicationConfig) => {
    if (!settingId) return;
    setRuleError('');
    setRuleSuccess('');
    try {
      await deleteHighCostMedication(settingId, rule.id);
      if (editingRuleId === rule.id) resetForm();
      setHasSearched(false);
    } catch (err) {
      setRuleError(err instanceof Error ? err.message : 'Erro ao remover medicamento.');
    }
  };

  const summary = useMemo(() => {
    const uniquePatients = new Set(results.map((r) => r.patient.id)).size;
    const totalApplications = results.reduce((acc, r) => acc + r.appliedCount, 0);
    return { uniquePatients, totalApplications };
  }, [results]);

  const handleExportCsv = () => {
    if (results.length === 0) return;
    const header = [
      'Paciente',
      'Baia',
      'Espécie',
      'Status',
      'Veterinário',
      'Medicamento Prescrito',
      'Regra Alto Custo',
      'Dose Prescrita',
      'Via',
      'Aplicações no Mapa',
      'Total Estimado',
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
        r.patient.baia,
        r.patient.especie,
        statusLabel,
        r.patient.veterinario,
        r.med.nome,
        formatRuleSummary(r.rule),
        r.dosePrescrita,
        r.med.via,
        String(r.appliedCount),
        totalText,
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
                Auditoria de pacientes internados, doses aplicadas e volumes por período
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowConfig((prev) => !prev);
                setRuleSuccess('');
                setRuleError('');
              }}
              title="Configurar medicamentos de alto custo"
              className={`px-3 py-2 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                showConfig
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <Settings className="h-4 w-4" />
              <span>Configurar ({rules.length})</span>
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

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Config Panel */}
          {showConfig && (
            <section className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Cadastro de Medicamentos de Alto Custo
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Defina o fármaco e o volume de referência (ex.: se 1 ampola tem 2 ml e só conta
                    como alto custo quando passa de 1 ampola, configure &quot;Maior que 2 ml&quot;).
                  </p>
                </div>
                {editingRuleId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer shrink-0"
                  >
                    Cancelar edição
                  </button>
                )}
              </div>

              {ruleError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
                  {ruleError}
                </div>
              )}
              {ruleSuccess && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
                  {ruleSuccess}
                </div>
              )}

              <form onSubmit={handleSaveRule} className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-5 relative">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Nome do Medicamento *
                    </label>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.medNomeMax}
                      placeholder="Ex: Maropitant, Ondansetrona, Albumina..."
                      value={nome}
                      onFocus={() => setShowSuggestions(true)}
                      onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                      onChange={(e) => {
                        setNome(e.target.value);
                        setShowSuggestions(true);
                      }}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    {showSuggestions && medicationSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-20 max-h-44 overflow-y-auto">
                        {medicationSuggestions.map((item) => (
                          <button
                            key={item}
                            type="button"
                            onMouseDown={() => {
                              setNome(item);
                              setShowSuggestions(false);
                            }}
                            className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-emerald-50 border-b border-slate-100 last:border-b-0 cursor-pointer"
                          >
                            {item}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="md:col-span-4">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Critério de Alto Custo
                    </label>
                    <select
                      value={criterio}
                      onChange={(e) => setCriterio(e.target.value as HighCostThresholdMode)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                    >
                      {(Object.keys(CRITERIO_LABELS) as HighCostThresholdMode[]).map((key) => (
                        <option key={key} value={key}>
                          {CRITERIO_LABELS[key]}
                        </option>
                      ))}
                    </select>
                  </div>

                  {criterio !== 'sempre' ? (
                    <>
                      <div className="md:col-span-2">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Volume (1 ampola)
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="Ex: 2"
                          value={volumeLimiteStr}
                          onChange={(e) => setVolumeLimiteStr(e.target.value)}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-mono tabular-nums"
                        />
                      </div>
                      <div className="md:col-span-1">
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Unid.
                        </label>
                        <select
                          value={unidade}
                          onChange={(e) => setUnidade(e.target.value as HighCostUnit)}
                          className="w-full px-2 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                        >
                          <option value="ml">ml</option>
                          <option value="mg">mg</option>
                          <option value="ampola">ampola</option>
                          <option value="ui">UI</option>
                          <option value="g">g</option>
                        </select>
                      </div>
                    </>
                  ) : (
                    <div className="md:col-span-3 flex items-end pb-2 text-xs text-slate-500">
                      Será listado em qualquer dose prescrita/aplicada.
                    </div>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Observação / Referência da ampola (opcional)
                    </label>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.highCostObsMax}
                      placeholder="Ex: Ampola de 2 ml — alto custo a partir da 2ª ampola"
                      value={observacao}
                      onChange={(e) => setObservacao(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingRule}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{editingRuleId ? 'Salvar Alteração' : 'Adicionar Medicamento'}</span>
                  </button>
                </div>
              </form>

              {/* Configured List */}
              {rules.length > 0 && (
                <div className="pt-2 space-y-2">
                  <div className="text-xs font-semibold text-slate-700">
                    Medicamentos cadastrados ({rules.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-56 overflow-y-auto">
                    {rules.map((rule) => (
                      <div
                        key={rule.id}
                        className="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {rule.nome}
                          </div>
                          <div className="text-xs font-mono tabular-nums text-amber-800 mt-0.5">
                            {formatRuleSummary(rule)}
                          </div>
                          {rule.observacao && (
                            <div className="text-xs text-slate-500 mt-0.5 line-clamp-1">
                              {rule.observacao}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleEditRule(rule)}
                            title="Editar regra"
                            className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg cursor-pointer"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRule(rule)}
                            title="Remover regra"
                            className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Date Range Filter */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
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
                  disabled={searching || rules.length === 0}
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
                Incluir prescrições ativas nesse período mesmo se ainda não tiverem baixa confirmada
                no Mapa de Medicações
              </span>
            </label>

            {searchError && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium">
                {searchError}
              </div>
            )}
          </section>

          {/* Results */}
          {rules.length === 0 ? (
            <div className="border border-dashed border-slate-300 rounded-xl py-10 px-6 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900">
                Nenhum medicamento de alto custo cadastrado ainda
              </p>
              <p className="text-xs text-slate-500">
                Use o formulário de configuração acima (ou o ícone de engrenagem no topo) para
                cadastrar os medicamentos e seus respectivos volumes.
              </p>
            </div>
          ) : !hasSearched && searching ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Consultando internações e doses no Firestore...
            </div>
          ) : (
            <section className="space-y-4">
              {/* Summary Strip */}
              <div className="grid grid-cols-3 border border-slate-200 rounded-xl divide-x divide-slate-200 bg-slate-50">
                <div className="p-3.5">
                  <div className="text-xs text-slate-500">Pacientes Identificados</div>
                  <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                    {summary.uniquePatients}
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-xs text-slate-500">Prescrições / Ocorrências</div>
                  <div className="text-xl font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                    {results.length}
                  </div>
                </div>
                <div className="p-3.5">
                  <div className="text-xs text-slate-500">Doses Confirmadas no Mapa</div>
                  <div className="text-xl font-bold text-emerald-700 font-mono tabular-nums mt-0.5">
                    {summary.totalApplications}
                  </div>
                </div>
              </div>

              {results.length === 0 ? (
                <div className="border border-slate-200 rounded-xl py-10 px-6 text-center">
                  <p className="text-sm font-semibold text-slate-900">
                    Nenhum uso registrado entre {formatDayBr(startDate)} e {formatDayBr(endDate)}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Verifique as datas selecionadas ou confira os critérios de volume configurados
                    na engrenagem.
                  </p>
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200">
                  {results.map((entry) => {
                    const statusText =
                      entry.patient.status === 'internado'
                        ? 'Internado'
                        : entry.patient.status === 'alta'
                          ? 'Alta'
                          : 'Óbito';
                    return (
                      <div
                        key={entry.key}
                        className="p-4 bg-white hover:bg-slate-50/70 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-sm font-bold text-slate-900">
                              {entry.patient.nome}
                            </span>
                            <span className="text-xs font-mono tabular-nums text-slate-500">
                              Baia {entry.patient.baia}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="text-xs text-slate-600">{entry.patient.especie}</span>
                            <span className="text-slate-300">·</span>
                            <span
                              className={`text-xs font-semibold ${
                                entry.patient.status === 'internado'
                                  ? 'text-emerald-700'
                                  : 'text-slate-600'
                              }`}
                            >
                              {statusText}
                            </span>
                          </div>

                          <div className="text-xs text-slate-700">
                            <span className="font-semibold text-slate-900">{entry.med.nome}</span>
                            {' · '}
                            <span className="font-mono tabular-nums font-semibold text-amber-800">
                              Dose: {entry.dosePrescrita}
                            </span>
                            {' · '}
                            <span>Via {entry.med.via}</span>
                            {entry.matchedInFluido && (
                              <span className="text-sky-700 font-medium">
                                {' '}
                                (aditivo em fluidoterapia)
                              </span>
                            )}
                          </div>

                          <div className="text-xs text-slate-500">
                            Vet: {entry.patient.veterinario} · Regra: {entry.rule.nome} (
                            {formatRuleSummary(entry.rule)})
                          </div>
                        </div>

                        <div className="lg:text-right space-y-1 shrink-0">
                          {entry.source === 'mapa' ? (
                            <>
                              <div className="text-xs font-semibold text-emerald-800 font-mono tabular-nums">
                                {entry.appliedCount} aplicação(ões) no Mapa
                                {entry.totalEstimado !== null &&
                                  ` · Total: ${entry.totalEstimado} ${entry.unidadeEstimada}`}
                              </div>
                              <div className="text-[11px] text-slate-500 font-mono tabular-nums max-w-md lg:ml-auto">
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
                            <div className="text-xs font-medium text-amber-700">
                              Prescrito no período (sem baixa marcada no Mapa)
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
