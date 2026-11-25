import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Droplets,
  Edit3,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  FLUIDOS_SUGESTAO,
  MEDICAMENTOS_SUGESTAO,
  NIVEIS_ASSISTENCIA,
  PARAMETROS_CLICAVEIS,
  REFERENCIAS_ESPECIE,
  VETERINARIOS_HVA,
  VIAS_ADMINISTRACAO,
  type ClinicalParamDefinition,
} from '../constants/clinical';
import {
  FIELD_LIMITS,
  type CareLevel,
  type EvaluationRecord,
  type MedicationRecord,
  type PatientRecord,
  type ShiftPeriod,
  type SpeciesType,
} from '../types/vet';
import {
  createEvaluationRecord,
  createMedicationRecord,
  deleteEvaluationRecord,
  discontinueMedicationRecord,
  fetchPatientCompleteData,
  finalizePatientOutcome,
  getPatientPrivatePhone,
  updateEvaluationRecord,
  updateMedicationRecord,
  updatePatientCareLevel,
  updatePatientDetails,
  type EvaluationInput,
} from '../services/firestoreService';
import {
  baixarRelatorioPDF,
  formatarDataChave,
  gerarBoletimTutorTexto,
  gerarBoletimVeterinarioTexto,
  gerarRelatorioAltaTexto,
  gerarRelatorioObitoTexto,
  obterPeriodoAtual,
  obterPeriodoPorHora,
  obterTimestampAvaliacao,
} from '../utils/clinicalReports';
import { VitalTrendsChart } from './VitalTrendsChart';

/* ===== 1. Care Level Modal ===== */
export const CareLevelModal: React.FC<{
  patient: PatientRecord;
  onClose: () => void;
}> = ({ patient, onClose }) => {
  const [saving, setSaving] = useState(false);

  const handleSelect = async (lvl: CareLevel) => {
    setSaving(true);
    try {
      await updatePatientCareLevel(patient.id, lvl);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-sm p-5">
        <h3 className="text-lg font-semibold text-slate-900">Nível de Assistência</h3>
        <p className="text-sm text-slate-500 mt-0.5 mb-4">
          {patient.nome} · Baia {patient.baia}
        </p>

        <div className="space-y-2">
          {([1, 2, 3, 4] as CareLevel[]).map((lvl) => {
            const info = NIVEIS_ASSISTENCIA[lvl];
            const isCurrent = patient.nivelAssistencia === lvl;
            return (
              <button
                key={lvl}
                type="button"
                disabled={saving}
                onClick={() => handleSelect(lvl)}
                className={`w-full flex items-center gap-3 px-4 py-3 border rounded-xl text-left transition-colors cursor-pointer ${
                  isCurrent
                    ? 'border-emerald-600 bg-emerald-50'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span className={`nivel-bolinha ${info.dotClass} w-6 h-6`} />
                <div className="flex-1">
                  <div className="text-sm font-semibold text-slate-900">
                    {info.label} — {info.shortLabel}
                  </div>
                  <div className="text-xs text-slate-500">{info.description}</div>
                </div>
                {isCurrent && (
                  <span className="text-xs font-semibold text-emerald-700">Atual</span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full mt-4 px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-200 cursor-pointer"
        >
          Cancelar
        </button>
      </div>
    </div>
  );
};

/* ===== 2. Edit Patient Modal ===== */
export const EditPatientModal: React.FC<{
  patient: PatientRecord;
  onClose: () => void;
}> = ({ patient, onClose }) => {
  const [nome, setNome] = useState(patient.nome);
  const [especie, setEspecie] = useState<SpeciesType>(patient.especie);
  const [raca, setRaca] = useState(patient.raca);
  const [idade, setIdade] = useState(patient.idade);
  const [peso, setPeso] = useState(String(patient.peso));
  const [sexo, setSexo] = useState(patient.sexo === '-' ? '' : patient.sexo);
  const [indocil, setIndocil] = useState(patient.indocil);
  const [tutorNome, setTutorNome] = useState(patient.tutorNome);
  const [telefone, setTelefone] = useState('');
  const [phoneLoaded, setPhoneLoaded] = useState(false);
  const [veterinario, setVeterinario] = useState(patient.veterinario);
  const [baia, setBaia] = useState(patient.baia);
  const [nivelAssistencia, setNivelAssistencia] = useState<CareLevel>(patient.nivelAssistencia);
  const [diagnostico, setDiagnostico] = useState(patient.diagnostico);
  const [pertences, setPertences] = useState(patient.pertences);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getPatientPrivatePhone(patient.id).then((tel) => {
      setTelefone(tel);
      setPhoneLoaded(true);
    });
  }, [patient.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updatePatientDetails(patient, {
        nome,
        especie,
        raca,
        idade,
        peso: parseFloat(peso) || patient.peso,
        sexo,
        indocil,
        tutorNome,
        telefone,
        veterinario,
        baia,
        nivelAssistencia,
        diagnostico,
        pertences,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4 overflow-y-auto"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-3xl w-full my-8 overflow-hidden">
        <div className="bg-emerald-600 text-white px-6 py-5 flex items-center justify-between">
          <div>
            <h3 className="text-xl font-bold">Editar Dados do Paciente</h3>
            <p className="text-emerald-100 text-xs mt-0.5">
              {patient.nome} · Baia {patient.baia}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white p-1 cursor-pointer"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 max-h-[75vh] overflow-y-auto space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nome *</label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.nomeMax}
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Espécie *</label>
              <select
                value={especie}
                onChange={(e) => setEspecie(e.target.value as SpeciesType)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="Canina">Canina</option>
                <option value="Felina">Felina</option>
                <option value="Silvestres">Silvestres</option>
                <option value="Outras">Outras</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Raça</label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.racaMax}
                value={raca}
                onChange={(e) => setRaca(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Idade</label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.idadeMax}
                value={idade}
                onChange={(e) => setIdade(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Peso (kg) *</label>
              <input
                type="number"
                step="0.1"
                required
                value={peso}
                onChange={(e) => setPeso(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sexo</label>
              <select
                value={sexo}
                onChange={(e) => setSexo(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
              >
                <option value="">Selecione...</option>
                <option value="Macho">Macho</option>
                <option value="Fêmea">Fêmea</option>
                <option value="Macho Castrado">Macho Castrado</option>
                <option value="Fêmea Castrada">Fêmea Castrada</option>
              </select>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 p-3 rounded-lg bg-rose-50 border border-rose-200 cursor-pointer">
            <input
              type="checkbox"
              checked={indocil}
              onChange={(e) => setIndocil(e.target.checked)}
              className="h-4 w-4 text-rose-600 rounded"
            />
            <span className="text-sm font-medium text-rose-800 inline-flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4" />
              Paciente Indócil (agressivo/cautela)
            </span>
          </label>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 border-t border-slate-200 pt-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tutor *</label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.tutorNomeMax}
                value={tutorNome}
                onChange={(e) => setTutorNome(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Telefone {phoneLoaded ? '' : '(carregando...)'}
              </label>
              <input
                type="tel"
                maxLength={FIELD_LIMITS.telefoneMax}
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Veterinário Responsável *
              </label>
              <input
                type="text"
                list="lista-vets-edit"
                required
                maxLength={FIELD_LIMITS.veterinarioMax}
                value={veterinario}
                onChange={(e) => setVeterinario(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
              <datalist id="lista-vets-edit">
                {VETERINARIOS_HVA.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Baia *</label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.baiaMax}
                value={baia}
                onChange={(e) => setBaia(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Nível de Assistência
            </label>
            <div className="grid grid-cols-4 gap-2">
              {([1, 2, 3, 4] as CareLevel[]).map((lvl) => {
                const info = NIVEIS_ASSISTENCIA[lvl];
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setNivelAssistencia(lvl)}
                    className={`py-2 px-2 border rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                      nivelAssistencia === lvl
                        ? 'border-emerald-600 bg-emerald-50'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span className={`nivel-bolinha ${info.dotClass} w-4 h-4`} />
                    <span>Nível {lvl}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Diagnóstico Provável
            </label>
            <textarea
              rows={2}
              maxLength={FIELD_LIMITS.diagnosticoMax}
              value={diagnostico}
              onChange={(e) => setDiagnostico(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Pertences Pessoais
            </label>
            <textarea
              rows={2}
              maxLength={FIELD_LIMITS.pertencesMax}
              value={pertences}
              onChange={(e) => setPertences(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
            />
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 bg-emerald-600 text-white rounded-lg text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Salvando...' : 'Salvar Alterações'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ===== 3. Medications Modal ===== */
export const MedicationsModal: React.FC<{
  patient: PatientRecord;
  user: User;
  medications: MedicationRecord[];
  horarioInicialGlobal: number;
  onClose: () => void;
}> = ({ patient, user, medications, horarioInicialGlobal, onClose }) => {
  const [nome, setNome] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [dose, setDose] = useState('');
  const [intervalo, setIntervalo] = useState('6');
  const [intervaloCustom, setIntervaloCustom] = useState('');
  const [dataInicio, setDataInicio] = useState(() => formatarDataChave(new Date()));
  const [horaInicio, setHoraInicio] = useState(
    `${String(horarioInicialGlobal).padStart(2, '0')}:00`
  );
  const [via, setVia] = useState('IV');

  const [fluidoTipo, setFluidoTipo] = useState('');
  const [fluidoTaxa, setFluidoTaxa] = useState('');
  const [fluidoMeds, setFluidoMeds] = useState('');

  const [editingMed, setEditingMed] = useState<MedicationRecord | null>(null);
  const [saving, setSaving] = useState(false);

  const activeMeds = medications.filter((m) => m.status === 'ativa');
  const removedMeds = medications.filter((m) => m.status === 'removida');

  const filteredSuggestions = nome.trim()
    ? MEDICAMENTOS_SUGESTAO.filter((m) => m.toLowerCase().includes(nome.toLowerCase())).slice(0, 8)
    : [];

  const handleAddMed = async () => {
    if (!nome.trim() || !dose.trim()) return;
    let finalIntervalo = intervalo;
    if (intervalo === 'outro') {
      const vezes = parseInt(intervaloCustom, 10);
      if (Number.isNaN(vezes) || vezes < 1 || vezes > 24) return;
      finalIntervalo = String(Math.floor(24 / vezes));
    }
    const [hStr] = horaInicio.split(':');
    const hNum = parseInt(hStr, 10);
    const [ano, mes, dia] = dataInicio ? dataInicio.split('-') : [];
    const dataFormatada = ano ? `${dia}/${mes}/${ano}` : '';

    setSaving(true);
    try {
      await createMedicationRecord(patient, user, {
        tipo: 'medicacao',
        nome: nome.trim(),
        dose: dose.trim(),
        intervalo: finalIntervalo,
        via,
        horarioInicial: Number.isNaN(hNum) ? horarioInicialGlobal : hNum,
        dataInicio: dataFormatada || undefined,
      });
      setNome('');
      setDose('');
    } finally {
      setSaving(false);
    }
  };

  const handleAddFluido = async () => {
    if (!fluidoTipo.trim() || !fluidoTaxa.trim()) return;
    setSaving(true);
    try {
      await createMedicationRecord(patient, user, {
        tipo: 'fluidoterapia',
        nome: fluidoTipo.trim(),
        dose: fluidoTaxa.trim(),
        intervalo: '24',
        via: 'IV',
        horarioInicial: horarioInicialGlobal,
        medicacoesFluido: fluidoMeds.trim() || undefined,
      });
      setFluidoTipo('');
      setFluidoTaxa('');
      setFluidoMeds('');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingMed) return;
    setSaving(true);
    try {
      await updateMedicationRecord(patient.id, editingMed.id, {
        nome: editingMed.nome,
        dose: editingMed.dose,
        intervalo: editingMed.intervalo,
        via: editingMed.via,
        horarioInicial: editingMed.horarioInicial,
        dataInicio: editingMed.dataInicio,
        medicacoesFluido: editingMed.medicacoesFluido,
      });
      setEditingMed(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">
              Medicações — {patient.nome}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Baia {patient.baia} · Peso {patient.peso} kg
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {/* Nova Medicação */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <h4 className="text-sm font-semibold text-slate-900">Adicionar Medicação</h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="relative">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Medicamento
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.medNomeMax}
                  value={nome}
                  onFocus={() => setShowSuggestions(true)}
                  onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                  onChange={(e) => {
                    setNome(e.target.value);
                    setShowSuggestions(true);
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
                {showSuggestions && filteredSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-20 max-h-44 overflow-y-auto">
                    {filteredSuggestions.map((item) => (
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

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Dose</label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.medDoseMax}
                  placeholder="Ex: 10 mg/kg ou 1,2 ml"
                  value={dose}
                  onChange={(e) => setDose(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Frequência</label>
                <select
                  value={intervalo}
                  onChange={(e) => setIntervalo(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="6">A cada 6 horas (4x/dia)</option>
                  <option value="8">A cada 8 horas (3x/dia)</option>
                  <option value="12">A cada 12 horas (2x/dia)</option>
                  <option value="24">A cada 24 horas (1x/dia)</option>
                  <option value="48">A cada 48 horas</option>
                  <option value="dose-unica">Dose única</option>
                  <option value="outro">Outro (personalizar)</option>
                </select>
                {intervalo === 'outro' && (
                  <input
                    type="number"
                    min="1"
                    max="24"
                    placeholder="Vezes por dia"
                    value={intervaloCustom}
                    onChange={(e) => setIntervaloCustom(e.target.value)}
                    className="w-full mt-2 px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                  />
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Data de Início
                </label>
                <input
                  type="date"
                  value={dataInicio}
                  onChange={(e) => setDataInicio(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Horário Inicial
                </label>
                <input
                  type="time"
                  value={horaInicio}
                  onChange={(e) => setHoraInicio(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Via</label>
                <select
                  value={via}
                  onChange={(e) => setVia(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  {VIAS_ADMINISTRACAO.map((v) => (
                    <option key={v.value} value={v.value}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="button"
              disabled={saving || !nome.trim() || !dose.trim()}
              onClick={handleAddMed}
              className="w-full py-2.5 bg-emerald-600 text-white rounded-lg text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Adicionar Medicação
            </button>
          </div>

          {/* Nova Fluidoterapia */}
          <div className="bg-sky-50/70 border border-sky-200 rounded-xl p-4 space-y-3">
            <h4 className="text-sm font-semibold text-sky-950 inline-flex items-center gap-2">
              <Droplets className="h-4 w-4 text-sky-600" />
              Fluidoterapia
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tipo de Fluido
                </label>
                <input
                  type="text"
                  list="lista-fluidos-hva"
                  placeholder="Selecione ou digite"
                  value={fluidoTipo}
                  onChange={(e) => setFluidoTipo(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
                <datalist id="lista-fluidos-hva">
                  {FLUIDOS_SUGESTAO.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Taxa de Infusão (ml/h)
                </label>
                <input
                  type="number"
                  step="0.1"
                  placeholder="Ex: 50"
                  value={fluidoTaxa}
                  onChange={(e) => setFluidoTaxa(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Acréscimos no Soro
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.medFluidoMax}
                  placeholder="Ex: KCl, Metoclopramida"
                  value={fluidoMeds}
                  onChange={(e) => setFluidoMeds(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                />
              </div>
            </div>
            <button
              type="button"
              disabled={saving || !fluidoTipo.trim() || !fluidoTaxa.trim()}
              onClick={handleAddFluido}
              className="w-full py-2.5 bg-sky-600 text-white rounded-lg text-sm font-semibold hover:bg-sky-700 disabled:opacity-50 cursor-pointer"
            >
              Adicionar Fluidoterapia
            </button>
          </div>

          {/* Lista Ativa */}
          <div className="space-y-2">
            <h4 className="text-sm font-semibold text-slate-900">
              Prescrições Ativas ({activeMeds.length})
            </h4>
            {activeMeds.length === 0 ? (
              <p className="text-sm text-slate-500 py-3">Nenhuma prescrição ativa.</p>
            ) : (
              activeMeds.map((m) => (
                <div
                  key={m.id}
                  className="border border-slate-200 rounded-xl p-3.5 bg-white flex items-start justify-between gap-4"
                >
                  {editingMed?.id === m.id ? (
                    <div className="flex-1 space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={editingMed.nome}
                          onChange={(e) =>
                            setEditingMed({ ...editingMed, nome: e.target.value })
                          }
                          className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                        />
                        <input
                          type="text"
                          value={editingMed.dose}
                          onChange={(e) =>
                            setEditingMed({ ...editingMed, dose: e.target.value })
                          }
                          className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                        />
                        {editingMed.tipo === 'fluidoterapia' ? (
                          <input
                            type="text"
                            placeholder="Acréscimos"
                            value={editingMed.medicacoesFluido || ''}
                            onChange={(e) =>
                              setEditingMed({ ...editingMed, medicacoesFluido: e.target.value })
                            }
                            className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                          />
                        ) : (
                          <select
                            value={editingMed.intervalo}
                            onChange={(e) =>
                              setEditingMed({ ...editingMed, intervalo: e.target.value })
                            }
                            className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                          >
                            <option value="6">A cada 6h</option>
                            <option value="8">A cada 8h</option>
                            <option value="12">A cada 12h</option>
                            <option value="24">A cada 24h</option>
                            <option value="48">A cada 48h</option>
                            <option value="dose-unica">Dose única</option>
                          </select>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={handleSaveEdit}
                          className="px-3 py-1 bg-emerald-600 text-white text-xs font-medium rounded-md cursor-pointer"
                        >
                          Salvar
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMed(null)}
                          className="px-3 py-1 bg-slate-100 text-slate-700 text-xs font-medium rounded-md cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div>
                        <div className="text-sm font-semibold text-slate-900">
                          {m.tipo === 'fluidoterapia' ? `Fluidoterapia: ${m.nome}` : m.nome}
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          {m.tipo === 'fluidoterapia'
                            ? `Taxa: ${m.dose} ml/h${m.medicacoesFluido ? ` · Com: ${m.medicacoesFluido}` : ''}`
                            : `${m.dose} · ${m.via} · a cada ${m.intervalo}h (início ${m.horarioInicial}h)${m.dataInicio ? ` · desde ${m.dataInicio}` : ''}`}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditingMed(m)}
                          title="Editar"
                          className="p-1.5 text-slate-500 hover:text-sky-700 rounded-lg hover:bg-slate-100 cursor-pointer"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => discontinueMedicationRecord(patient.id, m.id)}
                          title="Suspender / Remover"
                          className="p-1.5 text-slate-500 hover:text-rose-700 rounded-lg hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))
            )}
          </div>

          {removedMeds.length > 0 && (
            <div className="pt-2 border-t border-slate-200">
              <h4 className="text-xs font-semibold text-slate-500 mb-2">
                Descontinuadas ({removedMeds.length})
              </h4>
              <div className="space-y-1.5">
                {removedMeds.map((m) => (
                  <div
                    key={m.id}
                    className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2"
                  >
                    {m.nome} ({m.dose}) — removida em {m.dataRemocao || '-'}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ===== 4. Parameters & Evaluations Modal ===== */
export const ParametersModal: React.FC<{
  patient: PatientRecord;
  user: User;
  evaluations: EvaluationRecord[];
  onClose: () => void;
}> = ({ patient, user, evaluations, onClose }) => {
  const now = new Date();
  const todayIso = formatarDataChave(now);
  const nowTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [dataEval, setDataEval] = useState(todayIso);
  const [horaEval, setHoraEval] = useState(nowTime);
  const [periodo, setPeriodo] = useState<ShiftPeriod>(() => obterPeriodoAtual(now));

  const [fc, setFc] = useState('');
  const [fr, setFr] = useState('');
  const [temp, setTemp] = useState('');
  const [tpc, setTpc] = useState('');
  const [pa, setPa] = useState('');
  const [peso, setPeso] = useState('');
  const [glicemia, setGlicemia] = useState('');
  const [hidratacao, setHidratacao] = useState('');
  const [mucosas, setMucosas] = useState('');
  const [obs, setObs] = useState('');

  const [clinParams, setClinParams] = useState<Record<string, string>>({});
  const [evolucaoSintomas, setEvolucaoSintomas] = useState<Record<string, string>>({});
  const [pickingParam, setPickingParam] = useState<ClinicalParamDefinition | null>(null);
  const [saving, setSaving] = useState(false);

  const refEspecie = REFERENCIAS_ESPECIE[patient.especie] || REFERENCIAS_ESPECIE.Canina;

  const sortedHistory = [...evaluations].sort(
    (a, b) => obterTimestampAvaliacao(b) - obterTimestampAvaliacao(a)
  );

  const resetForm = () => {
    const cur = new Date();
    setEditingId(null);
    setDataEval(formatarDataChave(cur));
    setHoraEval(
      `${String(cur.getHours()).padStart(2, '0')}:${String(cur.getMinutes()).padStart(2, '0')}`
    );
    setPeriodo(obterPeriodoAtual(cur));
    setFc('');
    setFr('');
    setTemp('');
    setTpc('');
    setPa('');
    setPeso('');
    setGlicemia('');
    setHidratacao('');
    setMucosas('');
    setObs('');
    setClinParams({});
    setEvolucaoSintomas({});
  };

  const startEdit = (ev: EvaluationRecord) => {
    setEditingId(ev.id);
    const match = ev.dataHora.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,\s*|\s+)(\d{1,2}):(\d{1,2})/);
    if (match) {
      setDataEval(`${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`);
      setHoraEval(`${match[4].padStart(2, '0')}:${match[5].padStart(2, '0')}`);
    }
    setPeriodo(ev.periodo);
    setFc(ev.fc || '');
    setFr(ev.fr || '');
    setTemp(ev.temp || '');
    setTpc(ev.tpc || '');
    setPa(ev.pa || '');
    setPeso(ev.peso || '');
    setGlicemia(ev.glicemia || '');
    setHidratacao(ev.hidratacao || '');
    setMucosas(ev.mucosas || '');
    setObs(ev.obs || '');
    setEvolucaoSintomas(ev.evolucaoSintomas || {});

    const nextClin: Record<string, string> = {};
    PARAMETROS_CLICAVEIS.forEach((def) => {
      const v = ev[def.key];
      if (v) nextClin[def.key] = v;
    });
    setClinParams(nextClin);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const [ano, mes, dia] = dataEval.split('-');
      const dataHora =
        ano && horaEval ? `${dia}/${mes}/${ano}, ${horaEval}:00` : new Date().toLocaleString('pt-BR');

      const payload: EvaluationInput = {
        dataHora,
        periodo,
        fc: fc || undefined,
        fr: fr || undefined,
        temp: temp || undefined,
        tpc: tpc || undefined,
        pa: pa || undefined,
        peso: peso || undefined,
        glicemia: glicemia || undefined,
        hidratacao: hidratacao || undefined,
        mucosas: mucosas || undefined,
        alimentacao: clinParams.alimentacao || undefined,
        tipoAlimento: clinParams.tipoAlimento || undefined,
        ingestaoHidrica: clinParams.ingestaoHidrica || undefined,
        miccao: clinParams.miccao || undefined,
        defecacao: clinParams.defecacao || undefined,
        vomito: clinParams.vomito || undefined,
        diarreia: clinParams.diarreia || undefined,
        dispneia: clinParams.dispneia || undefined,
        tosse: clinParams.tosse || undefined,
        secrecao: clinParams.secrecao || undefined,
        atitude: clinParams.atitude || undefined,
        deambulacao: clinParams.deambulacao || undefined,
        dor: clinParams.dor || undefined,
        evolucaoSintomas:
          Object.keys(evolucaoSintomas).length > 0 ? evolucaoSintomas : undefined,
        obs: obs || undefined,
        registradoPor: user.displayName || user.email || 'Veterinário',
      };

      if (editingId) {
        await updateEvaluationRecord(patient.id, editingId, payload);
      } else {
        await createEvaluationRecord(patient, user, payload);
      }
      resetForm();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">
              Parâmetros Clínicos — {patient.nome}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">{refEspecie.label}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {/* Trend Charts */}
          <VitalTrendsChart evaluations={evaluations} />

          {/* Evaluation Form */}
          <div className="border border-slate-200 rounded-xl p-5 space-y-4 bg-white">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-semibold text-slate-900">
                {editingId ? 'Editar Avaliação' : 'Registrar Nova Avaliação'}
              </h4>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs text-slate-600 hover:text-slate-900 underline cursor-pointer"
                >
                  Cancelar edição
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Data</label>
                <input
                  type="date"
                  value={dataEval}
                  onChange={(e) => setDataEval(e.target.value)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Hora</label>
                <input
                  type="time"
                  value={horaEval}
                  onChange={(e) => {
                    const nextHora = e.target.value;
                    setHoraEval(nextHora);
                    const [hh] = nextHora.split(':');
                    const hNum = parseInt(hh, 10);
                    if (!Number.isNaN(hNum) && hNum >= 0 && hNum <= 23) {
                      setPeriodo(obterPeriodoPorHora(hNum));
                    }
                  }}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Período</label>
                <select
                  value={periodo}
                  onChange={(e) => setPeriodo(e.target.value as ShiftPeriod)}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="Manhã">Manhã</option>
                  <option value="Tarde">Tarde</option>
                  <option value="Noite">Noite</option>
                  <option value="Madrugada">Madrugada</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">FC (bpm)</label>
                <input
                  type="number"
                  placeholder={`${refEspecie.fc[0]}-${refEspecie.fc[1]}`}
                  value={fc}
                  onChange={(e) => setFc(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">FR (mpm)</label>
                <input
                  type="number"
                  placeholder={`${refEspecie.fr[0]}-${refEspecie.fr[1]}`}
                  value={fr}
                  onChange={(e) => setFr(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Temp. (°C)</label>
                <input
                  type="number"
                  step="0.1"
                  value={temp}
                  onChange={(e) => setTemp(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">TPC (seg)</label>
                <input
                  type="number"
                  step="0.1"
                  value={tpc}
                  onChange={(e) => setTpc(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">PA (mmHg)</label>
                <input
                  type="number"
                  placeholder="Sistólica"
                  value={pa}
                  onChange={(e) => setPa(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Peso (kg)</label>
                <input
                  type="number"
                  step="0.1"
                  value={peso}
                  onChange={(e) => setPeso(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Glicemia (mg/dL)
                </label>
                <input
                  type="number"
                  value={glicemia}
                  onChange={(e) => setGlicemia(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Hidratação</label>
                <select
                  value={hidratacao}
                  onChange={(e) => setHidratacao(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="">Normal</option>
                  <option value="Desidratado <5%">Desidratado &lt;5%</option>
                  <option value="Desidratado 5-8%">Desidratado 5-8%</option>
                  <option value="Desidratado >8%">Desidratado &gt;8%</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Mucosas</label>
                <select
                  value={mucosas}
                  onChange={(e) => setMucosas(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="">Normocoradas</option>
                  <option value="Pálidas">Pálidas</option>
                  <option value="Hiperêmicas">Hiperêmicas</option>
                  <option value="Ictéricas">Ictéricas</option>
                  <option value="Cianóticas">Cianóticas</option>
                </select>
              </div>
            </div>

            {patient.sintomasIniciais.length > 0 && (
              <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 space-y-2">
                <div className="text-xs font-semibold text-amber-900">
                  Evolução dos Sintomas da Internação
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {patient.sintomasIniciais.map((s) => (
                    <div
                      key={s}
                      className="bg-white border border-amber-200 rounded-lg p-2.5 flex items-center justify-between gap-2"
                    >
                      <span className="text-xs font-medium text-slate-800">{s}</span>
                      <select
                        value={evolucaoSintomas[s] || ''}
                        onChange={(e) =>
                          setEvolucaoSintomas((prev) => ({ ...prev, [s]: e.target.value }))
                        }
                        className="px-2 py-1 border border-slate-300 rounded text-xs bg-white"
                      >
                        <option value="">Não avaliado</option>
                        <option value="Melhora">Melhora</option>
                        <option value="Estável">Estável</option>
                        <option value="Piora">Piora</option>
                        <option value="Resolvido">Resolvido</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="text-xs font-semibold text-slate-700 mb-2">
                Parâmetros Clínicos (clique para classificar)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {PARAMETROS_CLICAVEIS.map((def) => {
                  const chosen = clinParams[def.key];
                  return (
                    <button
                      key={def.key}
                      type="button"
                      onClick={() => setPickingParam(def)}
                      className={`px-3 py-2.5 border rounded-lg text-left transition-colors cursor-pointer ${
                        chosen
                          ? 'border-emerald-600 bg-emerald-50'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="text-xs font-semibold text-slate-900">{def.title}</div>
                      <div
                        className={`text-[11px] mt-0.5 truncate ${
                          chosen ? 'text-emerald-800 font-medium' : 'text-slate-500'
                        }`}
                      >
                        {chosen || def.defaultLabel}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Observações Adicionais
              </label>
              <textarea
                rows={2}
                maxLength={FIELD_LIMITS.evalObsMax}
                value={obs}
                onChange={(e) => setObs(e.target.value)}
                placeholder="Observações gerais sobre o paciente..."
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="w-full py-2.5 bg-emerald-600 text-white text-sm font-semibold rounded-lg hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
            >
              {saving
                ? 'Salvando...'
                : editingId
                  ? 'Atualizar Avaliação'
                  : 'Salvar Avaliação'}
            </button>
          </div>

          {/* History */}
          <div className="space-y-3">
            <h4 className="text-sm font-semibold text-slate-900">
              Histórico de Avaliações ({sortedHistory.length})
            </h4>
            {sortedHistory.length === 0 ? (
              <p className="text-sm text-slate-500">Nenhuma avaliação registrada.</p>
            ) : (
              sortedHistory.map((ev) => (
                <div
                  key={ev.id}
                  className="border border-slate-200 rounded-xl p-4 bg-slate-50/60 space-y-2"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="text-sm font-semibold text-slate-900 font-mono tabular-nums">
                      {ev.dataHora} ·{' '}
                      <span className="font-sans text-emerald-700">{ev.periodo}</span>
                      {ev.registradoPor ? (
                        <span className="font-sans font-normal text-xs text-slate-500 ml-2">
                          por {ev.registradoPor}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEdit(ev)}
                        className="px-2.5 py-1 border border-slate-300 bg-white rounded-md text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteEvaluationRecord(patient.id, ev.id)}
                        className="px-2.5 py-1 border border-rose-200 bg-white rounded-md text-xs font-medium text-rose-700 hover:bg-rose-50 cursor-pointer"
                      >
                        Apagar
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700 font-mono tabular-nums">
                    {ev.fc && <span>FC: {ev.fc} bpm</span>}
                    {ev.fr && <span>FR: {ev.fr} mpm</span>}
                    {ev.temp && <span>T°: {ev.temp}°C</span>}
                    {ev.tpc && <span>TPC: {ev.tpc}s</span>}
                    {ev.pa && <span>PA: {ev.pa} mmHg</span>}
                    {ev.peso && <span>Peso: {ev.peso} kg</span>}
                    {ev.glicemia && <span>Glicemia: {ev.glicemia} mg/dL</span>}
                  </div>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                    {ev.hidratacao && <span>Hidratação: {ev.hidratacao}</span>}
                    {ev.mucosas && <span>Mucosas: {ev.mucosas}</span>}
                    {ev.alimentacao && (
                      <span>
                        Alimentação: {ev.alimentacao}
                        {ev.tipoAlimento ? ` (${ev.tipoAlimento})` : ''}
                      </span>
                    )}
                    {ev.miccao && <span>Micção: {ev.miccao}</span>}
                    {ev.defecacao && <span>Defecação: {ev.defecacao}</span>}
                    {ev.vomito && ev.vomito !== 'Ausente' && (
                      <span className="text-rose-700 font-medium">Vômito: {ev.vomito}</span>
                    )}
                    {ev.diarreia && ev.diarreia !== 'Ausente' && (
                      <span className="text-rose-700 font-medium">Diarreia: {ev.diarreia}</span>
                    )}
                    {ev.dor && ev.dor !== 'Ausente' && (
                      <span className="text-rose-700 font-medium">Dor: {ev.dor}</span>
                    )}
                  </div>

                  {ev.obs && (
                    <p className="text-xs text-slate-700 pt-1 border-t border-slate-200/70">
                      Obs: {ev.obs}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Picker sub-modal */}
      {pickingParam && (
        <div
          className="fixed inset-0 bg-slate-900/60 flex items-center justify-center z-[60] p-4"
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) setPickingParam(null);
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-md w-full p-5 space-y-3">
            <h4 className="text-base font-semibold text-slate-900">
              Classificar: {pickingParam.title}
            </h4>
            <div className="space-y-1.5 max-h-80 overflow-y-auto">
              {pickingParam.options.map((op) => (
                <button
                  key={op}
                  type="button"
                  onClick={() => {
                    setClinParams((prev) => ({ ...prev, [pickingParam.key]: op }));
                    setPickingParam(null);
                  }}
                  className={`w-full text-left px-3.5 py-2.5 border rounded-lg text-sm transition-colors cursor-pointer ${
                    clinParams[pickingParam.key] === op
                      ? 'border-emerald-600 bg-emerald-50 font-medium text-emerald-950'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  {op}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPickingParam(null)}
              className="w-full py-2 bg-slate-100 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-200 cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* ===== 5. Boletim Modal (Veterinário / Tutor) ===== */
export const BoletimModal: React.FC<{
  patient: PatientRecord;
  mode: 'vet' | 'tutor';
  medications: MedicationRecord[];
  evaluations: EvaluationRecord[];
  horarioInicialGlobal: number;
  onClose: () => void;
}> = ({ patient, mode, medications, evaluations, horarioInicialGlobal, onClose }) => {
  const [text, setText] = useState(() =>
    mode === 'vet'
      ? gerarBoletimVeterinarioTexto(patient, evaluations, medications, horarioInicialGlobal)
      : gerarBoletimTutorTexto(patient, evaluations, medications, horarioInicialGlobal)
  );
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">
              {mode === 'vet' ? 'Boletim Médico Veterinário' : 'Boletim para Tutor (WhatsApp)'}
            </h3>
            <p className="text-xs text-slate-500">
              {patient.nome} · Baia {patient.baia} (editável antes de copiar)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1">
          <textarea
            rows={20}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="w-full px-3.5 py-3 border border-slate-300 rounded-xl font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
          {mode === 'vet' && (
            <button
              type="button"
              onClick={() => baixarRelatorioPDF(text, patient.nome, 'boletim')}
              className="px-4 py-2 border border-slate-300 bg-white text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="h-4 w-4" />
              Baixar PDF
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="px-5 py-2 bg-emerald-600 text-white text-sm font-semibold rounded-lg hover:bg-emerald-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? 'Copiado!' : mode === 'tutor' ? 'Copiar para WhatsApp' : 'Copiar Boletim'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ===== 6. Outcome Modal (Alta / Óbito / Reabrir Relatório Histórico) ===== */
export const OutcomeModal: React.FC<{
  patient: PatientRecord;
  user: User;
  initialMode: 'alta' | 'obito' | 'view-archive';
  horarioInicialGlobal: number;
  onClose: () => void;
}> = ({ patient, user, initialMode, horarioInicialGlobal, onClose }) => {
  const [step, setStep] = useState<'confirm-obito' | 'report'>(
    initialMode === 'obito' ? 'confirm-obito' : 'report'
  );
  const [dataObito, setDataObito] = useState(() => formatarDataChave(new Date()));
  const [horaObito, setHoraObito] = useState(() => new Date().toTimeString().slice(0, 5));
  const [foiEutanasia, setFoiEutanasia] = useState(Boolean(patient.foiEutanasia));
  const [reportText, setReportText] = useState('');
  const [loading, setLoading] = useState(initialMode !== 'obito');
  const [savingOutcome, setSavingOutcome] = useState(false);
  const [copied, setCopied] = useState(false);

  const effectiveType: 'alta' | 'obito' =
    initialMode === 'view-archive'
      ? patient.status === 'obito'
        ? 'obito'
        : 'alta'
      : initialMode;

  const buildReport = async (obitoTimestamp?: string, eutanasiaFlag = false) => {
    setLoading(true);
    try {
      const full = await fetchPatientCompleteData(patient.id, user);
      if (effectiveType === 'alta') {
        setReportText(
          gerarRelatorioAltaTexto(
            patient,
            full.telefone,
            full.medications,
            full.evaluations,
            full.administrations,
            horarioInicialGlobal
          )
        );
      } else {
        const dtStr =
          obitoTimestamp || patient.dataDesfecho || new Date().toLocaleString('pt-BR');
        setReportText(
          gerarRelatorioObitoTexto(
            patient,
            full.telefone,
            full.medications,
            full.evaluations,
            dtStr,
            eutanasiaFlag,
            horarioInicialGlobal
          )
        );
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialMode !== 'obito') {
      buildReport();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleConfirmObito = async () => {
    const [ano, mes, dia] = dataObito.split('-');
    const dataHoraStr = `${dia}/${mes}/${ano}, ${horaObito}`;
    setStep('report');
    await buildReport(dataHoraStr, foiEutanasia);
  };

  const handleFinalizeArchive = async () => {
    if (initialMode === 'view-archive') {
      onClose();
      return;
    }
    setSavingOutcome(true);
    try {
      const [ano, mes, dia] = dataObito.split('-');
      const desfechoStr =
        effectiveType === 'obito'
          ? `${dia}/${mes}/${ano}, ${horaObito}`
          : new Date().toLocaleString('pt-BR');
      await finalizePatientOutcome(patient.id, effectiveType, desfechoStr, foiEutanasia);
      onClose();
    } finally {
      setSavingOutcome(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(reportText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        <div
          className={`px-6 py-5 text-white flex items-center justify-between ${
            effectiveType === 'obito' ? 'bg-slate-900' : 'bg-emerald-700'
          }`}
        >
          <div>
            <h3 className="text-xl font-bold">
              {effectiveType === 'obito'
                ? foiEutanasia
                  ? 'Relatório de Eutanásia'
                  : 'Relatório de Óbito'
                : 'Relatório de Alta'}
            </h3>
            <p className="text-white/80 text-xs mt-0.5">
              {patient.nome} · Baia {patient.baia}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/80 hover:text-white p-1 cursor-pointer"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        {step === 'confirm-obito' ? (
          <div className="p-6 space-y-5">
            <p className="text-sm text-slate-600">
              Confirme data e hora do óbito para gerar o relatório completo e arquivar a ficha do
              paciente no histórico.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Data</label>
                <input
                  type="date"
                  value={dataObito}
                  onChange={(e) => setDataObito(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Hora</label>
                <input
                  type="time"
                  value={horaObito}
                  onChange={(e) => setHoraObito(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                />
              </div>
            </div>
            <label className="flex items-center gap-2.5 p-3.5 bg-slate-50 border border-slate-200 rounded-xl cursor-pointer">
              <input
                type="checkbox"
                checked={foiEutanasia}
                onChange={(e) => setFoiEutanasia(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              <span className="text-sm font-medium text-slate-800">
                Foi realizada eutanásia humanitária
              </span>
            </label>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmObito}
                className="px-5 py-2 bg-slate-900 text-white rounded-lg text-sm font-semibold hover:bg-slate-800 cursor-pointer"
              >
                Gerar Relatório de Óbito
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="p-6 overflow-y-auto flex-1">
              {loading ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  Compilando avaliações, medicações e administrações...
                </div>
              ) : (
                <textarea
                  rows={24}
                  value={reportText}
                  onChange={(e) => setReportText(e.target.value)}
                  className="w-full px-3.5 py-3 border border-slate-300 rounded-xl font-mono text-xs leading-relaxed"
                />
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              {initialMode !== 'view-archive' ? (
                <button
                  type="button"
                  disabled={savingOutcome || loading}
                  onClick={handleFinalizeArchive}
                  className="px-5 py-2 bg-rose-600 text-white text-sm font-semibold rounded-lg hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                >
                  {savingOutcome
                    ? 'Arquivando...'
                    : effectiveType === 'alta'
                      ? 'Confirmar Alta e Arquivar'
                      : 'Confirmar Óbito e Arquivar'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 border border-slate-300 bg-white text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  Fechar
                </button>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => baixarRelatorioPDF(reportText, patient.nome, effectiveType)}
                  className="px-4 py-2 bg-sky-600 text-white text-sm font-semibold rounded-lg hover:bg-sky-700 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  Baixar PDF
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleCopy}
                  className="px-4 py-2 bg-emerald-600 text-white text-sm font-semibold rounded-lg hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied ? 'Copiado!' : 'Copiar Texto'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
