export type SpeciesType = 'Canina' | 'Felina' | 'Silvestres' | 'Outras';
export type CareLevel = 1 | 2 | 3 | 4;
export type PatientStatus = 'internado' | 'alta' | 'obito';
export type MedicationType = 'medicacao' | 'fluidoterapia';
export type MedicationStatus = 'ativa' | 'removida';
export type ShiftPeriod = 'Manhã' | 'Tarde' | 'Noite' | 'Madrugada';

export interface PatientRecord {
  id: string;
  ownerId: string;
  authorizedUids: string[];
  nome: string;
  especie: SpeciesType;
  raca: string;
  idade: string;
  peso: number;
  sexo: string;
  indocil: boolean;
  tutorNome: string;
  veterinario: string;
  baia: string;
  nivelAssistencia: CareLevel;
  diagnostico: string;
  pertences: string;
  sintomasIniciais: string[];
  dataInternacao: string;
  status: PatientStatus;
  dataDesfecho?: string;
  foiEutanasia?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PatientPrivateTutor {
  patientId: string;
  ownerId: string;
  authorizedUids: string[];
  telefone: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MedicationRecord {
  id: string;
  patientId: string;
  ownerId: string;
  authorizedUids: string[];
  tipo: MedicationType;
  nome: string;
  dose: string;
  intervalo: string;
  via: string;
  horarioInicial: number;
  dataInicio?: string;
  medicacoesFluido?: string;
  status: MedicationStatus;
  dataRemocao?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EvaluationRecord {
  id: string;
  patientId: string;
  ownerId: string;
  authorizedUids: string[];
  dataHora: string;
  periodo: ShiftPeriod;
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
  registradoPor?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdministrationRecord {
  id: string;
  patientId: string;
  ownerId: string;
  authorizedUids: string[];
  dayKey: string;
  medId: string;
  medNome: string;
  hora: number;
  applied: boolean;
  appliedBy: string;
  appliedByName: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HospitalSettingsRecord {
  id: string;
  ownerId: string;
  horarioInicialMedicacoes: number;
  alarmesAtivos: boolean;
  authorizedUids: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type HighCostThresholdMode = 'sempre' | 'dose_maior' | 'dose_igual_maior' | 'total_maior';
export type HighCostUnit = 'ml' | 'mg' | 'ampola' | 'ui' | 'g';
export type HighCostPricingMode = 'fixo' | 'faixa_peso' | 'faixa_volume' | 'excedente_volume';

export interface HighCostPriceTier {
  ate: number;
  label: string;
  valor: number;
  valorPercentual?: number;
}

export interface HighCostMedicationConfig {
  id: string;
  settingId: string;
  ownerId: string;
  authorizedUids: string[];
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
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PatientBundle {
  patient: PatientRecord;
  telefone: string;
  medications: MedicationRecord[];
  evaluations: EvaluationRecord[];
}

export const FIELD_LIMITS = {
  nomeMax: 120,
  racaMax: 100,
  idadeMax: 60,
  sexoMax: 40,
  tutorNomeMax: 120,
  telefoneMax: 40,
  veterinarioMax: 150,
  baiaMax: 40,
  diagnosticoMax: 1000,
  pertencesMax: 500,
  sintomasMaxCount: 25,
  sintomaItemMax: 100,
  medNomeMax: 160,
  medDoseMax: 80,
  medFluidoMax: 300,
  aliasesMax: 200,
  highCostObsMax: 300,
  evalObsMax: 2000,
  authorizedUidsMax: 30,
} as const;
