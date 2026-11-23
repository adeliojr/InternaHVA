/**
 * Security Rules Verification Suite (Dirty Dozen Adversarial Payloads)
 * Designed for @firebase/rules-unit-testing against Firestore Emulator.
 */
export interface RulesTestEnvironment {
  unauthenticatedContext(): {
    firestore(): {
      collection(name: string): {
        doc(id: string): {
          get(): Promise<unknown>;
        };
      };
    };
  };
  authenticatedContext(
    uid: string,
    tokenOptions: { email: string; email_verified: boolean }
  ): {
    firestore(): {
      collection(name: string): {
        get(): Promise<unknown>;
        doc(id: string): {
          set(data: Record<string, unknown>): Promise<unknown>;
          update(data: Record<string, unknown>): Promise<unknown>;
          collection(sub: string): {
            doc(subId: string): {
              get(): Promise<unknown>;
            };
          };
        };
      };
    };
  };
}

export interface DirtyDozenScenario {
  id: number;
  name: string;
  expected: 'PERMISSION_DENIED';
  run: (env: RulesTestEnvironment) => Promise<void>;
}

export const dirtyDozenScenarios: DirtyDozenScenario[] = [
  {
    id: 1,
    name: 'Unauthenticated Patient Read/Write',
    expected: 'PERMISSION_DENIED',
    run: async (env) => {
      const db = env.unauthenticatedContext().firestore();
      await db.collection('patients').doc('pat_1').get();
    },
  },
  {
    id: 2,
    name: 'Unverified Email Spoofing as Admin',
    expected: 'PERMISSION_DENIED',
    run: async (env) => {
      const db = env
        .authenticatedContext('spoof_uid', {
          email: 'adeliojr@gmail.com',
          email_verified: false,
        })
        .firestore();
      await db.collection('patients').get();
    },
  },
  {
    id: 3,
    name: 'Self-Assigned Admin Role on User Registration',
    expected: 'PERMISSION_DENIED',
    run: async (env) => {
      const db = env
        .authenticatedContext('vet_1', { email: 'vet1@clinic.com', email_verified: true })
        .firestore();
      await db.collection('users').doc('vet_1').set({
        uid: 'vet_1',
        displayName: 'Vet Um',
        role: 'admin',
      });
    },
  },
  {
    id: 4,
    name: 'Shadow / Ghost Field Injection on Patient Create',
    expected: 'PERMISSION_DENIED',
    run: async (env) => {
      const db = env
        .authenticatedContext('vet_1', { email: 'vet1@clinic.com', email_verified: true })
        .firestore();
      await db.collection('patients').doc('pat_shadow').set({
        ownerId: 'vet_1',
        authorizedUids: ['vet_1'],
        nome: 'Rex',
        especie: 'Canina',
        peso: 12.5,
        indocil: false,
        tutorNome: 'Carlos',
        veterinario: 'Dra. Lorena',
        baia: '01',
        nivelAssistencia: 2,
        sintomasIniciais: [],
        dataInternacao: '23/11/2026, 09:00:00',
        status: 'internado',
        isVerified: true,
      });
    },
  },
  {
    id: 5,
    name: 'Client-Spoofed Timestamp on Create',
    expected: 'PERMISSION_DENIED',
    run: async (env) => {
      const db = env
        .authenticatedContext('vet_1', { email: 'vet1@clinic.com', email_verified: true })
        .firestore();
      await db.collection('patients').doc('pat_time').set({
        ownerId: 'vet_1',
        authorizedUids: ['vet_1'],
        nome: 'Rex',
        especie: 'Canina',
        peso: 12.5,
        indocil: false,
        tutorNome: 'Carlos',
        veterinario: 'Dra. Lorena',
        baia: '01',
        nivelAssistencia: 2,
        sintomasIniciais: [],
        dataInternacao: '23/11/2026, 09:00:00',
        status: 'internado',
        createdAt: new Date('2020-01-01T00:00:00Z'),
        updatedAt: new Date('2020-01-01T00:00:00Z'),
      });
    },
  },
  {
    id: 6,
    name: 'Owner Hijacking on Create',
    expected: 'PERMISSION_DENIED',
    run: async (env) => {
      const db = env
        .authenticatedContext('vet_1', { email: 'vet1@clinic.com', email_verified: true })
        .firestore();
      await db.collection('patients').doc('pat_hijack').set({
        ownerId: 'vet_other',
        authorizedUids: ['vet_1'],
        nome: 'Mia',
        especie: 'Felina',
        peso: 4.1,
        indocil: false,
        tutorNome: 'Ana',
        veterinario: 'Dra. Lorena',
        baia: '02',
        nivelAssistencia: 1,
        sintomasIniciais: [],
        dataInternacao: '23/11/2026, 09:00:00',
        status: 'internado',
      });
    },
  },
  {
    id: 7,
    name: 'ID Poisoning on Patient Document Path',
    expected: 'PERMISSION_DENIED',
    run: async (env) => {
      const db = env
        .authenticatedContext('vet_1', { email: 'vet1@clinic.com', email_verified: true })
        .firestore();
      await db.collection('patients').doc('bad$id!').set({
        ownerId: 'vet_1',
        authorizedUids: ['vet_1'],
        nome: 'Thor',
      });
    },
  },
  {
    id: 8,
    name: 'Cross-Tenant Tutor PII Read',
    expected: 'PERMISSION_DENIED',
    run: async (env) => {
      const db = env
        .authenticatedContext('vet_2', { email: 'vet2@clinic.com', email_verified: true })
        .firestore();
      await db.collection('patients').doc('pat_1').collection('private').doc('contact').get();
    },
  },
  {
    id: 9,
    name: 'Blanket List Scraping Without Query Filter',
    expected: 'PERMISSION_DENIED',
    run: async (env) => {
      const db = env
        .authenticatedContext('vet_2', { email: 'vet2@clinic.com', email_verified: true })
        .firestore();
      await db.collection('patients').get();
    },
  },
  {
    id: 10,
    name: 'Terminal State Bypass on Discharged Patient',
    expected: 'PERMISSION_DENIED',
    run: async (env) => {
      const db = env
        .authenticatedContext('vet_1', { email: 'vet1@clinic.com', email_verified: true })
        .firestore();
      await db.collection('patients').doc('pat_discharged').update({
        baia: '99',
      });
    },
  },
  {
    id: 11,
    name: 'Oversized Diagnostic String (Denial of Wallet)',
    expected: 'PERMISSION_DENIED',
    run: async (env) => {
      const db = env
        .authenticatedContext('vet_1', { email: 'vet1@clinic.com', email_verified: true })
        .firestore();
      await db.collection('patients').doc('pat_big').set({
        ownerId: 'vet_1',
        authorizedUids: ['vet_1'],
        nome: 'Bob',
        especie: 'Canina',
        peso: 10,
        indocil: false,
        tutorNome: 'Maria',
        veterinario: 'Dra. Lorena',
        baia: '03',
        nivelAssistencia: 2,
        diagnostico: 'A'.repeat(2500),
        sintomasIniciais: [],
        dataInternacao: '23/11/2026, 09:00:00',
        status: 'internado',
      });
    },
  },
  {
    id: 12,
    name: 'Orphaned Administration Write Without Valid Parent Patient',
    expected: 'PERMISSION_DENIED',
    run: async (env) => {
      const db = env
        .authenticatedContext('vet_1', { email: 'vet1@clinic.com', email_verified: true })
        .firestore();
      await db.collection('administrations').doc('adm_orphan').set({
        patientId: 'non_existent_patient',
        ownerId: 'vet_1',
        authorizedUids: ['vet_1'],
        dayKey: '2026-11-23',
        medId: 'med_1',
        medNome: 'Dipirona',
        hora: 9,
        applied: true,
        appliedBy: 'vet_1',
        appliedByName: 'Vet Um',
      });
    },
  },
];
