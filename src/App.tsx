import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  AlertTriangle,
  Archive,
  ChevronDown,
  Database,
  Edit3,
  FileText,
  LogOut,
  Package,
  Search,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { DataManagementModal } from './components/DataManagementModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HighCostMedicationsModal } from './components/HighCostMedicationsModal';
import { MedicationMap } from './components/MedicationMap';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PatientForm } from './components/PatientForm';
import { PWAInstallButton } from './components/PWAInstallButton';
import {
  BoletimModal,
  CareLevelModal,
  EditPatientModal,
  MedicationsModal,
  OutcomeModal,
  ParametersModal,
} from './components/PatientModals';
import { NIVEIS_ASSISTENCIA } from './constants/clinical';
import { auth, testFirestoreConnection } from './firebase/config';
import {
  createPatientRecord,
  ensureUserProfile,
  subscribeAdministrationsByDay,
  subscribeEvaluations,
  subscribeHospitalSettings,
  subscribeMedications,
  subscribePatients,
} from './services/firestoreService';
import type {
  AdministrationRecord,
  CareLevel,
  EvaluationRecord,
  HospitalSettingsRecord,
  MedicationRecord,
  PatientRecord,
} from './types/vet';
import { calcularHorariosMedicacao, formatarDataChave } from './utils/clinicalReports';

type ActiveTab = 'pacientes' | 'novo' | 'medicacoes' | 'historico';

type ModalState =
  | { type: 'nivel'; patient: PatientRecord }
  | { type: 'editar'; patient: PatientRecord }
  | { type: 'medicacoes'; patient: PatientRecord }
  | { type: 'parametros'; patient: PatientRecord }
  | { type: 'boletim'; patient: PatientRecord; mode: 'vet' | 'tutor' }
  | { type: 'outcome'; patient: PatientRecord; mode: 'alta' | 'obito' | 'view-archive' }
  | { type: 'dados' }
  | { type: 'alto-custo' }
  | null;

function ClinicalWorkspace() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('pacientes');
  const [settings, setSettings] = useState<HospitalSettingsRecord | null>(null);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [loadingPatients, setLoadingPatients] = useState(true);

  const [medsByPatient, setMedsByPatient] = useState<Record<string, MedicationRecord[]>>({});
  const [evalsByPatient, setEvalsByPatient] = useState<Record<string, EvaluationRecord[]>>({});
  const [todayAdmins, setTodayAdmins] = useState<AdministrationRecord[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterLevel, setFilterLevel] = useState<CareLevel | 'all'>('all');
  const [sortBy, setSortBy] = useState<'prioridade' | 'baia' | 'nome'>('prioridade');
  const [openBoletimMenuId, setOpenBoletimMenuId] = useState<string | null>(null);

  const [modal, setModal] = useState<ModalState>(null);

  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        await ensureUserProfile(nextUser);
      } else {
        setPatients([]);
        setSettings(null);
        setMedsByPatient({});
        setEvalsByPatient({});
        setLoadingPatients(false);
      }
    });
    return () => unsub();
  }, []);

  // Top-level subscriptions: settings, patients, today's administrations
  useEffect(() => {
    if (!user) return;
    setLoadingPatients(true);
    const unsubSettings = subscribeHospitalSettings(user, setSettings);
    const unsubPatients = subscribePatients(user, (list) => {
      setPatients(list);
      setLoadingPatients(false);
    });
    const todayKey = formatarDataChave(new Date());
    const unsubAdmins = subscribeAdministrationsByDay(todayKey, user, setTodayAdmins);

    return () => {
      unsubSettings();
      unsubPatients();
      unsubAdmins();
    };
  }, [user]);

  const activePatients = useMemo(
    () => patients.filter((p) => p.status === 'internado'),
    [patients]
  );

  const archivedPatients = useMemo(
    () => patients.filter((p) => p.status === 'alta' || p.status === 'obito'),
    [patients]
  );

  // Subscribe to medications & evaluations for all active patients
  const activeIdsKey = useMemo(
    () =>
      activePatients
        .map((p) => p.id)
        .sort()
        .join(','),
    [activePatients]
  );

  useEffect(() => {
    if (!user || !activeIdsKey) return;
    const ids = activeIdsKey.split(',').filter(Boolean);
    const unsubs: (() => void)[] = [];

    ids.forEach((pid) => {
      unsubs.push(
        subscribeMedications(pid, user, (meds) => {
          setMedsByPatient((prev) => ({ ...prev, [pid]: meds }));
        })
      );
      unsubs.push(
        subscribeEvaluations(pid, user, (evals) => {
          setEvalsByPatient((prev) => ({ ...prev, [pid]: evals }));
        })
      );
    });

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [user, activeIdsKey]);

  // Close boletim dropdown on outside click
  useEffect(() => {
    if (!openBoletimMenuId) return;
    const handler = () => setOpenBoletimMenuId(null);
    window.addEventListener('click', handler);
    return () => window.removeEventListener('click', handler);
  }, [openBoletimMenuId]);

  const horarioInicialGlobal = settings?.horarioInicialMedicacoes ?? 9;

  // KPI metrics
  const kpis = useMemo(() => {
    const criticos = activePatients.filter(
      (p) => p.nivelAssistencia === 3 || p.nivelAssistencia === 4
    ).length;
    const indoceis = activePatients.filter((p) => p.indocil).length;
    const currentHour = new Date().getHours();
    const appliedSet = new Set(
      todayAdmins
        .filter((a) => a.applied && a.hora === currentHour)
        .map((a) => `${a.patientId}_${a.medId}`)
    );

    let pendingCurrentHour = 0;
    activePatients.forEach((p) => {
      const meds = (medsByPatient[p.id] || []).filter((m) => m.status === 'ativa');
      meds.forEach((m) => {
        const hs = calcularHorariosMedicacao(m, horarioInicialGlobal);
        if (hs.includes(currentHour) && !appliedSet.has(`${p.id}_${m.id}`)) {
          pendingCurrentHour++;
        }
      });
    });

    return {
      totalAtivos: activePatients.length,
      criticos,
      indoceis,
      pendingCurrentHour,
      currentHour,
    };
  }, [activePatients, medsByPatient, todayAdmins, horarioInicialGlobal]);

  const filteredActivePatients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activePatients
      .filter((p) => {
        if (filterLevel !== 'all' && p.nivelAssistencia !== filterLevel) return false;
        if (!q) return true;
        return (
          p.nome.toLowerCase().includes(q) ||
          p.tutorNome.toLowerCase().includes(q) ||
          p.baia.toLowerCase().includes(q) ||
          p.veterinario.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'prioridade') {
          if (b.nivelAssistencia !== a.nivelAssistencia) {
            return b.nivelAssistencia - a.nivelAssistencia;
          }
          return a.baia.localeCompare(b.baia, 'pt-BR', { numeric: true });
        }
        if (sortBy === 'baia') {
          return a.baia.localeCompare(b.baia, 'pt-BR', { numeric: true });
        }
        return a.nome.localeCompare(b.nome, 'pt-BR');
      });
  }, [activePatients, searchQuery, filterLevel, sortBy]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">Carregando sistema de internação...</div>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen />;
  }

  const teamUids = settings?.authorizedUids || [user.uid];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Three-Zone Top Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => setActiveTab('pacientes')}
            className="inline-flex items-center gap-2.5 text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <img
              src="/pwa-192x192.png"
              alt="Internação Vet HVA"
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-lg border border-slate-200 object-cover shrink-0"
            />
            <span>Internação Vet HVA</span>
          </button>

          <nav
            className="flex items-center gap-4 sm:gap-6 overflow-x-auto no-scrollbar"
            aria-label="Navegação principal"
          >
            {(
              [
                { id: 'pacientes', label: 'Pacientes' },
                { id: 'novo', label: 'Nova Internação' },
                { id: 'medicacoes', label: 'Mapa de Medicações' },
                { id: 'historico', label: 'Histórico' },
              ] as { id: ActiveTab; label: string }[]
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-emerald-600 text-emerald-700'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setModal({ type: 'dados' })}
              className="px-3.5 py-2 bg-emerald-600 text-white text-xs font-semibold rounded-lg hover:bg-emerald-700 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Database className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Gerenciar Dados</span>
              <span className="sm:hidden">Dados</span>
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              title={`Sair (${user.email || ''})`}
              className="p-2 border border-slate-200 bg-white hover:bg-slate-100 rounded-lg text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Pacientes Internados */}
        {activeTab === 'pacientes' && (
          <>
            {/* 4-column KPI Strip */}
            <section
              aria-label="Resumo da internação"
              className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200"
            >
              <div className="p-4 sm:p-5">
                <div className="text-xs font-medium text-slate-500">Pacientes Internados</div>
                <div className="text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
                  {kpis.totalAtivos}
                </div>
              </div>
              <div className="p-4 sm:p-5">
                <div className="text-xs font-medium text-slate-500">
                  Assistência Nível 3 e 4
                </div>
                <div className="text-2xl font-bold text-rose-700 mt-1 font-mono tabular-nums">
                  {kpis.criticos}
                </div>
              </div>
              <div className="p-4 sm:p-5">
                <div className="text-xs font-medium text-slate-500">Pacientes Indóceis</div>
                <div className="text-2xl font-bold text-amber-700 mt-1 font-mono tabular-nums">
                  {kpis.indoceis}
                </div>
              </div>
              <div className="p-4 sm:p-5">
                <div className="text-xs font-medium text-slate-500">
                  Doses Pendentes ({String(kpis.currentHour).padStart(2, '0')}h)
                </div>
                <div className="text-2xl font-bold text-emerald-700 mt-1 font-mono tabular-nums">
                  {kpis.pendingCurrentHour}
                </div>
              </div>
            </section>

            {/* Filter & Search Toolbar */}
            <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Buscar por paciente, tutor, baia ou veterinário..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setFilterLevel('all')}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      filterLevel === 'all'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Todos
                  </button>
                  {([1, 2, 3, 4] as CareLevel[]).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setFilterLevel(lvl)}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                        filterLevel === lvl
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span
                        className={`nivel-bolinha ${NIVEIS_ASSISTENCIA[lvl].dotClass} w-2.5 h-2.5`}
                      />
                      <span>Nível {lvl}</span>
                    </button>
                  ))}
                </div>

                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                  className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700"
                >
                  <option value="prioridade">Ordenar: Maior Nível</option>
                  <option value="baia">Ordenar: Baia</option>
                  <option value="nome">Ordenar: Nome</option>
                </select>
              </div>
            </section>

            {/* Patient Cards Grid */}
            {loadingPatients ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-64 bg-white border border-slate-200 rounded-xl p-5 animate-pulse"
                  />
                ))}
              </div>
            ) : filteredActivePatients.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl py-14 px-6 text-center">
                <h3 className="text-base font-semibold text-slate-900">
                  {activePatients.length === 0
                    ? 'Nenhum paciente internado no momento'
                    : 'Nenhum paciente corresponde aos filtros aplicados'}
                </h3>
                <p className="text-sm text-slate-500 mt-1">
                  {activePatients.length === 0
                    ? 'Cadastre uma nova internação ou importe um backup JSON em Gerenciar Dados.'
                    : 'Limpe a busca ou altere o filtro de nível de assistência.'}
                </p>
                {activePatients.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('novo')}
                    className="mt-4 px-4 py-2 bg-emerald-600 text-white text-sm font-semibold rounded-lg hover:bg-emerald-700 cursor-pointer"
                  >
                    Nova Internação
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredActivePatients.map((p) => {
                  const lvlInfo = NIVEIS_ASSISTENCIA[p.nivelAssistencia];
                  const patMeds = (medsByPatient[p.id] || []).filter(
                    (m) => m.status === 'ativa'
                  );
                  const patEvals = evalsByPatient[p.id] || [];
                  const lastEval = patEvals[patEvals.length - 1];

                  return (
                    <article
                      key={p.id}
                      className={`bg-white border rounded-xl p-5 flex flex-col justify-between gap-4 ${
                        p.indocil ? 'border-rose-300' : 'border-slate-200'
                      }`}
                    >
                      <div className="space-y-3">
                        {/* Header row: Care Level + Baia + Edit */}
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setModal({ type: 'nivel', patient: p })}
                            title="Alterar nível de assistência"
                            className="inline-flex items-center gap-2 px-2.5 py-1 border border-slate-200 rounded-lg bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <span className={`nivel-bolinha ${lvlInfo.dotClass} w-3.5 h-3.5`} />
                            <span>
                              {lvlInfo.label} · {lvlInfo.shortLabel}
                            </span>
                          </button>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-xs font-mono tabular-nums font-semibold text-slate-700">
                              Baia {p.baia}
                            </span>
                            <button
                              type="button"
                              onClick={() => setModal({ type: 'editar', patient: p })}
                              title="Editar dados do paciente"
                              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        {/* Title + Indócil alert + unboxed metadata */}
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-lg font-bold text-slate-900 truncate">{p.nome}</h3>
                            {p.indocil && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 whitespace-nowrap shrink-0">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                Indócil
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5 font-mono tabular-nums">
                            <span className="font-sans">{p.especie}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans">{p.raca || '-'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{p.peso} kg</span>
                            {p.idade && p.idade !== '-' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-sans">{p.idade}</span>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Clinical summary lines */}
                        <div className="space-y-1 text-xs text-slate-600 pt-1 border-t border-slate-100">
                          <div>
                            <span className="font-medium text-slate-800">Tutor:</span> {p.tutorNome}
                          </div>
                          <div className="truncate">
                            <span className="font-medium text-slate-800">Veterinário:</span>{' '}
                            {p.veterinario}
                          </div>
                          <div className="line-clamp-2">
                            <span className="font-medium text-slate-800">Diagnóstico:</span>{' '}
                            {p.diagnostico}
                          </div>
                          <div className="text-slate-500 font-mono tabular-nums pt-0.5">
                            {patMeds.length} medicação(ões) ativa(s) · {patEvals.length} avaliação(ões)
                            {lastEval?.temp ? ` · T° ${lastEval.temp}°C` : ''}
                          </div>
                        </div>

                        {p.pertences && (
                          <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                            <Package className="h-3.5 w-3.5 text-amber-700 mt-0.5 shrink-0" />
                            <span>
                              <strong className="font-semibold">Pertences:</strong> {p.pertences}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Card Actions */}
                      <div className="pt-3 border-t border-slate-200 space-y-2">
                        <div className="grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() => setModal({ type: 'medicacoes', patient: p })}
                            className="px-2.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            Medicações
                          </button>
                          <button
                            type="button"
                            onClick={() => setModal({ type: 'parametros', patient: p })}
                            className="px-2.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            Parâmetros
                          </button>
                          <div className="relative">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenBoletimMenuId((cur) => (cur === p.id ? null : p.id));
                              }}
                              className="w-full px-2.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              Boletim
                              <ChevronDown className="h-3.5 w-3.5" />
                            </button>
                            {openBoletimMenuId === p.id && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute bottom-full mb-1 right-0 w-48 bg-white border border-slate-200 rounded-xl shadow-lg z-20 overflow-hidden"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenBoletimMenuId(null);
                                    setModal({ type: 'boletim', patient: p, mode: 'vet' });
                                  }}
                                  className="w-full text-left px-3.5 py-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
                                >
                                  Boletim Veterinário
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenBoletimMenuId(null);
                                    setModal({ type: 'boletim', patient: p, mode: 'tutor' });
                                  }}
                                  className="w-full text-left px-3.5 py-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50 border-t border-slate-100 cursor-pointer"
                                >
                                  Boletim Tutor (WhatsApp)
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setModal({ type: 'outcome', patient: p, mode: 'alta' })}
                            className="px-3 py-1.5 border border-emerald-200 bg-emerald-50/50 hover:bg-emerald-100 text-emerald-800 rounded-lg text-xs font-semibold cursor-pointer"
                          >
                            Alta
                          </button>
                          <button
                            type="button"
                            onClick={() => setModal({ type: 'outcome', patient: p, mode: 'obito' })}
                            className="px-3 py-1.5 border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                          >
                            Óbito
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* Nova Internação */}
        {activeTab === 'novo' && (
          <PatientForm
            onCancel={() => setActiveTab('pacientes')}
            onSubmit={async (input) => {
              await createPatientRecord(user, teamUids, input);
              setActiveTab('pacientes');
            }}
          />
        )}

        {/* Mapa de Medicações */}
        {activeTab === 'medicacoes' && (
          <MedicationMap
            user={user}
            settings={settings}
            patients={patients}
            medsByPatient={medsByPatient}
            evalsByPatient={evalsByPatient}
          />
        )}

        {/* Histórico de Altas e Óbitos */}
        {activeTab === 'historico' && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-xl font-semibold text-slate-900">
                  Histórico de Altas e Óbitos
                </h2>
                <p className="text-sm text-slate-500 mt-0.5">
                  Arquivo clínico preservado no Firestore para reimpressão de relatórios e PDFs
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {archivedPatients.length} registro(s)
              </span>
            </div>

            {archivedPatients.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-500">
                <Archive className="h-8 w-8 text-slate-300 mx-auto mb-2" />
                Nenhum paciente arquivado ainda.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                {archivedPatients.map((p) => (
                  <div
                    key={p.id}
                    className="p-4 bg-white hover:bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{p.nome}</span>
                        <span className="text-slate-400">·</span>
                        <span
                          className={`text-xs font-semibold ${
                            p.status === 'alta' ? 'text-emerald-700' : 'text-slate-700'
                          }`}
                        >
                          {p.status === 'alta'
                            ? 'Alta'
                            : p.foiEutanasia
                              ? 'Eutanásia'
                              : 'Óbito'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                        <span className="font-sans">
                          {p.especie} · Tutor: {p.tutorNome} · Vet: {p.veterinario}
                        </span>{' '}
                        · Desfecho: {p.dataDesfecho || '-'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setModal({ type: 'outcome', patient: p, mode: 'view-archive' })
                      }
                      className="px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-100 rounded-lg text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Ver Relatório / PDF
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Active Modals */}
      {modal?.type === 'nivel' && (
        <CareLevelModal patient={modal.patient} onClose={() => setModal(null)} />
      )}
      {modal?.type === 'editar' && (
        <EditPatientModal patient={modal.patient} onClose={() => setModal(null)} />
      )}
      {modal?.type === 'medicacoes' && (
        <MedicationsModal
          patient={modal.patient}
          user={user}
          medications={medsByPatient[modal.patient.id] || []}
          horarioInicialGlobal={horarioInicialGlobal}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'parametros' && (
        <ParametersModal
          patient={modal.patient}
          user={user}
          evaluations={evalsByPatient[modal.patient.id] || []}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'boletim' && (
        <BoletimModal
          patient={modal.patient}
          mode={modal.mode}
          medications={medsByPatient[modal.patient.id] || []}
          evaluations={evalsByPatient[modal.patient.id] || []}
          horarioInicialGlobal={horarioInicialGlobal}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'outcome' && (
        <OutcomeModal
          patient={modal.patient}
          user={user}
          initialMode={modal.mode}
          horarioInicialGlobal={horarioInicialGlobal}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'dados' && (
        <DataManagementModal
          user={user}
          settings={settings}
          activePatients={activePatients}
          allPatients={patients}
          medsByPatient={medsByPatient}
          evalsByPatient={evalsByPatient}
          onOpenHighCost={() => setModal({ type: 'alto-custo' })}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'alto-custo' && (
        <HighCostMedicationsModal
          user={user}
          settings={settings}
          allPatients={patients}
          medsByPatient={medsByPatient}
          onClose={() => setModal(null)}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ClinicalWorkspace />
    </ErrorBoundary>
  );
}
