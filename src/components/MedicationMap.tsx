import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Bell,
  BellOff,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Droplets,
  Volume2,
  X,
} from 'lucide-react';
import type {
  AdministrationRecord,
  EvaluationRecord,
  HospitalSettingsRecord,
  MedicationRecord,
  PatientRecord,
} from '../types/vet';
import {
  setAdministrationApplied,
  subscribeAdministrationsByDay,
  updateHospitalSettingsSchedule,
} from '../services/firestoreService';
import {
  calcularHorariosMedicacao,
  extrairDiaKeyAvaliacao,
  extrairHoraAvaliacao,
  formatarDataChave,
  tocarAlarmeSonoro,
} from '../utils/clinicalReports';

interface MedicationMapProps {
  user: User;
  settings: HospitalSettingsRecord | null;
  patients: PatientRecord[];
  medsByPatient: Record<string, MedicationRecord[]>;
  evalsByPatient: Record<string, EvaluationRecord[]>;
}

interface ScheduledDose {
  patient: PatientRecord;
  med: MedicationRecord;
}

export const MedicationMap: React.FC<MedicationMapProps> = ({
  user,
  settings,
  patients,
  medsByPatient,
  evalsByPatient,
}) => {
  const [viewedDate, setViewedDate] = useState<Date>(() => new Date());
  const [administrations, setAdministrations] = useState<AdministrationRecord[]>([]);
  const [clockText, setClockText] = useState(() => new Date().toLocaleTimeString('pt-BR'));
  const [currentHour, setCurrentHour] = useState(() => new Date().getHours());
  const [onlyPending, setOnlyPending] = useState(false);
  const [selectedHourModal, setSelectedHourModal] = useState<{
    hora: number;
    items: ScheduledDose[];
  } | null>(null);

  const soundedHoursRef = useRef<Set<string>>(new Set());

  const horarioInicial = settings?.horarioInicialMedicacoes ?? 9;
  const alarmesAtivos = settings?.alarmesAtivos ?? true;

  const viewedDayKey = formatarDataChave(viewedDate);
  const todayDayKey = formatarDataChave(new Date());
  const isToday = viewedDayKey === todayDayKey;
  const isFuture = viewedDayKey > todayDayKey;

  useEffect(() => {
    const unsub = subscribeAdministrationsByDay(viewedDayKey, user, setAdministrations);
    return () => unsub();
  }, [viewedDayKey, user]);

  const appliedMap = useMemo(() => {
    const map = new Map<string, AdministrationRecord>();
    administrations.forEach((adm) => {
      if (adm.applied) {
        map.set(`${adm.patientId}_${adm.medId}_${adm.hora}`, adm);
      }
    });
    return map;
  }, [administrations]);

  const activePatientsWithMeds = useMemo(() => {
    return patients
      .filter((p) => p.status === 'internado')
      .map((p) => ({
        patient: p,
        activeMeds: (medsByPatient[p.id] || []).filter((m) => m.status === 'ativa'),
      }))
      .filter((entry) => entry.activeMeds.length > 0);
  }, [patients, medsByPatient]);

  const hoursOrder = useMemo(() => {
    return Array.from({ length: 24 }, (_, i) => (horarioInicial + i) % 24);
  }, [horarioInicial]);

  // Live clock & hourly alarm check
  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      setClockText(now.toLocaleTimeString('pt-BR'));
      const h = now.getHours();
      const m = now.getMinutes();
      setCurrentHour(h);

      if (alarmesAtivos && m === 0) {
        const key = `${formatarDataChave(now)}_${h}`;
        if (!soundedHoursRef.current.has(key)) {
          soundedHoursRef.current.add(key);
          const dueNow: ScheduledDose[] = [];
          activePatientsWithMeds.forEach(({ patient, activeMeds }) => {
            activeMeds.forEach((med) => {
              const hs = calcularHorariosMedicacao(med, horarioInicial);
              if (hs.includes(h)) {
                dueNow.push({ patient, med });
              }
            });
          });
          if (dueNow.length > 0) {
            tocarAlarmeSonoro();
            setSelectedHourModal({ hora: h, items: dueNow });
          }
        }
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [alarmesAtivos, activePatientsWithMeds, horarioInicial]);

  const navigateDay = (delta: number) => {
    setViewedDate((prev) => {
      const next = new Date(prev);
      next.setDate(next.getDate() + delta);
      return next;
    });
  };

  const handleHourChange = async (newHour: number) => {
    if (!settings) return;
    await updateHospitalSettingsSchedule(settings.id, newHour, alarmesAtivos);
  };

  const handleToggleAlarm = async () => {
    if (!settings) return;
    await updateHospitalSettingsSchedule(settings.id, horarioInicial, !alarmesAtivos);
  };

  const handleToggleApplied = async (
    patient: PatientRecord,
    med: MedicationRecord,
    hora: number,
    nextApplied: boolean
  ) => {
    if (!isToday) return;
    await setAdministrationApplied(patient, med, viewedDayKey, hora, nextApplied, user);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
      {/* Header & Day Navigation */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            Mapa de Medicações e Horários
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            {viewedDate.toLocaleDateString('pt-BR', {
              weekday: 'long',
              day: '2-digit',
              month: 'long',
              year: 'numeric',
            })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigateDay(-1)}
            className="px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg text-sm font-medium text-slate-700 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
            Dia Anterior
          </button>

          <button
            type="button"
            onClick={() => setViewedDate(new Date())}
            className={`px-3.5 py-2 rounded-lg text-sm font-semibold font-mono tabular-nums whitespace-nowrap shrink-0 cursor-pointer ${
              isToday
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {viewedDate.toLocaleDateString('pt-BR')} {isToday ? '(Hoje)' : ''}
          </button>

          <button
            type="button"
            disabled={isToday || isFuture}
            onClick={() => navigateDay(1)}
            className="px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg text-sm font-medium text-slate-700 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Próximo Dia
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-700 whitespace-nowrap">
              Início da grade:
            </label>
            <select
              value={horarioInicial}
              onChange={(e) => handleHourChange(parseInt(e.target.value, 10))}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm font-mono tabular-nums bg-white"
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, '0')}:00
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setOnlyPending((prev) => !prev)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              onlyPending
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
            }`}
          >
            {onlyPending ? 'Mostrando só com pendentes' : 'Filtrar pendentes'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-700 bg-white border border-slate-200 px-3 py-1.5 rounded-lg">
            <Clock className="h-3.5 w-3.5 text-slate-500" />
            <span>{clockText}</span>
          </div>

          <button
            type="button"
            onClick={tocarAlarmeSonoro}
            className="px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-100 rounded-lg text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Volume2 className="h-3.5 w-3.5" />
            Testar som
          </button>

          <button
            type="button"
            onClick={handleToggleAlarm}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              alarmesAtivos
                ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
            }`}
          >
            {alarmesAtivos ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
            {alarmesAtivos ? 'Alarmes Ativos' : 'Alarmes Desligados'}
          </button>
        </div>
      </div>

      {!isToday && (
        <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-900">
          Modo histórico somente leitura ({viewedDate.toLocaleDateString('pt-BR')}). As marcações
          realizadas neste dia permanecem registradas em azul.
        </div>
      )}

      {activePatientsWithMeds.length === 0 ? (
        <div className="py-12 text-center border border-dashed border-slate-200 rounded-xl">
          <p className="text-sm font-medium text-slate-700">
            Nenhuma medicação ativa prescrita no momento.
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Adicione medicações na ficha de um paciente internado para gerar a grade de 24h.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 px-1">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-3 rounded-full bg-emerald-600" />
              Medicação pendente
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-3 h-3 rounded-full bg-sky-600" />
              Horário completo (todas aplicadas)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="text-amber-500 font-bold text-sm">★</span>
              Avaliação clínica registrada no horário
            </span>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="min-w-full divide-y divide-slate-200">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-600 sticky left-0 bg-slate-50 z-10 border-r border-slate-200 min-w-[170px]">
                    Paciente / Baia
                  </th>
                  {hoursOrder.map((h) => {
                    const isNow = isToday && h === currentHour;
                    return (
                      <th
                        key={h}
                        className={`px-2 py-3 text-center text-xs font-mono tabular-nums font-semibold min-w-[44px] ${
                          isNow
                            ? 'bg-emerald-50 text-emerald-800 border-b-2 border-emerald-600'
                            : 'text-slate-600'
                        }`}
                      >
                        {String(h).padStart(2, '0')}h
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-slate-200">
                {activePatientsWithMeds
                  .filter(({ patient, activeMeds }) => {
                    if (!onlyPending) return true;
                    return hoursOrder.some((h) => {
                      const medsDue = activeMeds.filter((m) =>
                        calcularHorariosMedicacao(m, horarioInicial).includes(h)
                      );
                      if (medsDue.length === 0) return false;
                      return medsDue.some((m) => !appliedMap.has(`${patient.id}_${m.id}_${h}`));
                    });
                  })
                  .map(({ patient, activeMeds }) => {
                    const evalsToday = (evalsByPatient[patient.id] || []).filter(
                      (ev) => extrairDiaKeyAvaliacao(ev.dataHora) === viewedDayKey
                    );

                    return (
                      <tr key={patient.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 sticky left-0 bg-white z-10 border-r border-slate-200">
                          <div className="text-sm font-semibold text-slate-900 truncate max-w-[155px]">
                            {patient.nome}
                          </div>
                          <div className="text-xs text-slate-500 font-mono tabular-nums">
                            Baia {patient.baia}
                            {patient.indocil ? ' · Indócil' : ''}
                          </div>
                        </td>
                        {hoursOrder.map((h) => {
                          const medsDue = activeMeds.filter((m) =>
                            calcularHorariosMedicacao(m, horarioInicial).includes(h)
                          );
                          const hasMeds = medsDue.length > 0;
                          const allApplied =
                            hasMeds &&
                            medsDue.every((m) => appliedMap.has(`${patient.id}_${m.id}_${h}`));
                          const hasEval = evalsToday.some(
                            (ev) => extrairHoraAvaliacao(ev.dataHora) === h
                          );
                          const isNow = isToday && h === currentHour;

                          let cellBg = isNow ? 'bg-emerald-50/30' : '';
                          if (hasMeds) {
                            cellBg = allApplied ? 'bg-sky-600' : 'bg-emerald-50';
                          }

                          return (
                            <td
                              key={h}
                              className={`px-1.5 py-3 text-center transition-colors ${cellBg}`}
                            >
                              <div className="flex flex-col items-center justify-center gap-0.5 min-h-[28px]">
                                {hasMeds && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSelectedHourModal({
                                        hora: h,
                                        items: medsDue.map((med) => ({ patient, med })),
                                      })
                                    }
                                    title={`${medsDue.length} medicação(ões) às ${h}h`}
                                    className="cursor-pointer hover:scale-125 transition-transform leading-none"
                                  >
                                    <span
                                      className={`text-lg font-bold ${
                                        allApplied ? 'text-white' : 'text-emerald-700'
                                      }`}
                                    >
                                      ●
                                    </span>
                                  </button>
                                )}
                                {hasEval && (
                                  <span
                                    title={`Avaliação clínica às ${h}h`}
                                    className={`text-xs leading-none ${
                                      allApplied ? 'text-amber-200' : 'text-amber-500'
                                    }`}
                                  >
                                    ★
                                  </span>
                                )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>

          {/* Legenda */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
            <h4 className="text-sm font-semibold text-slate-900">
              Prescrições Ativas por Paciente
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {activePatientsWithMeds.map(({ patient, activeMeds }) => (
                <div key={patient.id} className="bg-white border border-slate-200 rounded-lg p-3.5">
                  <div className="text-sm font-semibold text-slate-900 mb-2">
                    {patient.nome} <span className="text-slate-400">·</span>{' '}
                    <span className="text-xs font-mono text-slate-600">Baia {patient.baia}</span>
                  </div>
                  <ul className="space-y-1.5">
                    {activeMeds.map((m) => {
                      const hs = calcularHorariosMedicacao(m, horarioInicial);
                      const hsStr = hs.map((x) => `${x}h`).join(', ');
                      return (
                        <li
                          key={m.id}
                          className={`text-xs ${
                            m.tipo === 'fluidoterapia'
                              ? 'text-sky-800 font-medium flex items-center gap-1.5'
                              : 'text-slate-700'
                          }`}
                        >
                          {m.tipo === 'fluidoterapia' ? (
                            <>
                              <Droplets className="h-3.5 w-3.5 text-sky-600 shrink-0" />
                              <span>
                                {m.nome} — {m.dose} ml/h
                                {m.medicacoesFluido ? ` (${m.medicacoesFluido})` : ''}
                              </span>
                            </>
                          ) : (
                            <span>
                              • {m.nome} — {m.dose} · {m.via} · {m.intervalo}h{' '}
                              <span className="text-slate-500 font-mono">({hsStr})</span>
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Hour Medication Checklist Modal */}
      {selectedHourModal && (
        <div
          className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4"
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) setSelectedHourModal(null);
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="bg-emerald-600 text-white px-6 py-5 flex items-center justify-between">
              <div>
                <h3 className="text-xl font-bold font-mono tabular-nums">
                  Medicações — {String(selectedHourModal.hora).padStart(2, '0')}:00
                </h3>
                <p className="text-emerald-100 text-xs mt-0.5">
                  {viewedDate.toLocaleDateString('pt-BR')} ·{' '}
                  {selectedHourModal.items.length} prescrição(ões) neste horário
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedHourModal(null)}
                className="text-white/80 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="h-6 w-6" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {selectedHourModal.items.map(({ patient, med }) => {
                const adm = appliedMap.get(`${patient.id}_${med.id}_${selectedHourModal.hora}`);
                const applied = Boolean(adm);
                return (
                  <div
                    key={`${patient.id}_${med.id}`}
                    className={`border rounded-xl p-4 flex items-center justify-between gap-4 transition-colors ${
                      applied
                        ? 'bg-emerald-50 border-emerald-300'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs text-slate-500 font-medium">
                        {patient.nome} · Baia {patient.baia}
                      </div>
                      <div className="text-sm font-semibold text-slate-900 mt-0.5">
                        {med.tipo === 'fluidoterapia' ? `Fluido: ${med.nome}` : med.nome}
                      </div>
                      <div className="text-xs text-slate-600 mt-1">
                        {med.tipo === 'fluidoterapia'
                          ? `Taxa: ${med.dose} ml/h${med.medicacoesFluido ? ` · Acréscimo: ${med.medicacoesFluido}` : ''}`
                          : `${med.dose} · Via ${med.via} · a cada ${med.intervalo}h`}
                      </div>
                      {adm && (
                        <div className="text-[11px] text-emerald-800 mt-1.5 inline-flex items-center gap-1">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Aplicado por {adm.appliedByName}</span>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={!isToday}
                      onClick={() =>
                        handleToggleApplied(patient, med, selectedHourModal.hora, !applied)
                      }
                      className={`px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                        applied
                          ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                          : 'bg-slate-900 text-white hover:bg-slate-800'
                      }`}
                    >
                      {applied ? 'Aplicada ✓' : 'Marcar aplicada'}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-slate-200 px-6 py-4 flex justify-end bg-slate-50">
              <button
                type="button"
                onClick={() => setSelectedHourModal(null)}
                className="px-5 py-2 bg-emerald-600 text-white text-sm font-semibold rounded-lg hover:bg-emerald-700 cursor-pointer"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
