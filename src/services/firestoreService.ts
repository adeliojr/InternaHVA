import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { BOOTSTRAPPED_ADMIN_EMAIL, DEFAULT_SETTINGS_DOC_ID } from '../constants/clinical';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import {
  FIELD_LIMITS,
  type AdministrationRecord,
  type CareLevel,
  type EvaluationRecord,
  type HospitalSettingsRecord,
  type MedicationRecord,
  type PatientRecord,
  type SpeciesType,
} from '../types/vet';
import { formatarDataChave } from '../utils/clinicalReports';

export function isAdminUser(user: User | null): boolean {
  return Boolean(user && user.email === BOOTSTRAPPED_ADMIN_EMAIL && user.emailVerified);
}

function clampStr(val: string | undefined | null, max: number): string {
  return String(val ?? '').trim().slice(0, max);
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function sanitizeAuthorizedUids(uids: string[], mustIncludeUid: string): string[] {
  const clean = Array.from(
    new Set(
      [mustIncludeUid, ...uids]
        .map((u) => u.trim())
        .filter((u) => /^[a-zA-Z0-9_\-]{1,128}$/.test(u))
    )
  );
  return clean.slice(0, FIELD_LIMITS.authorizedUidsMax);
}

export async function ensureUserProfile(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const privPath = `users/${user.uid}/private/profile`;

  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    const desiredRole = isAdminUser(user) ? 'admin' : 'veterinario';
    const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'Veterinário', 120);

    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        displayName,
        role: desiredRole,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data().displayName !== displayName && !isAdminUser(user)) {
      await updateDoc(userRef, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    }

    const privRef = doc(db, 'users', user.uid, 'private', 'profile');
    const privSnap = await getDoc(privRef);
    if (!privSnap.exists()) {
      await setDoc(privRef, {
        uid: user.uid,
        email: clampStr(user.email || 'user@clinic.local', 200),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${userPath} | ${privPath}`);
  }
}

export function subscribeHospitalSettings(
  user: User,
  onData: (settings: HospitalSettingsRecord) => void
): Unsubscribe {
  const admin = isAdminUser(user);
  const path = 'hospitalSettings';
  const q = admin
    ? query(collection(db, 'hospitalSettings'))
    : query(collection(db, 'hospitalSettings'), where('authorizedUids', 'array-contains', user.uid));

  return onSnapshot(
    q,
    async (snapshot) => {
      try {
        if (!snapshot.empty) {
          // Prefer hva_main_settings if present
          const mainDoc =
            snapshot.docs.find((d) => d.id === DEFAULT_SETTINGS_DOC_ID) ?? snapshot.docs[0];
          const data = mainDoc.data();
          onData({
            id: mainDoc.id,
            ownerId: String(data.ownerId ?? user.uid),
            horarioInicialMedicacoes: Number(data.horarioInicialMedicacoes ?? 9),
            alarmesAtivos: Boolean(data.alarmesAtivos ?? true),
            authorizedUids: Array.isArray(data.authorizedUids) ? data.authorizedUids : [user.uid],
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          });
          return;
        }

        // Create initial settings document
        const settingId = admin ? DEFAULT_SETTINGS_DOC_ID : `settings_${user.uid}`;
        const ref = doc(db, 'hospitalSettings', settingId);
        const initial: Omit<HospitalSettingsRecord, 'id'> = {
          ownerId: user.uid,
          horarioInicialMedicacoes: 9,
          alarmesAtivos: true,
          authorizedUids: [user.uid],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(ref, initial);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function updateHospitalSettingsSchedule(
  settingId: string,
  horarioInicialMedicacoes: number,
  alarmesAtivos: boolean
): Promise<void> {
  const path = `hospitalSettings/${settingId}`;
  try {
    const safeHour = Math.max(0, Math.min(23, Math.round(horarioInicialMedicacoes)));
    await updateDoc(doc(db, 'hospitalSettings', settingId), {
      horarioInicialMedicacoes: safeHour,
      alarmesAtivos: Boolean(alarmesAtivos),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateHospitalTeamUids(
  settingId: string,
  ownerId: string,
  authorizedUids: string[],
  activePatients: PatientRecord[]
): Promise<void> {
  const cleanUids = sanitizeAuthorizedUids(authorizedUids, ownerId);
  try {
    await updateDoc(doc(db, 'hospitalSettings', settingId), {
      authorizedUids: cleanUids,
      updatedAt: serverTimestamp(),
    });

    // Sync active patients so team members immediately see current ICU patients
    for (const pat of activePatients) {
      const merged = sanitizeAuthorizedUids([...pat.authorizedUids, ...cleanUids], pat.ownerId);
      await updateDoc(doc(db, 'patients', pat.id), {
        authorizedUids: merged,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `hospitalSettings/${settingId}`);
  }
}

export function subscribePatients(
  user: User,
  onData: (patients: PatientRecord[]) => void
): Unsubscribe {
  const admin = isAdminUser(user);
  const path = 'patients';
  const q = admin
    ? query(collection(db, 'patients'))
    : query(collection(db, 'patients'), where('authorizedUids', 'array-contains', user.uid));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: PatientRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          ownerId: String(data.ownerId ?? ''),
          authorizedUids: Array.isArray(data.authorizedUids) ? data.authorizedUids : [],
          nome: String(data.nome ?? ''),
          especie: (data.especie as SpeciesType) || 'Canina',
          raca: String(data.raca ?? '-'),
          idade: String(data.idade ?? '-'),
          peso: Number(data.peso ?? 0),
          sexo: String(data.sexo ?? '-'),
          indocil: Boolean(data.indocil),
          tutorNome: String(data.tutorNome ?? ''),
          veterinario: String(data.veterinario ?? ''),
          baia: String(data.baia ?? ''),
          nivelAssistencia: ([1, 2, 3, 4].includes(Number(data.nivelAssistencia))
            ? Number(data.nivelAssistencia)
            : 1) as CareLevel,
          diagnostico: String(data.diagnostico ?? '-'),
          pertences: String(data.pertences ?? ''),
          sintomasIniciais: Array.isArray(data.sintomasIniciais) ? data.sintomasIniciais : [],
          dataInternacao: String(data.dataInternacao ?? ''),
          status: (data.status as PatientRecord['status']) || 'internado',
          dataDesfecho: data.dataDesfecho ? String(data.dataDesfecho) : undefined,
          foiEutanasia: typeof data.foiEutanasia === 'boolean' ? data.foiEutanasia : undefined,
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeMedications(
  patientId: string,
  user: User,
  onData: (meds: MedicationRecord[]) => void
): Unsubscribe {
  const admin = isAdminUser(user);
  const path = `patients/${patientId}/medications`;
  const q = admin
    ? query(collection(db, 'patients', patientId, 'medications'))
    : query(
        collection(db, 'patients', patientId, 'medications'),
        where('authorizedUids', 'array-contains', user.uid)
      );

  return onSnapshot(
    q,
    (snapshot) => {
      const meds: MedicationRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          patientId: String(data.patientId ?? patientId),
          ownerId: String(data.ownerId ?? ''),
          authorizedUids: Array.isArray(data.authorizedUids) ? data.authorizedUids : [],
          tipo: data.tipo === 'fluidoterapia' ? 'fluidoterapia' : 'medicacao',
          nome: String(data.nome ?? ''),
          dose: String(data.dose ?? ''),
          intervalo: String(data.intervalo ?? '24'),
          via: String(data.via ?? 'IV'),
          horarioInicial: Number(data.horarioInicial ?? 9),
          dataInicio: data.dataInicio ? String(data.dataInicio) : undefined,
          medicacoesFluido: data.medicacoesFluido ? String(data.medicacoesFluido) : undefined,
          status: data.status === 'removida' ? 'removida' : 'ativa',
          dataRemocao: data.dataRemocao ? String(data.dataRemocao) : undefined,
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });
      onData(meds);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeEvaluations(
  patientId: string,
  user: User,
  onData: (evals: EvaluationRecord[]) => void
): Unsubscribe {
  const admin = isAdminUser(user);
  const path = `patients/${patientId}/evaluations`;
  const q = admin
    ? query(collection(db, 'patients', patientId, 'evaluations'))
    : query(
        collection(db, 'patients', patientId, 'evaluations'),
        where('authorizedUids', 'array-contains', user.uid)
      );

  return onSnapshot(
    q,
    (snapshot) => {
      const list: EvaluationRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          patientId: String(data.patientId ?? patientId),
          ownerId: String(data.ownerId ?? ''),
          authorizedUids: Array.isArray(data.authorizedUids) ? data.authorizedUids : [],
          dataHora: String(data.dataHora ?? ''),
          periodo: (data.periodo as EvaluationRecord['periodo']) || 'Manhã',
          fc: data.fc ? String(data.fc) : undefined,
          fr: data.fr ? String(data.fr) : undefined,
          temp: data.temp ? String(data.temp) : undefined,
          tpc: data.tpc ? String(data.tpc) : undefined,
          pa: data.pa ? String(data.pa) : undefined,
          peso: data.peso ? String(data.peso) : undefined,
          glicemia: data.glicemia ? String(data.glicemia) : undefined,
          hidratacao: data.hidratacao ? String(data.hidratacao) : undefined,
          mucosas: data.mucosas ? String(data.mucosas) : undefined,
          alimentacao: data.alimentacao ? String(data.alimentacao) : undefined,
          tipoAlimento: data.tipoAlimento ? String(data.tipoAlimento) : undefined,
          ingestaoHidrica: data.ingestaoHidrica ? String(data.ingestaoHidrica) : undefined,
          miccao: data.miccao ? String(data.miccao) : undefined,
          defecacao: data.defecacao ? String(data.defecacao) : undefined,
          vomito: data.vomito ? String(data.vomito) : undefined,
          diarreia: data.diarreia ? String(data.diarreia) : undefined,
          dispneia: data.dispneia ? String(data.dispneia) : undefined,
          tosse: data.tosse ? String(data.tosse) : undefined,
          secrecao: data.secrecao ? String(data.secrecao) : undefined,
          atitude: data.atitude ? String(data.atitude) : undefined,
          deambulacao: data.deambulacao ? String(data.deambulacao) : undefined,
          dor: data.dor ? String(data.dor) : undefined,
          evolucaoSintomas:
            data.evolucaoSintomas && typeof data.evolucaoSintomas === 'object'
              ? (data.evolucaoSintomas as Record<string, string>)
              : undefined,
          obs: data.obs ? String(data.obs) : undefined,
          registradoPor: data.registradoPor ? String(data.registradoPor) : undefined,
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAdministrationsByDay(
  dayKey: string,
  user: User,
  onData: (admins: AdministrationRecord[]) => void
): Unsubscribe {
  const admin = isAdminUser(user);
  const path = 'administrations';
  const q = admin
    ? query(collection(db, 'administrations'), where('dayKey', '==', dayKey))
    : query(
        collection(db, 'administrations'),
        where('dayKey', '==', dayKey),
        where('authorizedUids', 'array-contains', user.uid)
      );

  return onSnapshot(
    q,
    (snapshot) => {
      const list: AdministrationRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          patientId: String(data.patientId ?? ''),
          ownerId: String(data.ownerId ?? ''),
          authorizedUids: Array.isArray(data.authorizedUids) ? data.authorizedUids : [],
          dayKey: String(data.dayKey ?? dayKey),
          medId: String(data.medId ?? ''),
          medNome: String(data.medNome ?? ''),
          hora: Number(data.hora ?? 0),
          applied: Boolean(data.applied),
          appliedBy: String(data.appliedBy ?? ''),
          appliedByName: String(data.appliedByName ?? ''),
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export interface CreatePatientInput {
  nome: string;
  especie: SpeciesType;
  raca: string;
  idade: string;
  peso: number;
  sexo: string;
  indocil: boolean;
  tutorNome: string;
  telefone: string;
  veterinario: string;
  baia: string;
  nivelAssistencia: CareLevel;
  diagnostico: string;
  pertences: string;
  sintomasIniciais: string[];
  dataInternacao?: string;
}

export async function createPatientRecord(
  user: User,
  teamUids: string[],
  input: CreatePatientInput
): Promise<string> {
  const patientId = makeDocId('pat');
  const authorizedUids = sanitizeAuthorizedUids(teamUids, user.uid);
  const cleanSintomas = input.sintomasIniciais
    .map((s) => clampStr(s, FIELD_LIMITS.sintomaItemMax))
    .filter(Boolean)
    .slice(0, FIELD_LIMITS.sintomasMaxCount);

  const patientPayload = {
    ownerId: user.uid,
    authorizedUids,
    nome: clampStr(input.nome, FIELD_LIMITS.nomeMax) || 'Sem nome',
    especie: input.especie,
    raca: clampStr(input.raca || '-', FIELD_LIMITS.racaMax),
    idade: clampStr(input.idade || '-', FIELD_LIMITS.idadeMax),
    peso: Math.max(0.05, Math.min(2000, Number(input.peso) || 1)),
    sexo: clampStr(input.sexo || '-', FIELD_LIMITS.sexoMax),
    indocil: Boolean(input.indocil),
    tutorNome: clampStr(input.tutorNome, FIELD_LIMITS.tutorNomeMax) || '-',
    veterinario: clampStr(input.veterinario, FIELD_LIMITS.veterinarioMax) || '-',
    baia: clampStr(input.baia, FIELD_LIMITS.baiaMax) || '-',
    nivelAssistencia: ([1, 2, 3, 4].includes(input.nivelAssistencia)
      ? input.nivelAssistencia
      : 1) as CareLevel,
    diagnostico: clampStr(input.diagnostico || '-', FIELD_LIMITS.diagnosticoMax),
    pertences: clampStr(input.pertences || '', FIELD_LIMITS.pertencesMax),
    sintomasIniciais: cleanSintomas,
    dataInternacao: clampStr(
      input.dataInternacao || new Date().toLocaleString('pt-BR'),
      60
    ),
    status: 'internado' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'patients', patientId), patientPayload);
    await setDoc(doc(db, 'patients', patientId, 'private', 'contact'), {
      patientId,
      ownerId: user.uid,
      authorizedUids,
      telefone: clampStr(input.telefone || '-', FIELD_LIMITS.telefoneMax),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return patientId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `patients/${patientId}`);
  }
}

export async function getPatientPrivatePhone(patientId: string): Promise<string> {
  const path = `patients/${patientId}/private/contact`;
  try {
    const snap = await getDoc(doc(db, 'patients', patientId, 'private', 'contact'));
    if (!snap.exists()) return '';
    return String(snap.data().telefone ?? '');
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function updatePatientCareLevel(
  patientId: string,
  nivelAssistencia: CareLevel
): Promise<void> {
  const path = `patients/${patientId}`;
  try {
    await updateDoc(doc(db, 'patients', patientId), {
      nivelAssistencia,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updatePatientDetails(
  patient: PatientRecord,
  updates: {
    nome: string;
    especie: SpeciesType;
    raca: string;
    idade: string;
    peso: number;
    sexo: string;
    indocil: boolean;
    tutorNome: string;
    telefone: string;
    veterinario: string;
    baia: string;
    nivelAssistencia: CareLevel;
    diagnostico: string;
    pertences: string;
  }
): Promise<void> {
  const path = `patients/${patient.id}`;
  try {
    await updateDoc(doc(db, 'patients', patient.id), {
      nome: clampStr(updates.nome, FIELD_LIMITS.nomeMax) || patient.nome,
      especie: updates.especie,
      raca: clampStr(updates.raca || '-', FIELD_LIMITS.racaMax),
      idade: clampStr(updates.idade || '-', FIELD_LIMITS.idadeMax),
      peso: Math.max(0.05, Math.min(2000, Number(updates.peso) || patient.peso)),
      sexo: clampStr(updates.sexo || '-', FIELD_LIMITS.sexoMax),
      indocil: Boolean(updates.indocil),
      tutorNome: clampStr(updates.tutorNome, FIELD_LIMITS.tutorNomeMax) || patient.tutorNome,
      veterinario: clampStr(updates.veterinario, FIELD_LIMITS.veterinarioMax) || patient.veterinario,
      baia: clampStr(updates.baia, FIELD_LIMITS.baiaMax) || patient.baia,
      nivelAssistencia: updates.nivelAssistencia,
      diagnostico: clampStr(updates.diagnostico || '-', FIELD_LIMITS.diagnosticoMax),
      pertences: clampStr(updates.pertences || '', FIELD_LIMITS.pertencesMax),
      updatedAt: serverTimestamp(),
    });

    const contactRef = doc(db, 'patients', patient.id, 'private', 'contact');
    const contactSnap = await getDoc(contactRef);
    const cleanPhone = clampStr(updates.telefone || '-', FIELD_LIMITS.telefoneMax);
    if (contactSnap.exists()) {
      await updateDoc(contactRef, {
        telefone: cleanPhone,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(contactRef, {
        patientId: patient.id,
        ownerId: patient.ownerId,
        authorizedUids: patient.authorizedUids,
        telefone: cleanPhone,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function finalizePatientOutcome(
  patientId: string,
  status: 'alta' | 'obito',
  dataDesfecho: string,
  foiEutanasia = false
): Promise<void> {
  const path = `patients/${patientId}`;
  try {
    if (status === 'obito') {
      await updateDoc(doc(db, 'patients', patientId), {
        status: 'obito',
        dataDesfecho: clampStr(dataDesfecho, 60),
        foiEutanasia: Boolean(foiEutanasia),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'patients', patientId), {
        status: 'alta',
        dataDesfecho: clampStr(dataDesfecho, 60),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createMedicationRecord(
  patient: PatientRecord,
  user: User,
  input: {
    tipo: 'medicacao' | 'fluidoterapia';
    nome: string;
    dose: string;
    intervalo: string;
    via: string;
    horarioInicial: number;
    dataInicio?: string;
    medicacoesFluido?: string;
    status?: 'ativa' | 'removida';
    dataRemocao?: string;
  }
): Promise<string> {
  const medId = makeDocId('med');
  const path = `patients/${patient.id}/medications/${medId}`;
  const authorizedUids = sanitizeAuthorizedUids([...patient.authorizedUids, user.uid], user.uid);

  const payload: Record<string, unknown> = {
    patientId: patient.id,
    ownerId: user.uid,
    authorizedUids,
    tipo: input.tipo,
    nome: clampStr(input.nome, FIELD_LIMITS.medNomeMax),
    dose: clampStr(input.dose, FIELD_LIMITS.medDoseMax),
    intervalo: clampStr(input.intervalo, 30),
    via: clampStr(input.via, 50),
    horarioInicial: Math.max(0, Math.min(23, Math.round(input.horarioInicial))),
    status: input.status || 'ativa',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.dataInicio) payload.dataInicio = clampStr(input.dataInicio, 30);
  if (input.medicacoesFluido) {
    payload.medicacoesFluido = clampStr(input.medicacoesFluido, FIELD_LIMITS.medFluidoMax);
  }
  if (input.dataRemocao) payload.dataRemocao = clampStr(input.dataRemocao, 60);

  try {
    await setDoc(doc(db, 'patients', patient.id, 'medications', medId), payload);
    return medId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateMedicationRecord(
  patientId: string,
  medId: string,
  updates: {
    nome: string;
    dose: string;
    intervalo: string;
    via: string;
    horarioInicial: number;
    dataInicio?: string;
    medicacoesFluido?: string;
  }
): Promise<void> {
  const path = `patients/${patientId}/medications/${medId}`;
  const payload: Record<string, unknown> = {
    nome: clampStr(updates.nome, FIELD_LIMITS.medNomeMax),
    dose: clampStr(updates.dose, FIELD_LIMITS.medDoseMax),
    intervalo: clampStr(updates.intervalo, 30),
    via: clampStr(updates.via, 50),
    horarioInicial: Math.max(0, Math.min(23, Math.round(updates.horarioInicial))),
    updatedAt: serverTimestamp(),
  };
  if (updates.dataInicio !== undefined) payload.dataInicio = clampStr(updates.dataInicio, 30);
  if (updates.medicacoesFluido !== undefined) {
    payload.medicacoesFluido = clampStr(updates.medicacoesFluido, FIELD_LIMITS.medFluidoMax);
  }
  try {
    await updateDoc(doc(db, 'patients', patientId, 'medications', medId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function discontinueMedicationRecord(
  patientId: string,
  medId: string
): Promise<void> {
  const path = `patients/${patientId}/medications/${medId}`;
  try {
    await updateDoc(doc(db, 'patients', patientId, 'medications', medId), {
      status: 'removida',
      dataRemocao: new Date().toLocaleString('pt-BR'),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export type EvaluationInput = Omit<
  EvaluationRecord,
  'id' | 'patientId' | 'ownerId' | 'authorizedUids' | 'createdAt' | 'updatedAt'
>;

function buildEvaluationFields(input: EvaluationInput): Record<string, unknown> {
  const out: Record<string, unknown> = {
    dataHora: clampStr(input.dataHora, 60),
    periodo: input.periodo,
  };
  const opt20: (keyof EvaluationInput)[] = ['fc', 'fr', 'temp', 'tpc', 'pa', 'peso', 'glicemia'];
  opt20.forEach((k) => {
    const val = input[k];
    if (typeof val === 'string' && val.trim() !== '') out[k] = clampStr(val, 20);
  });
  const opt60: (keyof EvaluationInput)[] = ['hidratacao', 'mucosas'];
  opt60.forEach((k) => {
    const val = input[k];
    if (typeof val === 'string' && val.trim() !== '') out[k] = clampStr(val, 60);
  });
  const opt80: (keyof EvaluationInput)[] = [
    'alimentacao',
    'tipoAlimento',
    'ingestaoHidrica',
    'miccao',
    'defecacao',
    'vomito',
    'diarreia',
    'dispneia',
    'tosse',
    'secrecao',
    'atitude',
    'deambulacao',
    'dor',
  ];
  opt80.forEach((k) => {
    const val = input[k];
    if (typeof val === 'string' && val.trim() !== '') out[k] = clampStr(val, 80);
  });
  if (input.evolucaoSintomas && Object.keys(input.evolucaoSintomas).length > 0) {
    const cleanMap: Record<string, string> = {};
    Object.entries(input.evolucaoSintomas)
      .slice(0, 30)
      .forEach(([k, v]) => {
        if (v) cleanMap[clampStr(k, 100)] = clampStr(v, 40);
      });
    if (Object.keys(cleanMap).length > 0) out.evolucaoSintomas = cleanMap;
  }
  if (input.obs && input.obs.trim() !== '') {
    out.obs = clampStr(input.obs, FIELD_LIMITS.evalObsMax);
  }
  if (input.registradoPor && input.registradoPor.trim() !== '') {
    out.registradoPor = clampStr(input.registradoPor, 120);
  }
  return out;
}

export async function createEvaluationRecord(
  patient: PatientRecord,
  user: User,
  input: EvaluationInput
): Promise<string> {
  const evalId = makeDocId('eval');
  const path = `patients/${patient.id}/evaluations/${evalId}`;
  const authorizedUids = sanitizeAuthorizedUids([...patient.authorizedUids, user.uid], user.uid);

  const payload = {
    patientId: patient.id,
    ownerId: user.uid,
    authorizedUids,
    ...buildEvaluationFields(input),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'patients', patient.id, 'evaluations', evalId), payload);
    return evalId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateEvaluationRecord(
  patientId: string,
  evalId: string,
  input: EvaluationInput
): Promise<void> {
  const path = `patients/${patientId}/evaluations/${evalId}`;
  try {
    await updateDoc(doc(db, 'patients', patientId, 'evaluations', evalId), {
      ...buildEvaluationFields(input),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteEvaluationRecord(patientId: string, evalId: string): Promise<void> {
  const path = `patients/${patientId}/evaluations/${evalId}`;
  try {
    await deleteDoc(doc(db, 'patients', patientId, 'evaluations', evalId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function setAdministrationApplied(
  patient: PatientRecord,
  med: MedicationRecord,
  dayKey: string,
  hora: number,
  applied: boolean,
  user: User
): Promise<void> {
  const adminId = `${dayKey}_${patient.id}_${med.id}_${hora}`;
  const path = `administrations/${adminId}`;
  const ref = doc(db, 'administrations', adminId);
  const authorizedUids = sanitizeAuthorizedUids([...patient.authorizedUids, user.uid], user.uid);

  try {
    if (!applied) {
      await deleteDoc(ref);
      return;
    }
    const snap = await getDoc(ref);
    const appliedByName = clampStr(user.displayName || user.email || 'Veterinário', 120);
    if (!snap.exists()) {
      await setDoc(ref, {
        patientId: patient.id,
        ownerId: user.uid,
        authorizedUids,
        dayKey,
        medId: med.id,
        medNome: clampStr(med.nome, FIELD_LIMITS.medNomeMax),
        hora,
        applied: true,
        appliedBy: user.uid,
        appliedByName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        applied: true,
        appliedBy: user.uid,
        appliedByName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchPatientCompleteData(
  patientId: string,
  user: User
): Promise<{
  telefone: string;
  medications: MedicationRecord[];
  evaluations: EvaluationRecord[];
  administrations: AdministrationRecord[];
}> {
  const admin = isAdminUser(user);
  try {
    const telefone = await getPatientPrivatePhone(patientId);

    const medsQ = admin
      ? query(collection(db, 'patients', patientId, 'medications'))
      : query(
          collection(db, 'patients', patientId, 'medications'),
          where('authorizedUids', 'array-contains', user.uid)
        );
    const evalsQ = admin
      ? query(collection(db, 'patients', patientId, 'evaluations'))
      : query(
          collection(db, 'patients', patientId, 'evaluations'),
          where('authorizedUids', 'array-contains', user.uid)
        );
    const admQ = admin
      ? query(collection(db, 'administrations'), where('patientId', '==', patientId))
      : query(
          collection(db, 'administrations'),
          where('patientId', '==', patientId),
          where('authorizedUids', 'array-contains', user.uid)
        );

    const [medsSnap, evalsSnap, admSnap] = await Promise.all([
      getDocs(medsQ),
      getDocs(evalsQ),
      getDocs(admQ),
    ]);

    const medications: MedicationRecord[] = medsSnap.docs.map((d) => ({
      ...(d.data() as Omit<MedicationRecord, 'id'>),
      id: d.id,
    }));
    const evaluations: EvaluationRecord[] = evalsSnap.docs.map((d) => ({
      ...(d.data() as Omit<EvaluationRecord, 'id'>),
      id: d.id,
    }));
    const administrations: AdministrationRecord[] = admSnap.docs.map((d) => ({
      ...(d.data() as Omit<AdministrationRecord, 'id'>),
      id: d.id,
    }));

    return { telefone, medications, evaluations, administrations };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `patients/${patientId}`);
  }
}

// ===== Importação de Backup do HTML Original / Exportação =====
interface LegacyMedication {
  tipo?: string;
  nome: string;
  dose: string;
  intervalo?: string | number;
  via?: string;
  horarioInicial?: number;
  dataInicio?: string;
  medicacoes?: string;
  dataRemocao?: string;
}

interface LegacyEvaluation {
  dataHora?: string;
  periodo?: string;
  fc?: string;
  fr?: string;
  temp?: string;
  tpc?: string;
  pa?: string;
  peso?: string;
  glicemia?: string;
  hidratacao?: string;
  mucosas?: string;
  alimentacao?: string;
  tipoAlimento?: string;
  ingestaoHidrica?: string;
  miccao?: string;
  defecacao?: string;
  vomito?: string;
  diarreia?: string;
  dispneia?: string;
  tosse?: string;
  secrecao?: string;
  atitude?: string;
  deambulacao?: string;
  dor?: string;
  evolucaoSintomas?: Record<string, string>;
  obs?: string;
}

interface LegacyPatient {
  id?: number | string;
  nivelAssistencia?: number;
  nome: string;
  especie?: string;
  raca?: string;
  idade?: string;
  peso?: number;
  sexo?: string;
  indocil?: boolean;
  tutor?: string;
  tutorNome?: string;
  telefone?: string;
  veterinario?: string;
  baia?: string;
  diagnostico?: string;
  pertences?: string;
  dataInternacao?: string;
  sintomasIniciais?: string[];
  medicacoes?: LegacyMedication[];
  historicoMedicacoes?: LegacyMedication[];
  parametros?: LegacyEvaluation[];
}

export async function importLegacyBackupToFirestore(
  user: User,
  teamUids: string[],
  rawJson: string
): Promise<{ importedPatients: number }> {
  const parsed = JSON.parse(rawJson) as {
    pacientes?: LegacyPatient[];
    medicacoesAplicadas?: Record<string, boolean>;
  };

  const legacyPatients = parsed.pacientes || [];
  let importedCount = 0;

  const normalizeEspecie = (val?: string): SpeciesType => {
    const low = (val || '').toLowerCase();
    if (low.startsWith('fel')) return 'Felina';
    if (low.startsWith('sil')) return 'Silvestres';
    if (low.startsWith('out')) return 'Outras';
    return 'Canina';
  };

  const normalizePeriodo = (val?: string): EvaluationRecord['periodo'] => {
    if (val === 'Tarde' || val === 'Noite' || val === 'Madrugada') return val;
    return 'Manhã';
  };

  const todayKey = formatarDataChave(new Date());
  const legacyChecks = parsed.medicacoesAplicadas || {};

  for (const lp of legacyPatients) {
    const newPatId = await createPatientRecord(user, teamUids, {
      nome: lp.nome || 'Paciente',
      especie: normalizeEspecie(lp.especie),
      raca: lp.raca || '-',
      idade: lp.idade || '-',
      peso: Number(lp.peso) > 0 ? Number(lp.peso) : 1,
      sexo: lp.sexo || '-',
      indocil: Boolean(lp.indocil),
      tutorNome: lp.tutorNome || lp.tutor || 'Tutor',
      telefone: lp.telefone || '-',
      veterinario: lp.veterinario || 'Equipe HVA',
      baia: lp.baia || '01',
      nivelAssistencia: ([1, 2, 3, 4].includes(Number(lp.nivelAssistencia))
        ? Number(lp.nivelAssistencia)
        : 1) as CareLevel,
      diagnostico: lp.diagnostico || '-',
      pertences: lp.pertences || '',
      sintomasIniciais: Array.isArray(lp.sintomasIniciais) ? lp.sintomasIniciais : [],
      dataInternacao: lp.dataInternacao || new Date().toLocaleString('pt-BR'),
    });

    const authorizedUids = sanitizeAuthorizedUids(teamUids, user.uid);
    const fakePatient: PatientRecord = {
      id: newPatId,
      ownerId: user.uid,
      authorizedUids,
      nome: lp.nome,
      especie: normalizeEspecie(lp.especie),
      raca: lp.raca || '-',
      idade: lp.idade || '-',
      peso: Number(lp.peso) || 1,
      sexo: lp.sexo || '-',
      indocil: Boolean(lp.indocil),
      tutorNome: lp.tutorNome || lp.tutor || 'Tutor',
      veterinario: lp.veterinario || 'Equipe HVA',
      baia: lp.baia || '01',
      nivelAssistencia: 1,
      diagnostico: lp.diagnostico || '-',
      pertences: lp.pertences || '',
      sintomasIniciais: [],
      dataInternacao: lp.dataInternacao || '',
      status: 'internado',
    };

    const allMeds: { med: LegacyMedication; status: 'ativa' | 'removida' }[] = [
      ...(lp.medicacoes || []).map((m) => ({ med: m, status: 'ativa' as const })),
      ...(lp.historicoMedicacoes || []).map((m) => ({ med: m, status: 'removida' as const })),
    ];

    for (const item of allMeds) {
      const m = item.med;
      const medId = await createMedicationRecord(fakePatient, user, {
        tipo: m.tipo === 'fluidoterapia' ? 'fluidoterapia' : 'medicacao',
        nome: m.nome || 'Medicação',
        dose: String(m.dose || '-'),
        intervalo: String(m.intervalo || '24'),
        via: m.via || 'IV',
        horarioInicial: Number.isInteger(m.horarioInicial) ? Number(m.horarioInicial) : 9,
        dataInicio: m.dataInicio,
        medicacoesFluido: m.medicacoes,
        status: item.status,
        dataRemocao: m.dataRemocao,
      });

      if (item.status === 'ativa' && lp.id !== undefined) {
        // Restore today's checked doses if present in legacy medicacoesAplicadas
        const batch = writeBatch(db);
        let hasBatch = false;
        for (let h = 0; h < 24; h++) {
          const legacyKey = `${lp.id}-${m.nome}-${h}`;
          if (legacyChecks[legacyKey]) {
            const adminId = `${todayKey}_${newPatId}_${medId}_${h}`;
            batch.set(doc(db, 'administrations', adminId), {
              patientId: newPatId,
              ownerId: user.uid,
              authorizedUids,
              dayKey: todayKey,
              medId,
              medNome: clampStr(m.nome, FIELD_LIMITS.medNomeMax),
              hora: h,
              applied: true,
              appliedBy: user.uid,
              appliedByName: clampStr(user.displayName || user.email || 'Importação', 120),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            hasBatch = true;
          }
        }
        if (hasBatch) {
          await batch.commit();
        }
      }
    }

    for (const ev of lp.parametros || []) {
      await createEvaluationRecord(fakePatient, user, {
        dataHora: ev.dataHora || new Date().toLocaleString('pt-BR'),
        periodo: normalizePeriodo(ev.periodo),
        fc: ev.fc,
        fr: ev.fr,
        temp: ev.temp,
        tpc: ev.tpc,
        pa: ev.pa,
        peso: ev.peso,
        glicemia: ev.glicemia,
        hidratacao: ev.hidratacao,
        mucosas: ev.mucosas,
        alimentacao: ev.alimentacao,
        tipoAlimento: ev.tipoAlimento,
        ingestaoHidrica: ev.ingestaoHidrica,
        miccao: ev.miccao,
        defecacao: ev.defecacao,
        vomito: ev.vomito,
        diarreia: ev.diarreia,
        dispneia: ev.dispneia,
        tosse: ev.tosse,
        secrecao: ev.secrecao,
        atitude: ev.atitude,
        deambulacao: ev.deambulacao,
        dor: ev.dor,
        evolucaoSintomas: ev.evolucaoSintomas,
        obs: ev.obs,
      });
    }

    importedCount++;
  }

  return { importedPatients: importedCount };
}
