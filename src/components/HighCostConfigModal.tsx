import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Edit3,
  Plus,
  RotateCcw,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { MEDICAMENTOS_SUGESTAO } from '../constants/clinical';
import {
  createHighCostMedication,
  deleteHighCostMedication,
  ensureDefaultHighCostMedications,
  updateHighCostMedication,
} from '../services/firestoreService';
import {
  FIELD_LIMITS,
  type HighCostMedicationConfig,
  type HighCostPriceTier,
  type HighCostPricingMode,
  type HighCostThresholdMode,
  type HighCostUnit,
  type MedicationRecord,
} from '../types/vet';

interface HighCostConfigModalProps {
  user: User;
  settingId: string;
  authorizedUids: string[];
  rules: HighCostMedicationConfig[];
  medsByPatient: Record<string, MedicationRecord[]>;
  onConfirmed: () => void;
  onClose: () => void;
}

interface EditableTierRow {
  ateStr: string;
  label: string;
  valorStr: string;
  valorPctStr: string;
}

const CRITERIO_LABELS: Record<HighCostThresholdMode, string> = {
  sempre: 'Qualquer dose aplicada (sempre alto custo)',
  dose_maior: 'Dose por aplicação maior que (> franquia/ampola)',
  dose_igual_maior: 'Dose por aplicação igual ou maior que (≥ limite)',
  total_maior: 'Total usado no período maior que (> limite)',
};

const MODELO_PRECO_LABELS: Record<HighCostPricingMode, string> = {
  fixo: 'Valor fixo por aplicação (R$)',
  faixa_peso: 'Tabela por peso do paciente (kg)',
  faixa_volume: 'Tabela por volume da dose (ml/unid.)',
  excedente_volume: 'Cobrar apenas diferença acima da franquia (ml)',
};

function formatBrl(val: number): string {
  return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function buildDefaultTiersForMode(mode: HighCostPricingMode): EditableTierRow[] {
  if (mode === 'faixa_peso') {
    return [
      { ateStr: '5', label: 'Até 5kg', valorStr: '20', valorPctStr: '0' },
      { ateStr: '10', label: 'Até 10kg', valorStr: '30', valorPctStr: '0' },
      { ateStr: '15', label: 'Até 15kg', valorStr: '40', valorPctStr: '0' },
      { ateStr: '20', label: 'Até 20kg', valorStr: '50', valorPctStr: '0' },
      { ateStr: '30', label: 'Até 30kg', valorStr: '60', valorPctStr: '0' },
    ];
  }
  if (mode === 'excedente_volume') {
    return [
      { ateStr: '1', label: '1 ml acima da franquia', valorStr: '15', valorPctStr: '4.20' },
      { ateStr: '2', label: '2 ml acima da franquia', valorStr: '20', valorPctStr: '5.40' },
      { ateStr: '3', label: '3 ml acima da franquia', valorStr: '25', valorPctStr: '6.60' },
      { ateStr: '4', label: '4 ml acima da franquia', valorStr: '30', valorPctStr: '7.80' },
      { ateStr: '999', label: 'O Frasco', valorStr: '35', valorPctStr: '9.00' },
    ];
  }
  return [
    { ateStr: '2.5', label: 'Até 2,5 ml', valorStr: '20', valorPctStr: '0' },
    { ateStr: '5', label: 'Até 5 ml', valorStr: '30', valorPctStr: '0' },
    { ateStr: '10', label: 'Até 10 ml', valorStr: '50', valorPctStr: '0' },
  ];
}

function summarizePricing(rule: HighCostMedicationConfig): string {
  const mode = rule.modeloPreco || 'fixo';
  if (mode === 'fixo') {
    const val = Number(rule.valorFixo ?? 0);
    return val > 0 ? `Fixo: ${formatBrl(val)}/aplic.` : 'Fixo: valor não definido';
  }
  const faixas = rule.faixas || [];
  if (faixas.length === 0) return 'Sem faixas de preço';
  const min = Math.min(...faixas.map((f) => f.valor));
  const max = Math.max(...faixas.map((f) => f.valor));
  const prefix =
    mode === 'faixa_peso'
      ? 'Por peso'
      : mode === 'faixa_volume'
        ? 'Por volume'
        : `Acima de ${rule.volumeFranquia ?? rule.volumeLimite} ${rule.unidade}`;
  return `${prefix}: ${formatBrl(min)} a ${formatBrl(max)}`;
}

export const HighCostConfigModal: React.FC<HighCostConfigModalProps> = ({
  user,
  settingId,
  authorizedUids,
  rules,
  medsByPatient,
  onConfirmed,
  onClose,
}) => {
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [nome, setNome] = useState('');
  const [aliases, setAliases] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [criterio, setCriterio] = useState<HighCostThresholdMode>('sempre');
  const [volumeLimiteStr, setVolumeLimiteStr] = useState('5');
  const [unidade, setUnidade] = useState<HighCostUnit>('ml');
  const [modeloPreco, setModeloPreco] = useState<HighCostPricingMode>('fixo');
  const [valorFixoStr, setValorFixoStr] = useState('0');
  const [valorPctFixoStr, setValorPctFixoStr] = useState('0');
  const [volumeFranquiaStr, setVolumeFranquiaStr] = useState('5');
  const [tierRows, setTierRows] = useState<EditableTierRow[]>([]);
  const [observacao, setObservacao] = useState('');

  const [savingRule, setSavingRule] = useState(false);
  const [restoringTable, setRestoringTable] = useState(false);
  const [ruleError, setRuleError] = useState('');
  const [ruleSuccess, setRuleSuccess] = useState('');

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

  const resetForm = () => {
    setEditingRuleId(null);
    setNome('');
    setAliases('');
    setCriterio('sempre');
    setVolumeLimiteStr('5');
    setUnidade('ml');
    setModeloPreco('fixo');
    setValorFixoStr('0');
    setValorPctFixoStr('0');
    setVolumeFranquiaStr('5');
    setTierRows([]);
    setObservacao('');
    setRuleError('');
  };

  const handleModeloChange = (nextMode: HighCostPricingMode) => {
    setModeloPreco(nextMode);
    if (nextMode !== 'fixo' && tierRows.length === 0) {
      setTierRows(buildDefaultTiersForMode(nextMode));
    }
    if (nextMode === 'excedente_volume' && criterio === 'sempre') {
      setCriterio('dose_maior');
      setVolumeLimiteStr(volumeFranquiaStr || '5');
    }
  };

  const handleEditRule = (rule: HighCostMedicationConfig) => {
    const mode = rule.modeloPreco || 'fixo';
    setEditingRuleId(rule.id);
    setNome(rule.nome);
    setAliases(rule.aliases || '');
    setCriterio(rule.criterio);
    setVolumeLimiteStr(String(rule.volumeLimite || 5));
    setUnidade(rule.unidade);
    setModeloPreco(mode);
    setValorFixoStr(String(rule.valorFixo ?? 0).replace('.', ','));
    setValorPctFixoStr(String(rule.valorPercentualFixo ?? 0).replace('.', ','));
    setVolumeFranquiaStr(String(rule.volumeFranquia ?? rule.volumeLimite ?? 5));
    setTierRows(
      (rule.faixas || []).map((f) => ({
        ateStr: String(f.ate).replace('.', ','),
        label: f.label,
        valorStr: String(f.valor).replace('.', ','),
        valorPctStr: String(f.valorPercentual ?? 0).replace('.', ','),
      }))
    );
    setObservacao(rule.observacao || '');
    setRuleError('');
    setRuleSuccess('');
  };

  const handleAddTierRow = () => {
    setTierRows((prev) => [
      ...prev,
      {
        ateStr: '',
        label: '',
        valorStr: '0',
        valorPctStr: '0',
      },
    ]);
  };

  const handleRemoveTierRow = (idx: number) => {
    setTierRows((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleUpdateTierRow = (idx: number, field: keyof EditableTierRow, val: string) => {
    setTierRows((prev) => prev.map((row, i) => (i === idx ? { ...row, [field]: val } : row)));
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
      setRuleError('Informe um volume/limite numérico maior que zero.');
      return;
    }

    const parsedFranquia = Number(volumeFranquiaStr.trim().replace(',', '.'));
    if (
      modeloPreco === 'excedente_volume' &&
      (!Number.isFinite(parsedFranquia) || parsedFranquia < 0)
    ) {
      setRuleError('Informe a franquia em ml (ex.: 5 para cobrar acima de 5 ml).');
      return;
    }

    let parsedFaixas: HighCostPriceTier[] = [];
    if (modeloPreco !== 'fixo') {
      if (tierRows.length === 0) {
        setRuleError('Adicione pelo menos uma faixa de preço na tabela.');
        return;
      }
      for (const row of tierRows) {
        const ate = Number(row.ateStr.trim().replace(',', '.'));
        const valor = Number(row.valorStr.trim().replace(',', '.'));
        const pct = Number((row.valorPctStr || '0').trim().replace(',', '.'));
        if (!Number.isFinite(ate) || ate < 0) {
          setRuleError('Todas as faixas precisam de um limite numérico válido (ex.: 5, 10, 2.5).');
          return;
        }
        if (!Number.isFinite(valor) || valor < 0) {
          setRuleError('Informe um valor em R$ válido (maior ou igual a zero) em todas as faixas.');
          return;
        }
        parsedFaixas.push({
          ate,
          label: row.label.trim() || `Até ${ate}`,
          valor,
          valorPercentual: Number.isFinite(pct) && pct >= 0 ? pct : 0,
        });
      }
    }

    const parsedFixo = Number((valorFixoStr || '0').trim().replace(',', '.'));
    const parsedPctFixo = Number((valorPctFixoStr || '0').trim().replace(',', '.'));
    if (modeloPreco === 'fixo' && (!Number.isFinite(parsedFixo) || parsedFixo < 0)) {
      setRuleError('Informe um valor fixo válido em R$.');
      return;
    }

    setSavingRule(true);
    try {
      const payload = {
        nome: cleanNome,
        aliases: aliases.trim(),
        criterio,
        volumeLimite: criterio === 'sempre' ? 0 : parsedVolume,
        unidade,
        modeloPreco,
        valorFixo: modeloPreco === 'fixo' ? parsedFixo : 0,
        valorPercentualFixo:
          modeloPreco === 'fixo' && Number.isFinite(parsedPctFixo) ? parsedPctFixo : 0,
        volumeFranquia: modeloPreco === 'excedente_volume' ? parsedFranquia : 0,
        faixas: parsedFaixas,
        observacao: observacao.trim(),
      };

      if (editingRuleId) {
        await updateHighCostMedication(settingId, editingRuleId, payload);
        setRuleSuccess(`"${cleanNome}" atualizado com sucesso.`);
      } else {
        await createHighCostMedication(settingId, user, authorizedUids, payload);
        setRuleSuccess(`"${cleanNome}" cadastrado na lista de alto custo.`);
      }
      resetForm();
      onConfirmed();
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
      setRuleSuccess(`"${rule.nome}" removido da lista.`);
      onConfirmed();
    } catch (err) {
      setRuleError(err instanceof Error ? err.message : 'Erro ao remover medicamento.');
    }
  };

  const handleRestoreDefaults = async () => {
    if (!settingId) return;
    setRestoringTable(true);
    setRuleError('');
    setRuleSuccess('');
    try {
      const added = await ensureDefaultHighCostMedications(
        settingId,
        user,
        authorizedUids,
        rules,
        true
      );
      if (added > 0) {
        setRuleSuccess(`${added} medicação(ões) padrão da tabela HVA adicionada(s).`);
        onConfirmed();
      } else {
        setRuleSuccess('Todas as 7 medicações da tabela HVA já estão cadastradas.');
      }
    } catch (err) {
      setRuleError(err instanceof Error ? err.message : 'Erro ao carregar tabela padrão.');
    } finally {
      setRestoringTable(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-slate-950/70 flex items-center justify-center z-[60] p-4"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <Settings className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-slate-900 truncate">
                Configurar Medicações e Custos (Alto Custo)
              </h3>
              <p className="text-xs text-slate-500">
                Cadastre ou ajuste as faixas de peso/volume e valores. Ao confirmar, esta lista fica oculta na busca.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={restoringTable}
              onClick={handleRestoreDefaults}
              className="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{restoringTable ? 'Carregando...' : 'Carregar Tabela HVA'}</span>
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

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6">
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

          {/* Add/Edit Form */}
          <form
            onSubmit={handleSaveRule}
            className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <h4 className="text-sm font-semibold text-slate-900">
                {editingRuleId ? `Editando: ${nome}` : 'Adicionar / Configurar Medicação'}
              </h4>
              {editingRuleId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer"
                >
                  Cancelar edição
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-4 relative">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nome do Medicamento *
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.medNomeMax}
                  placeholder="Ex: Cerenia, Ceftriaxona, Sucralfato..."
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
                  Nomes Alternativos / Sinônimos (opcional)
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.aliasesMax}
                  placeholder="Ex: Maropitant"
                  value={aliases}
                  onChange={(e) => setAliases(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
              </div>

              <div className="md:col-span-4">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Modelo de Cobrança / Valor
                </label>
                <select
                  value={modeloPreco}
                  onChange={(e) => handleModeloChange(e.target.value as HighCostPricingMode)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  {(Object.keys(MODELO_PRECO_LABELS) as HighCostPricingMode[]).map((key) => (
                    <option key={key} value={key}>
                      {MODELO_PRECO_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <div className="md:col-span-6">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Critério para Enquadramento como Alto Custo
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

              {criterio !== 'sempre' && (
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Volume Limite
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={volumeLimiteStr}
                    onChange={(e) => setVolumeLimiteStr(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-mono tabular-nums"
                  />
                </div>
              )}

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Unidade</label>
                <select
                  value={unidade}
                  onChange={(e) => setUnidade(e.target.value as HighCostUnit)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="ml">ml</option>
                  <option value="mg">mg</option>
                  <option value="ampola">ampola</option>
                  <option value="ui">UI</option>
                  <option value="g">g</option>
                </select>
              </div>

              {modeloPreco === 'excedente_volume' && (
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Franquia ({unidade})
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={volumeFranquiaStr}
                    onChange={(e) => setVolumeFranquiaStr(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-mono tabular-nums"
                  />
                </div>
              )}
            </div>

            {modeloPreco === 'fixo' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white border border-slate-200 rounded-lg p-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Valor por Aplicação (R$)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="Ex: 25,00"
                    value={valorFixoStr}
                    onChange={(e) => setValorFixoStr(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Coluna % / Repasse (R$, opcional)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="Ex: 5,00"
                    value={valorPctFixoStr}
                    onChange={(e) => setValorPctFixoStr(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
                  />
                </div>
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-slate-800">
                    {modeloPreco === 'faixa_peso'
                      ? 'Faixas por Peso do Paciente (kg)'
                      : modeloPreco === 'faixa_volume'
                        ? `Faixas por Volume da Dose (${unidade})`
                        : `Faixas pelo Excedente acima de ${volumeFranquiaStr || '5'} ${unidade}`}
                  </div>
                  <button
                    type="button"
                    onClick={handleAddTierRow}
                    className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-md inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Adicionar Faixa</span>
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="grid grid-cols-12 gap-2 text-[11px] font-semibold text-slate-500 px-1">
                    <div className="col-span-2">
                      {modeloPreco === 'faixa_peso' ? 'Até (kg)' : `Até (${unidade})`}
                    </div>
                    <div className="col-span-4">Descrição</div>
                    <div className="col-span-3">Valor (R$)</div>
                    <div className="col-span-2">% (R$)</div>
                    <div className="col-span-1 text-right"></div>
                  </div>
                  {tierRows.map((row, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.ateStr}
                          onChange={(e) => handleUpdateTierRow(idx, 'ateStr', e.target.value)}
                          placeholder="5"
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div className="col-span-4">
                        <input
                          type="text"
                          maxLength={60}
                          value={row.label}
                          onChange={(e) => handleUpdateTierRow(idx, 'label', e.target.value)}
                          placeholder="Até 5kg"
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs"
                        />
                      </div>
                      <div className="col-span-3">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.valorStr}
                          onChange={(e) => handleUpdateTierRow(idx, 'valorStr', e.target.value)}
                          placeholder="30,00"
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div className="col-span-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.valorPctStr}
                          onChange={(e) => handleUpdateTierRow(idx, 'valorPctStr', e.target.value)}
                          placeholder="5,55"
                          className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs font-mono tabular-nums"
                        />
                      </div>
                      <div className="col-span-1 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveTierRow(idx)}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                          title="Remover faixa"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
              <div className="flex-1">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observação (opcional)
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.highCostObsMax}
                  placeholder="Ex: Cobrar apenas diferença acima de 5ml"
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
                <span>{editingRuleId ? 'Salvar Alteração' : 'Salvar na Tabela'}</span>
              </button>
            </div>
          </form>

          {/* List of Configured Medications */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-slate-900">
                Medicações Cadastradas ({rules.length})
              </h4>
            </div>

            {rules.length === 0 ? (
              <div className="border border-dashed border-slate-300 rounded-xl p-6 text-center text-xs text-slate-500">
                Nenhuma medicação cadastrada. Use o formulário acima ou clique em &quot;Carregar Tabela HVA&quot;.
              </div>
            ) : (
              <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200">
                {rules.map((rule) => (
                  <div
                    key={rule.id}
                    className="p-3.5 bg-white hover:bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-sm font-semibold text-slate-900">{rule.nome}</span>
                        {rule.aliases && (
                          <span className="text-xs text-slate-500">({rule.aliases})</span>
                        )}
                      </div>
                      <div className="text-xs font-mono tabular-nums text-amber-800">
                        {summarizePricing(rule)}
                      </div>
                      {rule.faixas && rule.faixas.length > 0 && (
                        <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                          {rule.faixas
                            .map((f) => `${f.label}: ${formatBrl(f.valor)}`)
                            .join(' · ')}
                        </div>
                      )}
                      {rule.observacao && (
                        <div className="text-[11px] text-slate-500">{rule.observacao}</div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleEditRule(rule)}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Editar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteRule(rule)}
                        className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer"
                        title="Remover medicação"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => {
              onConfirmed();
              onClose();
            }}
            className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-lg inline-flex items-center gap-2 cursor-pointer"
          >
            <Check className="h-4 w-4" />
            <span>Confirmar e Ocultar Tabela</span>
          </button>
        </div>
      </div>
    </div>
  );
};
