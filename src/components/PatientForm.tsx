import React, { useState } from 'react';
import { AlertTriangle, Plus, X } from 'lucide-react';
import { NIVEIS_ASSISTENCIA, SINTOMAS_PADRAO, VETERINARIOS_HVA } from '../constants/clinical';
import { FIELD_LIMITS, type CareLevel, type SpeciesType } from '../types/vet';
import type { CreatePatientInput } from '../services/firestoreService';

interface PatientFormProps {
  onSubmit: (data: CreatePatientInput) => Promise<void>;
  onCancel: () => void;
}

export const PatientForm: React.FC<PatientFormProps> = ({ onSubmit, onCancel }) => {
  const [nome, setNome] = useState('');
  const [especie, setEspecie] = useState<SpeciesType | ''>('');
  const [raca, setRaca] = useState('');
  const [idade, setIdade] = useState('');
  const [peso, setPeso] = useState('');
  const [sexo, setSexo] = useState('');
  const [indocil, setIndocil] = useState(false);

  const [tutorNome, setTutorNome] = useState('');
  const [telefone, setTelefone] = useState('');

  const [veterinario, setVeterinario] = useState('');
  const [baia, setBaia] = useState('');
  const [nivelAssistencia, setNivelAssistencia] = useState<CareLevel | null>(null);
  const [diagnostico, setDiagnostico] = useState('');

  const [temPertences, setTemPertences] = useState(false);
  const [pertences, setPertences] = useState('');

  const [sintomas, setSintomas] = useState<string[]>([]);
  const [outroSintoma, setOutroSintoma] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const toggleSintoma = (s: string) => {
    setSintomas((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  const addOutroSintoma = () => {
    const clean = outroSintoma.trim().slice(0, FIELD_LIMITS.sintomaItemMax);
    if (!clean) return;
    if (sintomas.includes(clean)) {
      setOutroSintoma('');
      return;
    }
    if (sintomas.length >= FIELD_LIMITS.sintomasMaxCount) {
      setErrorMsg(`Máximo de ${FIELD_LIMITS.sintomasMaxCount} sintomas permitido.`);
      return;
    }
    setSintomas((prev) => [...prev, clean]);
    setOutroSintoma('');
  };

  const handleReset = () => {
    setNome('');
    setEspecie('');
    setRaca('');
    setIdade('');
    setPeso('');
    setSexo('');
    setIndocil(false);
    setTutorNome('');
    setTelefone('');
    setVeterinario('');
    setBaia('');
    setNivelAssistencia(null);
    setDiagnostico('');
    setTemPertences(false);
    setPertences('');
    setSintomas([]);
    setOutroSintoma('');
    setErrorMsg('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!especie) {
      setErrorMsg('Selecione a espécie do paciente.');
      return;
    }
    if (!nivelAssistencia) {
      setErrorMsg('Selecione o Nível de Assistência (1 a 4).');
      return;
    }
    const pesoNum = parseFloat(peso);
    if (Number.isNaN(pesoNum) || pesoNum <= 0) {
      setErrorMsg('Informe um peso válido em kg.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        nome,
        especie,
        raca,
        idade,
        peso: pesoNum,
        sexo,
        indocil,
        tutorNome,
        telefone,
        veterinario,
        baia,
        nivelAssistencia,
        diagnostico,
        pertences: temPertences ? pertences : '',
        sintomasIniciais: sintomas,
      });
      handleReset();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao cadastrar internação.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 max-w-4xl mx-auto">
      <div className="flex items-center justify-between border-b border-slate-200 pb-4 mb-6">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Ficha de Entrada</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Cadastro de novo paciente na internação do HVA
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 text-sm text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
        >
          Voltar à lista
        </button>
      </div>

      {errorMsg && (
        <div className="mb-6 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-8">
        {/* Dados do Paciente */}
        <section className="space-y-4 border-b border-slate-200 pb-6">
          <h3 className="text-base font-semibold text-slate-900">Dados do Paciente</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Nome do Paciente *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.nomeMax}
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Espécie *</label>
              <select
                required
                value={especie}
                onChange={(e) => setEspecie(e.target.value as SpeciesType)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 bg-white"
              >
                <option value="">Selecione...</option>
                <option value="Canina">Canina</option>
                <option value="Felina">Felina</option>
                <option value="Silvestres">Silvestres</option>
                <option value="Outras">Outras</option>
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Raça</label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.racaMax}
                value={raca}
                onChange={(e) => setRaca(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Idade</label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.idadeMax}
                placeholder="Ex: 5 anos"
                value={idade}
                onChange={(e) => setIdade(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Peso (kg) *</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                max="2000"
                required
                value={peso}
                onChange={(e) => setPeso(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Sexo</label>
              <select
                value={sexo}
                onChange={(e) => setSexo(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
              >
                <option value="">Selecione...</option>
                <option value="Macho">Macho</option>
                <option value="Fêmea">Fêmea</option>
                <option value="Macho Castrado">Macho Castrado</option>
                <option value="Fêmea Castrada">Fêmea Castrada</option>
              </select>
            </div>
          </div>

          <label className="inline-flex items-center gap-2.5 pt-2 cursor-pointer">
            <input
              type="checkbox"
              checked={indocil}
              onChange={(e) => setIndocil(e.target.checked)}
              className="h-4 w-4 text-rose-600 rounded border-slate-300 focus:ring-rose-500"
            />
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-rose-700">
              <AlertTriangle className="h-4 w-4" />
              Paciente Indócil (manejo com cautela)
            </span>
          </label>
        </section>

        {/* Dados do Tutor */}
        <section className="space-y-4 border-b border-slate-200 pb-6">
          <h3 className="text-base font-semibold text-slate-900">Dados do Tutor</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Nome do Tutor *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.tutorNomeMax}
                value={tutorNome}
                onChange={(e) => setTutorNome(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Telefone *</label>
              <input
                type="tel"
                required
                maxLength={FIELD_LIMITS.telefoneMax}
                placeholder="(00) 00000-0000"
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>
        </section>

        {/* Dados da Internação */}
        <section className="space-y-4 border-b border-slate-200 pb-6">
          <h3 className="text-base font-semibold text-slate-900">Dados da Internação</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Veterinário Responsável *
              </label>
              <input
                type="text"
                list="lista-veterinarios-hva"
                required
                maxLength={FIELD_LIMITS.veterinarioMax}
                placeholder="Digite ou selecione o veterinário"
                value={veterinario}
                onChange={(e) => setVeterinario(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <datalist id="lista-veterinarios-hva">
                {VETERINARIOS_HVA.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Número da Baia *
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.baiaMax}
                value={baia}
                onChange={(e) => setBaia(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="pt-2">
            <label className="block text-sm font-medium text-slate-700 mb-2">
              Nível de Assistência *
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {([1, 2, 3, 4] as CareLevel[]).map((lvl) => {
                const info = NIVEIS_ASSISTENCIA[lvl];
                const selected = nivelAssistencia === lvl;
                return (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setNivelAssistencia(lvl)}
                    className={`flex items-center justify-center gap-2.5 px-3 py-3 border rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                      selected
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/20'
                        : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <span className={`nivel-bolinha ${info.dotClass} w-5 h-5`} />
                    <div className="text-left">
                      <div className="leading-tight">{info.label}</div>
                      <div className="text-[11px] font-normal text-slate-500 leading-tight">
                        {info.shortLabel}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Diagnóstico Provável
            </label>
            <textarea
              rows={3}
              maxLength={FIELD_LIMITS.diagnosticoMax}
              value={diagnostico}
              onChange={(e) => setDiagnostico(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </section>

        {/* Pertences Pessoais */}
        <section className="space-y-3 border-b border-slate-200 pb-6">
          <h3 className="text-base font-semibold text-slate-900">Pertences Pessoais</h3>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={temPertences}
              onChange={(e) => {
                setTemPertences(e.target.checked);
                if (!e.target.checked) setPertences('');
              }}
              className="h-4 w-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
            />
            <span className="text-sm font-medium text-slate-700">
              Paciente possui pertences pessoais
            </span>
          </label>
          {temPertences && (
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Descrição dos Pertences
              </label>
              <textarea
                rows={2}
                maxLength={FIELD_LIMITS.pertencesMax}
                placeholder="Ex: Coleira vermelha, cobertor azul, brinquedo de pelúcia"
                value={pertences}
                onChange={(e) => setPertences(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          )}
        </section>

        {/* Sintomas */}
        <section className="space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Sintomas Apresentados na Internação
            </h3>
            <p className="text-sm text-slate-500 mt-0.5">
              Selecione os sintomas iniciais para acompanhar a evolução nos turnos
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
            {SINTOMAS_PADRAO.map((s) => {
              const active = sintomas.includes(s);
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => toggleSintoma(s)}
                  className={`px-3 py-2.5 border rounded-lg text-left text-sm transition-colors cursor-pointer ${
                    active
                      ? 'bg-emerald-50 border-emerald-600 text-emerald-950 font-medium'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  {s}
                </button>
              );
            })}
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Outro sintoma (especificar)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={FIELD_LIMITS.sintomaItemMax}
                placeholder="Digite o sintoma"
                value={outroSintoma}
                onChange={(e) => setOutroSintoma(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addOutroSintoma();
                  }
                }}
                className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="button"
                onClick={addOutroSintoma}
                className="px-4 py-2 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Adicionar
              </button>
            </div>
          </div>

          {sintomas.length > 0 && (
            <div className="pt-2">
              <p className="text-xs font-medium text-slate-500 mb-2">
                Sintomas selecionados ({sintomas.length}):
              </p>
              <div className="flex flex-wrap gap-2">
                {sintomas.map((s) => (
                  <span
                    key={s}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-900"
                  >
                    {s}
                    <button
                      type="button"
                      onClick={() => toggleSintoma(s)}
                      className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
                      aria-label={`Remover ${s}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
          <button
            type="button"
            onClick={handleReset}
            className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Limpar
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 bg-emerald-600 text-white rounded-lg text-sm font-semibold hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {submitting ? 'Salvando...' : 'Cadastrar Internação'}
          </button>
        </div>
      </form>
    </div>
  );
};
