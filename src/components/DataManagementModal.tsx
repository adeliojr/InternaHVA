import React, { useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { Check, CircleDollarSign, Copy, Download, Upload, Users, X } from 'lucide-react';
import type {
  EvaluationRecord,
  HospitalSettingsRecord,
  MedicationRecord,
  PatientRecord,
} from '../types/vet';
import {
  fetchPatientCompleteData,
  importLegacyBackupToFirestore,
  isAdminUser,
  updateHospitalTeamUids,
} from '../services/firestoreService';
import { PWAInstallButton } from './PWAInstallButton';
import { formatarDataChave } from '../utils/clinicalReports';

interface DataManagementModalProps {
  user: User;
  settings: HospitalSettingsRecord | null;
  activePatients: PatientRecord[];
  allPatients: PatientRecord[];
  medsByPatient: Record<string, MedicationRecord[]>;
  evalsByPatient: Record<string, EvaluationRecord[]>;
  onOpenHighCost: () => void;
  onClose: () => void;
}

export const DataManagementModal: React.FC<DataManagementModalProps> = ({
  user,
  settings,
  activePatients,
  allPatients,
  onOpenHighCost,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [failedList, setFailedList] = useState<{ nome: string; reason: string }[]>([]);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);

  const [newColleagueUid, setNewColleagueUid] = useState('');
  const admin = isAdminUser(user);
  const authorizedUids = settings?.authorizedUids || [user.uid];

  const handleCopyUid = () => {
    navigator.clipboard.writeText(user.uid);
    setCopiedUid(true);
    setTimeout(() => setCopiedUid(false), 2000);
  };

  const handleExportBackup = async () => {
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    setFailedList([]);
    try {
      const exportedPatients = await Promise.all(
        activePatients.map(async (p) => {
          const full = await fetchPatientCompleteData(p.id, user);
          return {
            id: p.id,
            nivelAssistencia: p.nivelAssistencia,
            nome: p.nome,
            especie: p.especie,
            raca: p.raca,
            idade: p.idade,
            peso: p.peso,
            sexo: p.sexo,
            indocil: p.indocil,
            tutor: p.tutorNome,
            telefone: full.telefone,
            veterinario: p.veterinario,
            baia: p.baia,
            diagnostico: p.diagnostico,
            pertences: p.pertences,
            dataInternacao: p.dataInternacao,
            sintomasIniciais: p.sintomasIniciais,
            medicacoes: full.medications
              .filter((m) => m.status === 'ativa')
              .map((m) => ({
                tipo: m.tipo,
                nome: m.nome,
                dose: m.dose,
                intervalo: m.intervalo,
                via: m.via,
                horarioInicial: m.horarioInicial,
                dataInicio: m.dataInicio,
                medicacoes: m.medicacoesFluido,
              })),
            historicoMedicacoes: full.medications
              .filter((m) => m.status === 'removida')
              .map((m) => ({
                tipo: m.tipo,
                nome: m.nome,
                dose: m.dose,
                intervalo: m.intervalo,
                via: m.via,
                horarioInicial: m.horarioInicial,
                dataRemocao: m.dataRemocao,
              })),
            parametros: full.evaluations,
          };
        })
      );

      const backup = {
        pacientes: exportedPatients,
        horarioInicialMedicacoes: settings?.horarioInicialMedicacoes ?? 9,
        dataExportacao: new Date().toISOString(),
        versao: '2.0-firebase',
      };

      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup-internacao-hva-${formatarDataChave(new Date())}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg(`Backup exportado com ${exportedPatients.length} paciente(s).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao exportar backup.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('Importando pacientes para o Firestore, aguarde...');
    setFailedList([]);
    try {
      const text = await file.text();
      const res = await importLegacyBackupToFirestore(user, authorizedUids, text, {
        existingPatients: allPatients,
        skipDuplicates,
      });

      if (res.totalInFile === 0) {
        setStatusMsg('');
        setErrorMsg('Nenhum paciente encontrado neste arquivo JSON.');
        return;
      }

      const parts: string[] = [`${res.importedPatients} paciente(s) importado(s)`];
      if (res.skippedDuplicates > 0) {
        parts.push(`${res.skippedDuplicates} já existente(s) ignorado(s)`);
      }
      if (res.failedPatients.length > 0) {
        parts.push(`${res.failedPatients.length} com falha`);
        setFailedList(res.failedPatients);
        setErrorMsg('Alguns registros não puderam ser importados. Verifique os detalhes abaixo.');
      }
      setStatusMsg(`Importação concluída (${res.totalInFile} no arquivo): ${parts.join(' · ')}.`);
    } catch (err) {
      setStatusMsg('');
      setErrorMsg(
        err instanceof Error ? err.message : 'Arquivo inválido ou falha ao importar para o Firestore.'
      );
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddTeamUid = async () => {
    if (!settings || !admin) return;
    const clean = newColleagueUid.trim();
    if (!/^[a-zA-Z0-9_\-]{6,128}$/.test(clean)) {
      setErrorMsg('UID inválido. Peça ao colega para copiar o UID exibido nesta mesma janela.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      await updateHospitalTeamUids(
        settings.id,
        settings.ownerId,
        [...authorizedUids, clean],
        activePatients
      );
      setNewColleagueUid('');
      setStatusMsg('Veterinário autorizado e sincronizado nos pacientes ativos.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao adicionar membro da equipe.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveTeamUid = async (uidToRemove: string) => {
    if (!settings || !admin || uidToRemove === settings.ownerId) return;
    setBusy(true);
    setErrorMsg('');
    try {
      await updateHospitalTeamUids(
        settings.id,
        settings.ownerId,
        authorizedUids.filter((u) => u !== uidToRemove),
        activePatients
      );
      setStatusMsg('Acesso removido da lista da equipe.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao remover membro.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4 overflow-y-auto"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-xl w-full p-6 space-y-6">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">Gerenciar Dados e Equipe</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Backup JSON compatível com a versão HTML anterior e compartilhamento com plantonistas
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {statusMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium space-y-1.5">
            <div>{errorMsg}</div>
            {failedList.length > 0 && (
              <ul className="list-disc pl-4 space-y-1 font-normal text-rose-700 max-h-32 overflow-y-auto">
                {failedList.map((item, idx) => (
                  <li key={`${item.nome}-${idx}`}>
                    <strong>{item.nome}:</strong> {item.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Backup & Migração */}
        <div className="space-y-3">
          <h4 className="text-sm font-semibold text-slate-900">Backup e Migração (.json)</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={handleExportBackup}
              className="flex items-center gap-3 p-3.5 border border-slate-200 rounded-xl hover:bg-slate-50 text-left transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-5 w-5 text-emerald-600 shrink-0" />
              <div>
                <div className="text-sm font-semibold text-slate-900">Exportar Backup</div>
                <div className="text-xs text-slate-500">Baixar cópia em JSON</div>
              </div>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-3 p-3.5 border border-slate-200 rounded-xl hover:bg-slate-50 text-left transition-colors disabled:opacity-50 cursor-pointer"
            >
              <Upload className="h-5 w-5 text-sky-600 shrink-0" />
              <div>
                <div className="text-sm font-semibold text-slate-900">Importar Backup</div>
                <div className="text-xs text-slate-500">Migrar JSON do HTML antigo</div>
              </div>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleImportFile}
              className="hidden"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none pt-0.5">
            <input
              type="checkbox"
              checked={skipDuplicates}
              onChange={(ev) => setSkipDuplicates(ev.target.checked)}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <span>Ignorar pacientes já cadastrados (evita duplicatas ao reimportar o arquivo)</span>
          </label>
        </div>

        {/* Gestão de Medicamentos de Alto Custo */}
        <div className="space-y-2.5 border-t border-slate-200 pt-4">
          <h4 className="text-sm font-semibold text-slate-900">Auditoria e Custos</h4>
          <button
            type="button"
            onClick={onOpenHighCost}
            className="w-full flex items-center justify-between gap-3 p-3.5 border border-amber-200 bg-amber-50/60 hover:bg-amber-50 rounded-xl text-left transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-9 w-9 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <CircleDollarSign className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900">Medicamentos Alto Custo</div>
                <div className="text-xs text-slate-600">
                  Configurar fármacos/ampolas e buscar pacientes que utilizaram por período
                </div>
              </div>
            </div>
            <span className="text-xs font-semibold text-amber-800 shrink-0">Abrir</span>
          </button>
        </div>

        <PWAInstallButton variant="card" />

        {/* Acesso da Equipe */}
        <div className="border-t border-slate-200 pt-5 space-y-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-slate-700" />
            <h4 className="text-sm font-semibold text-slate-900">
              Compartilhamento com a Equipe
            </h4>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-600">Seu identificador (UID):</div>
              <div className="text-xs font-mono text-slate-900 truncate mt-0.5">{user.uid}</div>
            </div>
            <button
              type="button"
              onClick={handleCopyUid}
              className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedUid ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedUid ? 'Copiado' : 'Copiar UID'}
            </button>
          </div>

          {admin ? (
            <div className="space-y-3 pt-1">
              <p className="text-xs text-slate-500">
                Adicione o UID de outros veterinários/plantonistas para compartilharem os mesmos
                pacientes internados e o mapa de medicações em tempo real.
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Cole o UID do colega aqui"
                  value={newColleagueUid}
                  onChange={(e) => setNewColleagueUid(e.target.value)}
                  className="flex-1 px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleAddTeamUid}
                  className="px-4 py-2 bg-emerald-600 text-white text-xs font-semibold rounded-lg hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Autorizar
                </button>
              </div>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {authorizedUids.map((uid) => (
                  <div
                    key={uid}
                    className="flex items-center justify-between px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs"
                  >
                    <span className="font-mono text-slate-700 truncate">
                      {uid} {uid === user.uid ? '(você)' : ''}
                    </span>
                    {uid !== settings?.ownerId && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleRemoveTeamUid(uid)}
                        className="text-rose-600 hover:text-rose-800 font-medium ml-2 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Remover
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Para visualizar os pacientes compartilhados do hospital, envie seu UID acima para o
              administrador da internação ({`adeliojr@gmail.com`}).
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
