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
import { DEFAULT_HIGH_COST_TABLE } from '../constants/highCostCatalog';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import {
  FIELD_LIMITS,
  type AdministrationRecord,
  type CareLevel,
  type EvaluationRecord,
  type HighCostMedicationConfig,
  type HighCostPriceTier,
  type HighCostPricingMode,
  type HighCostThresholdMode,
  type HighCostUnit,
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

let idCounter = 0;

function makeDocId(prefix: string): string {
  idCounter = (idCounter + 1) % 100000;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${idCounter}_${rand}`;
}

function parsePositiveWeight(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? Math.min(2000, Math.max(0.05, val)) : 1;
  }
  if (typeof val === 'string') {
    const num = Number(val.trim().replace(',', '.'));
    return Number.isFinite(num) && num > 0 ? Math.min(2000, Math.max(0.05, num)) : 1;
  }
  return 1;
}

function parseSafeHour(val: unknown, fallback = 9): number {
  let num = NaN;
  if (typeof val === 'number') {
    num = val;
  } else if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.includes(':')) {
      num = parseInt(trimmed.split(':')[0], 10);
    } else if (trimmed !== '') {
      num = Number(trimmed);
    }
  }
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(23, Math.round(num)));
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

    // Sync high-cost medication configs under this settings workspace
    const hcSnap = await getDocs(
      collection(db, 'hospitalSettings', settingId, 'highCostMedications')
    );
    for (const hcDoc of hcSnap.docs) {
      const hcData = hcDoc.data();
      const hcOwner = String(hcData.ownerId ?? ownerId);
      const hcExisting = Array.isArray(hcData.authorizedUids)
        ? (hcData.authorizedUids as string[])
        : [];
      const merged = sanitizeAuthorizedUids([...hcExisting, ...cleanUids], hcOwner);
      await updateDoc(doc(db, 'hospitalSettings', settingId, 'highCostMedications', hcDoc.id), {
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
    raca: clampStr(input.raca, FIELD_LIMITS.racaMax) || '-',
    idade: clampStr(input.idade, FIELD_LIMITS.idadeMax) || '-',
    peso: parsePositiveWeight(input.peso),
    sexo: clampStr(input.sexo, FIELD_LIMITS.sexoMax) || '-',
    indocil: Boolean(input.indocil),
    tutorNome: clampStr(input.tutorNome, FIELD_LIMITS.tutorNomeMax) || '-',
    veterinario: clampStr(input.veterinario, FIELD_LIMITS.veterinarioMax) || '-',
    baia: clampStr(input.baia, FIELD_LIMITS.baiaMax) || '-',
    nivelAssistencia: ([1, 2, 3, 4].includes(Number(input.nivelAssistencia))
      ? Number(input.nivelAssistencia)
      : 1) as CareLevel,
    diagnostico: clampStr(input.diagnostico, FIELD_LIMITS.diagnosticoMax) || '-',
    pertences: clampStr(input.pertences, FIELD_LIMITS.pertencesMax),
    sintomasIniciais: cleanSintomas,
    dataInternacao:
      clampStr(input.dataInternacao, 60) || new Date().toLocaleString('pt-BR').slice(0, 60),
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
      telefone: clampStr(input.telefone, FIELD_LIMITS.telefoneMax) || '-',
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
    nome: clampStr(input.nome, FIELD_LIMITS.medNomeMax) || 'Medicação',
    dose: clampStr(input.dose, FIELD_LIMITS.medDoseMax) || '-',
    intervalo: clampStr(input.intervalo, 30) || '24',
    via: clampStr(input.via, 50) || 'IV',
    horarioInicial: parseSafeHour(input.horarioInicial, 9),
    status: 'ativa',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const cleanDataInicio = clampStr(input.dataInicio, 30);
  if (cleanDataInicio) payload.dataInicio = cleanDataInicio;
  const cleanFluido = clampStr(input.medicacoesFluido, FIELD_LIMITS.medFluidoMax);
  if (cleanFluido) {
    payload.medicacoesFluido = cleanFluido;
  }

  try {
    const medRef = doc(db, 'patients', patient.id, 'medications', medId);
    await setDoc(medRef, payload);
    if (input.status === 'removida') {
      await updateDoc(medRef, {
        status: 'removida',
        dataRemocao:
          clampStr(input.dataRemocao, 60) || new Date().toLocaleString('pt-BR').slice(0, 60),
        updatedAt: serverTimestamp(),
      });
    }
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
    dataHora: clampStr(input.dataHora, 60) || new Date().toLocaleString('pt-BR').slice(0, 60),
    periodo: input.periodo,
  };
  const opt20: (keyof EvaluationInput)[] = ['fc', 'fr', 'temp', 'tpc', 'pa', 'peso', 'glicemia'];
  opt20.forEach((k) => {
    const val = input[k] as unknown;
    if (val !== undefined && val !== null) {
      const cleaned = clampStr(String(val), 20);
      if (cleaned !== '') out[k] = cleaned;
    }
  });
  const opt60: (keyof EvaluationInput)[] = ['hidratacao', 'mucosas'];
  opt60.forEach((k) => {
    const val = input[k] as unknown;
    if (val !== undefined && val !== null) {
      const cleaned = clampStr(String(val), 60);
      if (cleaned !== '') out[k] = cleaned;
    }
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
    const val = input[k] as unknown;
    if (val !== undefined && val !== null) {
      const cleaned = clampStr(String(val), 80);
      if (cleaned !== '') out[k] = cleaned;
    }
  });
  if (
    input.evolucaoSintomas &&
    typeof input.evolucaoSintomas === 'object' &&
    !Array.isArray(input.evolucaoSintomas)
  ) {
    const cleanMap: Record<string, string> = {};
    Object.entries(input.evolucaoSintomas)
      .slice(0, 30)
      .forEach(([k, v]) => {
        const cleanK = clampStr(k, 100);
        const cleanV = v !== undefined && v !== null ? clampStr(String(v), 40) : '';
        if (cleanK && cleanV) cleanMap[cleanK] = cleanV;
      });
    if (Object.keys(cleanMap).length > 0) out.evolucaoSintomas = cleanMap;
  }
  const cleanObs = clampStr(input.obs, FIELD_LIMITS.evalObsMax);
  if (cleanObs !== '') {
    out.obs = cleanObs;
  }
  const cleanReg = clampStr(input.registradoPor, 120);
  if (cleanReg !== '') {
    out.registradoPor = cleanReg;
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
  nivelAssistencia?: number | string;
  nome?: string;
  especie?: string;
  raca?: string;
  idade?: string;
  peso?: number | string;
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
  status?: string;
  dataDesfecho?: string;
  foiEutanasia?: boolean;
  obito?: { dataHora?: string; foiEutanasia?: boolean };
  sintomasIniciais?: unknown[];
  medicacoes?: LegacyMedication[];
  historicoMedicacoes?: LegacyMedication[];
  parametros?: LegacyEvaluation[];
}

export interface LegacyImportResult {
  totalInFile: number;
  importedPatients: number;
  skippedDuplicates: number;
  failedPatients: { nome: string; reason: string }[];
}

function buildPatientSignature(nome: string, baia: string, dataInternacao: string): string {
  return `${nome.trim().toLowerCase()}|${baia.trim().toLowerCase()}|${dataInternacao.trim()}`;
}

export async function importLegacyBackupToFirestore(
  user: User,
  teamUids: string[],
  rawJson: string,
  options?: {
    existingPatients?: PatientRecord[];
    skipDuplicates?: boolean;
  }
): Promise<LegacyImportResult> {
  const parsed = JSON.parse(rawJson) as
    | LegacyPatient[]
    | {
        pacientes?: LegacyPatient[];
        dados?: { pacientes?: LegacyPatient[] };
        medicacoesAplicadas?: Record<string, boolean>;
        horarioInicialMedicacoes?: number;
      };

  const legacyPatients: LegacyPatient[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed.pacientes)
      ? parsed.pacientes
      : Array.isArray(parsed.dados?.pacientes)
        ? parsed.dados.pacientes
        : [];

  const legacyChecks =
    !Array.isArray(parsed) && parsed.medicacoesAplicadas ? parsed.medicacoesAplicadas : {};
  const fallbackHour =
    !Array.isArray(parsed) && parsed.horarioInicialMedicacoes !== undefined
      ? parseSafeHour(parsed.horarioInicialMedicacoes, 9)
      : 9;

  const skipDuplicates = options?.skipDuplicates ?? true;
  const existingSignatures = new Set(
    (options?.existingPatients || []).map((p) =>
      buildPatientSignature(p.nome, p.baia, p.dataInternacao)
    )
  );

  let importedCount = 0;
  let skippedDuplicates = 0;
  const failedPatients: { nome: string; reason: string }[] = [];

  const normalizeEspecie = (val?: string): SpeciesType => {
    const low = String(val || '').trim().toLowerCase();
    if (low.startsWith('fel') || low === 'gato' || low === 'gata') return 'Felina';
    if (low.startsWith('sil')) return 'Silvestres';
    if (low.startsWith('out')) return 'Outras';
    return 'Canina';
  };

  const normalizePeriodo = (val?: string): EvaluationRecord['periodo'] => {
    const norm = String(val || '')
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (norm === 'tarde') return 'Tarde';
    if (norm === 'noite') return 'Noite';
    if (norm === 'madrugada') return 'Madrugada';
    return 'Manhã';
  };

  const todayKey = formatarDataChave(new Date());

  for (const lp of legacyPatients) {
    if (!lp || typeof lp !== 'object') continue;
    const cleanNome = clampStr(lp.nome, FIELD_LIMITS.nomeMax) || 'Paciente';
    const cleanBaia = clampStr(lp.baia, FIELD_LIMITS.baiaMax) || '01';
    const rawDataInternacao = clampStr(lp.dataInternacao, 60);
    const sig = buildPatientSignature(cleanNome, cleanBaia, rawDataInternacao);

    if (skipDuplicates && rawDataInternacao && existingSignatures.has(sig)) {
      skippedDuplicates++;
      continue;
    }

    try {
      const cleanSintomas = Array.isArray(lp.sintomasIniciais)
        ? lp.sintomasIniciais
            .map((s) => (typeof s === 'string' ? s : String(s ?? '')))
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
      const cleanDataInternacao =
        rawDataInternacao || new Date().toLocaleString('pt-BR').slice(0, 60);
      const safePeso = parsePositiveWeight(lp.peso);
      const safeNivel = ([1, 2, 3, 4].includes(Number(lp.nivelAssistencia))
        ? Number(lp.nivelAssistencia)
        : 1) as CareLevel;
      const cleanTutor = clampStr(lp.tutorNome ?? lp.tutor, FIELD_LIMITS.tutorNomeMax) || 'Tutor';
      const cleanVet = clampStr(lp.veterinario, FIELD_LIMITS.veterinarioMax) || 'Equipe HVA';

      const newPatId = await createPatientRecord(user, teamUids, {
        nome: cleanNome,
        especie: normalizeEspecie(lp.especie),
        raca: clampStr(lp.raca, FIELD_LIMITS.racaMax) || '-',
        idade: clampStr(lp.idade, FIELD_LIMITS.idadeMax) || '-',
        peso: safePeso,
        sexo: clampStr(lp.sexo, FIELD_LIMITS.sexoMax) || '-',
        indocil: Boolean(lp.indocil),
        tutorNome: cleanTutor,
        telefone: clampStr(lp.telefone, FIELD_LIMITS.telefoneMax) || '-',
        veterinario: cleanVet,
        baia: cleanBaia,
        nivelAssistencia: safeNivel,
        diagnostico: clampStr(lp.diagnostico, FIELD_LIMITS.diagnosticoMax) || '-',
        pertences: clampStr(lp.pertences, FIELD_LIMITS.pertencesMax),
        sintomasIniciais: cleanSintomas,
        dataInternacao: cleanDataInternacao,
      });

      const authorizedUids = sanitizeAuthorizedUids(teamUids, user.uid);
      const fakePatient: PatientRecord = {
        id: newPatId,
        ownerId: user.uid,
        authorizedUids,
        nome: cleanNome,
        especie: normalizeEspecie(lp.especie),
        raca: clampStr(lp.raca, FIELD_LIMITS.racaMax) || '-',
        idade: clampStr(lp.idade, FIELD_LIMITS.idadeMax) || '-',
        peso: safePeso,
        sexo: clampStr(lp.sexo, FIELD_LIMITS.sexoMax) || '-',
        indocil: Boolean(lp.indocil),
        tutorNome: cleanTutor,
        veterinario: cleanVet,
        baia: cleanBaia,
        nivelAssistencia: safeNivel,
        diagnostico: clampStr(lp.diagnostico, FIELD_LIMITS.diagnosticoMax) || '-',
        pertences: clampStr(lp.pertences, FIELD_LIMITS.pertencesMax),
        sintomasIniciais: cleanSintomas,
        dataInternacao: cleanDataInternacao,
        status: 'internado',
      };

      const activeMeds = Array.isArray(lp.medicacoes) ? lp.medicacoes : [];
      const historyMeds = Array.isArray(lp.historicoMedicacoes) ? lp.historicoMedicacoes : [];
      const allMeds: { med: LegacyMedication; status: 'ativa' | 'removida' }[] = [
        ...activeMeds.map((m) => ({ med: m, status: 'ativa' as const })),
        ...historyMeds.map((m) => ({ med: m, status: 'removida' as const })),
      ];

      for (const item of allMeds) {
        const m = item.med;
        if (!m || typeof m !== 'object') continue;
        const medNome = clampStr(m.nome, FIELD_LIMITS.medNomeMax) || 'Medicação';
        const medId = await createMedicationRecord(fakePatient, user, {
          tipo: m.tipo === 'fluidoterapia' ? 'fluidoterapia' : 'medicacao',
          nome: medNome,
          dose: clampStr(String(m.dose ?? ''), FIELD_LIMITS.medDoseMax) || '-',
          intervalo: clampStr(String(m.intervalo ?? ''), 30) || '24',
          via: clampStr(m.via, 50) || 'IV',
          horarioInicial: parseSafeHour(m.horarioInicial, fallbackHour),
          dataInicio: clampStr(m.dataInicio, 30) || undefined,
          medicacoesFluido: clampStr(m.medicacoes, FIELD_LIMITS.medFluidoMax) || undefined,
          status: item.status,
          dataRemocao: clampStr(m.dataRemocao, 60) || undefined,
        });

        if (item.status === 'ativa' && lp.id !== undefined) {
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
                medNome,
                hora: h,
                applied: true,
                appliedBy: user.uid,
                appliedByName: clampStr(user.displayName || user.email, 120) || 'Importação',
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

      const evalList = Array.isArray(lp.parametros) ? lp.parametros : [];
      for (const ev of evalList) {
        if (!ev || typeof ev !== 'object') continue;
        await createEvaluationRecord(fakePatient, user, {
          dataHora: clampStr(ev.dataHora, 60) || new Date().toLocaleString('pt-BR').slice(0, 60),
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

      if (lp.status === 'alta' || lp.status === 'obito' || lp.obito) {
        const outcomeStatus = lp.status === 'alta' ? 'alta' : 'obito';
        const outcomeDate =
          clampStr(lp.dataDesfecho || lp.obito?.dataHora, 60) ||
          new Date().toLocaleString('pt-BR').slice(0, 60);
        await finalizePatientOutcome(
          newPatId,
          outcomeStatus,
          outcomeDate,
          Boolean(lp.foiEutanasia ?? lp.obito?.foiEutanasia)
        );
      }

      existingSignatures.add(sig);
      importedCount++;
    } catch (err) {
      const rawErr = err instanceof Error ? err.message : String(err);
      let friendly = rawErr;
      try {
        const parsedErr = JSON.parse(rawErr) as { error?: string; path?: string };
        if (parsedErr.error) {
          friendly = parsedErr.path ? `${parsedErr.error} (${parsedErr.path})` : parsedErr.error;
        }
      } catch {
        // Keep raw error string
      }
      failedPatients.push({ nome: cleanNome, reason: friendly });
    }
  }

  return {
    totalInFile: legacyPatients.length,
    importedPatients: importedCount,
    skippedDuplicates,
    failedPatients,
  };
}

// ===== Gestão de Medicamentos de Alto Custo =====

export function subscribeHighCostMedications(
  settingId: string,
  user: User,
  onData: (items: HighCostMedicationConfig[]) => void
): Unsubscribe {
  const admin = isAdminUser(user);
  const path = `hospitalSettings/${settingId}/highCostMedications`;
  const q = admin
    ? query(collection(db, 'hospitalSettings', settingId, 'highCostMedications'))
    : query(
        collection(db, 'hospitalSettings', settingId, 'highCostMedications'),
        where('authorizedUids', 'array-contains', user.uid)
      );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: HighCostMedicationConfig[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          const criterioRaw = String(data.criterio ?? 'sempre');
          const criterio: HighCostThresholdMode =
            criterioRaw === 'dose_maior' ||
            criterioRaw === 'dose_igual_maior' ||
            criterioRaw === 'total_maior'
              ? criterioRaw
              : 'sempre';
          const unitRaw = String(data.unidade ?? 'ml');
          const unidade: HighCostUnit =
            unitRaw === 'mg' ||
            unitRaw === 'ampola' ||
            unitRaw === 'ui' ||
            unitRaw === 'g'
              ? unitRaw
              : 'ml';

          const modeloRaw = String(data.modeloPreco ?? 'fixo');
          const modeloPreco: HighCostPricingMode =
            modeloRaw === 'faixa_peso' ||
            modeloRaw === 'faixa_volume' ||
            modeloRaw === 'excedente_volume'
              ? modeloRaw
              : 'fixo';

          const faixas: HighCostPriceTier[] = Array.isArray(data.faixas)
            ? data.faixas
                .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
                .slice(0, 20)
                .map((t) => ({
                  ate: Number(t.ate ?? 0),
                  label: String(t.label ?? ''),
                  valor: Number(t.valor ?? 0),
                  valorPercentual:
                    t.valorPercentual !== undefined ? Number(t.valorPercentual) : undefined,
                }))
            : [];

          return {
            id: d.id,
            settingId: String(data.settingId ?? settingId),
            ownerId: String(data.ownerId ?? ''),
            authorizedUids: Array.isArray(data.authorizedUids) ? data.authorizedUids : [],
            nome: String(data.nome ?? ''),
            aliases: data.aliases ? String(data.aliases) : undefined,
            criterio,
            volumeLimite: Number(data.volumeLimite ?? 0),
            unidade,
            modeloPreco,
            valorFixo: data.valorFixo !== undefined ? Number(data.valorFixo) : 0,
            valorPercentualFixo:
              data.valorPercentualFixo !== undefined ? Number(data.valorPercentualFixo) : 0,
            volumeFranquia: data.volumeFranquia !== undefined ? Number(data.volumeFranquia) : 0,
            faixas,
            observacao: data.observacao ? String(data.observacao) : undefined,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          };
        })
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
      onData(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export interface HighCostMedicationInput {
  nome: string;
  aliases?: string;
  criterio: HighCostThresholdMode;
  volumeLimite: number;
  unidade: HighCostUnit;
  modeloPreco?: HighCostPricingMode;
  valorFixo?: number;
  valorPercentualFixo?: number;
  volumeFranquia?: number;
  faixas?: HighCostPriceTier[];
  observacao?: string;
}

function sanitizeMoney(val: number | undefined): number {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Number(Math.min(100000, n).toFixed(2));
}

function sanitizePriceTiers(tiers?: HighCostPriceTier[]): HighCostPriceTier[] {
  if (!Array.isArray(tiers)) return [];
  return tiers
    .slice(0, 20)
    .map((t) => {
      const ate = Number(t.ate);
      const label = clampStr(t.label, 60);
      const valor = sanitizeMoney(t.valor);
      const valorPercentual =
        t.valorPercentual !== undefined ? sanitizeMoney(t.valorPercentual) : undefined;
      return {
        ate: Number.isFinite(ate) && ate >= 0 ? Math.min(100000, ate) : 0,
        label: label || `Até ${Number.isFinite(ate) ? ate : 0}`,
        valor,
        ...(valorPercentual !== undefined ? { valorPercentual } : {}),
      };
    })
    .filter((t) => t.label.length > 0)
    .sort((a, b) => a.ate - b.ate);
}

function buildHighCostMutableFields(input: HighCostMedicationInput): Record<string, unknown> {
  const safeVolume =
    input.criterio === 'sempre'
      ? 0
      : Math.max(0, Math.min(100000, Number(input.volumeLimite) || 0));
  const modeloPreco: HighCostPricingMode = input.modeloPreco || 'fixo';
  const cleanAliases = clampStr(input.aliases, FIELD_LIMITS.aliasesMax);
  const cleanObs = clampStr(input.observacao, FIELD_LIMITS.highCostObsMax);
  const safeFranquia = Math.max(
    0,
    Math.min(100000, Number(input.volumeFranquia ?? safeVolume) || 0)
  );
  const cleanFaixas = sanitizePriceTiers(input.faixas);

  return {
    nome: clampStr(input.nome, FIELD_LIMITS.medNomeMax) || 'Medicação',
    aliases: cleanAliases,
    criterio: input.criterio,
    volumeLimite: safeVolume,
    unidade: input.unidade,
    modeloPreco,
    valorFixo: sanitizeMoney(input.valorFixo),
    valorPercentualFixo: sanitizeMoney(input.valorPercentualFixo),
    volumeFranquia: safeFranquia,
    faixas: cleanFaixas,
    observacao: cleanObs,
  };
}

export async function createHighCostMedication(
  settingId: string,
  user: User,
  teamUids: string[],
  input: HighCostMedicationInput,
  customId?: string
): Promise<string> {
  const medConfigId = customId || makeDocId('hcmed');
  const path = `hospitalSettings/${settingId}/highCostMedications/${medConfigId}`;
  const authorizedUids = sanitizeAuthorizedUids(teamUids, user.uid);

  const payload: Record<string, unknown> = {
    settingId,
    ownerId: user.uid,
    authorizedUids,
    ...buildHighCostMutableFields(input),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(
      doc(db, 'hospitalSettings', settingId, 'highCostMedications', medConfigId),
      payload
    );
    return medConfigId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateHighCostMedication(
  settingId: string,
  medConfigId: string,
  input: HighCostMedicationInput
): Promise<void> {
  const path = `hospitalSettings/${settingId}/highCostMedications/${medConfigId}`;
  const payload: Record<string, unknown> = {
    ...buildHighCostMutableFields(input),
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(
      doc(db, 'hospitalSettings', settingId, 'highCostMedications', medConfigId),
      payload
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteHighCostMedication(
  settingId: string,
  medConfigId: string
): Promise<void> {
  const path = `hospitalSettings/${settingId}/highCostMedications/${medConfigId}`;
  try {
    await deleteDoc(doc(db, 'hospitalSettings', settingId, 'highCostMedications', medConfigId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function ensureDefaultHighCostMedications(
  settingId: string,
  user: User,
  teamUids: string[],
  existingRules: HighCostMedicationConfig[],
  forceRestoreMissing = false
): Promise<number> {
  if (!settingId) return 0;
  const seedFlagKey = `hva_hc_table_seeded_v1_${settingId}`;
  if (!forceRestoreMissing && typeof window !== 'undefined') {
    if (window.localStorage.getItem(seedFlagKey) === '1') {
      return 0;
    }
  }

  const existingNames = new Set(existingRules.map((r) => normalizeSearchText(r.nome)));
  const existingIds = new Set(existingRules.map((r) => r.id));

  let createdCount = 0;
  for (const preset of DEFAULT_HIGH_COST_TABLE) {
    const docId = `preset_${preset.presetKey}`;
    if (existingIds.has(docId) || existingNames.has(normalizeSearchText(preset.nome))) {
      continue;
    }
    await createHighCostMedication(
      settingId,
      user,
      teamUids,
      {
        nome: preset.nome,
        aliases: preset.aliases,
        criterio: preset.criterio,
        volumeLimite: preset.volumeLimite,
        unidade: preset.unidade,
        modeloPreco: preset.modeloPreco,
        valorFixo: preset.valorFixo,
        valorPercentualFixo: preset.valorPercentualFixo,
        volumeFranquia: preset.volumeFranquia,
        faixas: preset.faixas,
        observacao: preset.observacao,
      },
      docId
    );
    createdCount += 1;
  }

  if (typeof window !== 'undefined') {
    window.localStorage.setItem(seedFlagKey, '1');
  }
  return createdCount;
}

export interface HighCostUsageApplication {
  dayKey: string;
  hora: number;
  appliedByName: string;
}

export interface HighCostUsageEntry {
  key: string;
  patient: PatientRecord;
  med: MedicationRecord;
  rule: HighCostMedicationConfig;
  matchedInFluido: boolean;
  dosePrescrita: string;
  parsedDoseValue: number | null;
  appliedCount: number;
  totalEstimado: number | null;
  unidadeEstimada: string;
  valorUnitario: number | null;
  valorPercentualUnitario: number | null;
  valorTotal: number;
  valorPercentualTotal: number;
  faixaAplicadaLabel: string;
  applications: HighCostUsageApplication[];
  source: 'mapa' | 'prescricao';
}

function normalizeSearchText(val: string): string {
  return val
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function parseDateTextToDayKey(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  const brMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (brMatch) return `${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`;
  return null;
}

function timestampToDayKey(ts: unknown): string | null {
  if (!ts || typeof ts !== 'object') return null;
  const maybe = ts as { toDate?: () => Date };
  if (typeof maybe.toDate === 'function') {
    return formatarDataChave(maybe.toDate());
  }
  return null;
}

function normalizeDoseUnit(rawUnit: string): HighCostUnit | 'other' {
  const u = normalizeSearchText(rawUnit);
  if (u === 'ml' || u === 'mls') return 'ml';
  if (u === 'mg') return 'mg';
  if (u === 'amp' || u === 'ampola' || u === 'ampolas') return 'ampola';
  if (u === 'ui' || u === 'u.i' || u === 'u.i.' || u === 'u') return 'ui';
  if (u === 'g' || u === 'gr' || u === 'grama' || u === 'gramas') return 'g';
  return 'other';
}

function parseDoseForRule(
  doseStr: string,
  targetUnit: HighCostUnit
): { value: number | null; compatible: boolean; detectedUnit: string } {
  const clean = doseStr.trim();
  if (!clean) return { value: null, compatible: false, detectedUnit: '' };

  // Find all "<number> <optional unit>" tokens
  const regex = /(\d+(?:[.,]\d+)?)\s*([a-zA-ZÀ-ÿ.]+)?/g;
  const tokens: { value: number; unitRaw: string; normUnit: HighCostUnit | 'other' | null }[] = [];

  let match: RegExpExecArray | null = regex.exec(clean);
  while (match !== null) {
    const num = Number(match[1].replace(',', '.'));
    const unitRaw = match[2] || '';
    const normUnit = unitRaw ? normalizeDoseUnit(unitRaw) : null;
    if (Number.isFinite(num)) {
      tokens.push({ value: num, unitRaw, normUnit });
    }
    match = regex.exec(clean);
  }

  if (tokens.length === 0) {
    return { value: null, compatible: false, detectedUnit: '' };
  }

  // Prefer token matching the configured targetUnit
  const exactUnitToken = tokens.find((t) => t.normUnit === targetUnit);
  if (exactUnitToken) {
    return {
      value: exactUnitToken.value,
      compatible: true,
      detectedUnit: exactUnitToken.unitRaw || targetUnit,
    };
  }

  // If the dose string has a bare number without unit (e.g. "2,5")
  const unitlessToken = tokens.find((t) => t.normUnit === null);
  if (unitlessToken && tokens.every((t) => t.normUnit === null)) {
    return {
      value: unitlessToken.value,
      compatible: true,
      detectedUnit: targetUnit,
    };
  }

  // Different unit (e.g., prescribed in mg while rule is in ml)
  const first = tokens[0];
  return {
    value: first.value,
    compatible: false,
    detectedUnit: first.unitRaw,
  };
}

function medicationMatchesRule(
  med: MedicationRecord,
  rule: HighCostMedicationConfig
): { matched: boolean; inFluido: boolean } {
  const candidates = [
    rule.nome,
    ...(rule.aliases ? rule.aliases.split(/[,;]+/) : []),
  ]
    .map((s) => normalizeSearchText(s))
    .filter((s) => s.length >= 2);

  if (candidates.length === 0) return { matched: false, inFluido: false };

  const medNorm = normalizeSearchText(med.nome);
  for (const term of candidates) {
    if (medNorm === term || (term.length >= 3 && medNorm.includes(term))) {
      return { matched: true, inFluido: false };
    }
  }

  if (med.tipo === 'fluidoterapia' && med.medicacoesFluido) {
    const fluidoNorm = normalizeSearchText(med.medicacoesFluido);
    for (const term of candidates) {
      if (term.length >= 3 && fluidoNorm.includes(term)) {
        return { matched: true, inFluido: true };
      }
    }
  }

  return { matched: false, inFluido: false };
}

function pickTierForValue(
  tiers: HighCostPriceTier[],
  metric: number
): { tier: HighCostPriceTier; exceededMax: boolean } | null {
  if (tiers.length === 0) return null;
  const sorted = [...tiers].sort((a, b) => a.ate - b.ate);
  for (const t of sorted) {
    if (metric <= t.ate) {
      return { tier: t, exceededMax: false };
    }
  }
  return { tier: sorted[sorted.length - 1], exceededMax: true };
}

function calculateHighCostPricing(
  rule: HighCostMedicationConfig,
  patient: PatientRecord,
  parsedDose: { value: number | null; compatible: boolean },
  inFluido: boolean
): {
  valorUnitario: number | null;
  valorPercentualUnitario: number | null;
  faixaAplicadaLabel: string;
} {
  const modelo = rule.modeloPreco || 'fixo';
  const tiers = rule.faixas || [];

  if (modelo === 'fixo') {
    const val = Number(rule.valorFixo ?? 0);
    const pct = Number(rule.valorPercentualFixo ?? 0);
    return {
      valorUnitario: Number.isFinite(val) ? val : 0,
      valorPercentualUnitario: Number.isFinite(pct) ? pct : 0,
      faixaAplicadaLabel: val > 0 ? 'Valor fixo' : 'Sem valor cadastrado',
    };
  }

  if (modelo === 'faixa_peso') {
    const picked = pickTierForValue(tiers, patient.peso);
    if (!picked) {
      return {
        valorUnitario: null,
        valorPercentualUnitario: null,
        faixaAplicadaLabel: 'Sem faixas configuradas',
      };
    }
    return {
      valorUnitario: picked.tier.valor,
      valorPercentualUnitario: picked.tier.valorPercentual ?? 0,
      faixaAplicadaLabel: picked.exceededMax
        ? `${picked.tier.label} (peso ${patient.peso}kg)`
        : picked.tier.label,
    };
  }

  if (modelo === 'faixa_volume') {
    if (inFluido || parsedDose.value === null || !parsedDose.compatible) {
      return {
        valorUnitario: null,
        valorPercentualUnitario: null,
        faixaAplicadaLabel: `Conferir dose em ${rule.unidade}`,
      };
    }
    const picked = pickTierForValue(tiers, parsedDose.value);
    if (!picked) {
      return {
        valorUnitario: null,
        valorPercentualUnitario: null,
        faixaAplicadaLabel: 'Sem faixas configuradas',
      };
    }
    return {
      valorUnitario: picked.tier.valor,
      valorPercentualUnitario: picked.tier.valorPercentual ?? 0,
      faixaAplicadaLabel: picked.tier.label,
    };
  }

  // excedente_volume (ex.: Ceftriaxona - cobrar apenas a diferença acima de 5ml)
  if (inFluido || parsedDose.value === null || !parsedDose.compatible) {
    return {
      valorUnitario: null,
      valorPercentualUnitario: null,
      faixaAplicadaLabel: `Conferir dose em ${rule.unidade}`,
    };
  }

  const franquia = Number(rule.volumeFranquia ?? rule.volumeLimite ?? 0);
  const excedente = Number((parsedDose.value - franquia).toFixed(2));
  if (excedente <= 0) {
    return {
      valorUnitario: 0,
      valorPercentualUnitario: 0,
      faixaAplicadaLabel: `Dentro da franquia (≤ ${franquia} ${rule.unidade})`,
    };
  }

  const picked = pickTierForValue(tiers, excedente);
  if (!picked) {
    return {
      valorUnitario: null,
      valorPercentualUnitario: null,
      faixaAplicadaLabel: `Excedente: ${excedente} ${rule.unidade}`,
    };
  }

  return {
    valorUnitario: picked.tier.valor,
    valorPercentualUnitario: picked.tier.valorPercentual ?? 0,
    faixaAplicadaLabel: picked.tier.label,
  };
}

export async function queryHighCostMedicationUsage(
  user: User,
  allPatients: PatientRecord[],
  knownMedsByPatient: Record<string, MedicationRecord[]>,
  rules: HighCostMedicationConfig[],
  startDate: string,
  endDate: string,
  includeUncheckedPrescriptions = true
): Promise<HighCostUsageEntry[]> {
  if (rules.length === 0 || !startDate || !endDate || startDate > endDate) {
    return [];
  }

  const admin = isAdminUser(user);
  const admPath = 'administrations';
  let administrations: AdministrationRecord[] = [];

  try {
    const admQuery = admin
      ? query(
          collection(db, 'administrations'),
          where('dayKey', '>=', startDate),
          where('dayKey', '<=', endDate)
        )
      : query(
          collection(db, 'administrations'),
          where('authorizedUids', 'array-contains', user.uid)
        );

    const admSnap = await getDocs(admQuery);
    administrations = admSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          patientId: String(data.patientId ?? ''),
          ownerId: String(data.ownerId ?? ''),
          authorizedUids: Array.isArray(data.authorizedUids) ? data.authorizedUids : [],
          dayKey: String(data.dayKey ?? ''),
          medId: String(data.medId ?? ''),
          medNome: String(data.medNome ?? ''),
          hora: Number(data.hora ?? 0),
          applied: Boolean(data.applied),
          appliedBy: String(data.appliedBy ?? ''),
          appliedByName: String(data.appliedByName ?? ''),
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      })
      .filter((a) => a.applied && a.dayKey >= startDate && a.dayKey <= endDate);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, admPath);
  }

  // Group confirmed administrations by patientId + medId
  const adminsByPatientMed = new Map<string, AdministrationRecord[]>();
  const patientIdsWithAdmins = new Set<string>();
  administrations.forEach((adm) => {
    patientIdsWithAdmins.add(adm.patientId);
    const key = `${adm.patientId}::${adm.medId}`;
    const arr = adminsByPatientMed.get(key) || [];
    arr.push(adm);
    adminsByPatientMed.set(key, arr);
  });

  const patientMap = new Map<string, PatientRecord>();
  allPatients.forEach((p) => patientMap.set(p.id, p));

  const todayKey = formatarDataChave(new Date());

  // Determine which patients need medication inspection
  const targetPatientIds = new Set<string>(patientIdsWithAdmins);
  if (includeUncheckedPrescriptions) {
    allPatients.forEach((p) => {
      const admDate =
        parseDateTextToDayKey(p.dataInternacao) || timestampToDayKey(p.createdAt) || '0000-00-00';
      const endOutcome =
        p.status === 'internado'
          ? todayKey
          : parseDateTextToDayKey(p.dataDesfecho) || timestampToDayKey(p.updatedAt) || todayKey;
      if (admDate <= endDate && endOutcome >= startDate) {
        targetPatientIds.add(p.id);
      }
    });
  }

  // Fetch medications for any target patient not already subscribed in memory
  const medsMap: Record<string, MedicationRecord[]> = { ...knownMedsByPatient };
  const missingPatientIds = Array.from(targetPatientIds).filter((pid) => !medsMap[pid]);

  await Promise.all(
    missingPatientIds.map(async (pid) => {
      const medPath = `patients/${pid}/medications`;
      try {
        const medsQ = admin
          ? query(collection(db, 'patients', pid, 'medications'))
          : query(
              collection(db, 'patients', pid, 'medications'),
              where('authorizedUids', 'array-contains', user.uid)
            );
        const snap = await getDocs(medsQ);
        medsMap[pid] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            patientId: String(data.patientId ?? pid),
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
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, medPath);
      }
    })
  );

  const entries: HighCostUsageEntry[] = [];

  targetPatientIds.forEach((pid) => {
    const patient = patientMap.get(pid);
    if (!patient) return;
    const patMeds = medsMap[pid] || [];

    patMeds.forEach((med) => {
      const admList = (adminsByPatientMed.get(`${pid}::${med.id}`) || []).sort((a, b) =>
        a.dayKey === b.dayKey ? a.hora - b.hora : a.dayKey.localeCompare(b.dayKey)
      );
      const hasConfirmedAdmins = admList.length > 0;

      if (!hasConfirmedAdmins) {
        if (!includeUncheckedPrescriptions) return;
        const medStart =
          parseDateTextToDayKey(med.dataInicio) ||
          timestampToDayKey(med.createdAt) ||
          parseDateTextToDayKey(patient.dataInternacao) ||
          '0000-00-00';
        const medEnd =
          med.status === 'removida'
            ? parseDateTextToDayKey(med.dataRemocao) ||
              timestampToDayKey(med.updatedAt) ||
              todayKey
            : patient.status === 'internado'
              ? todayKey
              : parseDateTextToDayKey(patient.dataDesfecho) || todayKey;

        if (medStart > endDate || medEnd < startDate) {
          return;
        }
      }

      for (const rule of rules) {
        const matchInfo = medicationMatchesRule(med, rule);
        if (!matchInfo.matched) continue;

        const parsed = parseDoseForRule(med.dose, rule.unidade);
        const appliedCount = admList.length;
        const totalEstimado =
          !matchInfo.inFluido && parsed.value !== null && parsed.compatible && appliedCount > 0
            ? Number((parsed.value * appliedCount).toFixed(2))
            : null;

        let qualifies = false;
        if (rule.criterio === 'sempre') {
          qualifies = true;
        } else if (matchInfo.inFluido) {
          // For fluid therapy additives, dose represents infusion rate ml/h, so include so user can review
          qualifies = true;
        } else if (parsed.value !== null && parsed.compatible) {
          if (rule.criterio === 'dose_maior') {
            qualifies = parsed.value > rule.volumeLimite;
          } else if (rule.criterio === 'dose_igual_maior') {
            qualifies = parsed.value >= rule.volumeLimite;
          } else if (rule.criterio === 'total_maior') {
            const qtyToCompare =
              appliedCount > 0 ? parsed.value * appliedCount : parsed.value;
            qualifies = qtyToCompare > rule.volumeLimite;
          }
        }

        if (!qualifies) continue;

        const pricing = calculateHighCostPricing(rule, patient, parsed, matchInfo.inFluido);
        const valorTotal =
          pricing.valorUnitario !== null && appliedCount > 0
            ? Number((pricing.valorUnitario * appliedCount).toFixed(2))
            : 0;
        const valorPercentualTotal =
          pricing.valorPercentualUnitario !== null && appliedCount > 0
            ? Number((pricing.valorPercentualUnitario * appliedCount).toFixed(2))
            : 0;

        entries.push({
          key: `${pid}::${med.id}::${rule.id}`,
          patient,
          med,
          rule,
          matchedInFluido: matchInfo.inFluido,
          dosePrescrita: matchInfo.inFluido
            ? `${med.dose} ml/h (${med.medicacoesFluido || ''})`
            : med.dose,
          parsedDoseValue: matchInfo.inFluido ? null : parsed.value,
          appliedCount,
          totalEstimado,
          unidadeEstimada: parsed.detectedUnit || rule.unidade,
          valorUnitario: pricing.valorUnitario,
          valorPercentualUnitario: pricing.valorPercentualUnitario,
          valorTotal,
          valorPercentualTotal,
          faixaAplicadaLabel: pricing.faixaAplicadaLabel,
          applications: admList.map((a) => ({
            dayKey: a.dayKey,
            hora: a.hora,
            appliedByName: a.appliedByName,
          })),
          source: hasConfirmedAdmins ? 'mapa' : 'prescricao',
        });
        // Avoid duplicating same med across multiple overlapping rules
        break;
      }
    });
  });

  return entries.sort((a, b) => {
    if (b.appliedCount !== a.appliedCount) return b.appliedCount - a.appliedCount;
    return a.patient.nome.localeCompare(b.patient.nome, 'pt-BR');
  });
}
