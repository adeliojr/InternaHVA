import type { CareLevel, SpeciesType } from '../types/vet';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'adeliojr@gmail.com';
export const DEFAULT_SETTINGS_DOC_ID = 'hva_main_settings';

export const VETERINARIOS_HVA: string[] = [
  'Dr. Adélio Gurgel do Amaral Junior',
  'Dra. Kalinca Gromboni',
  'Dra. Laiandra Orefice Negrão',
  'Dr. Leonardo Gonçalves de Oliveira',
  'Dra. Lorena Ortega Silvestre',
  'Dra. Luana Campos de Pieri',
  'Dr. Luis Antonio Villas Boas',
  'Dr. Marco Cesar Toni Moraes',
  'Dra. Taine Elia de Oliveira',
  'Dr. Vinícius Camargo Fração',
];

export const MEDICAMENTOS_SUGESTAO: string[] = [
  'Amoxicilina',
  'Ampicilina',
  'Cefalexina',
  'Ceftriaxona',
  'Cerenia',
  'Enrofloxacina',
  'Eritropoetina',
  'Filgrastim',
  'Metronidazol',
  'Dipirona',
  'Meloxicam',
  'Carprofeno',
  'Tramadol',
  'Morfina',
  'Gabapentina',
  'Omeprazol',
  'Ranitidina',
  'Metoclopramida',
  'Maropitant',
  'Ondansetrona',
  'Prednisolona',
  'Dexametasona',
  'Furosemida',
  'Espironolactona',
  'Sucralfato',
  'Transamin',
  'Ringer Lactato',
  'Soro Fisiológico 0,9%',
  'Glicose 5%',
  'Vitamina K',
  'Complexo B',
  'Heparina',
];

export const FLUIDOS_SUGESTAO: string[] = [
  'Soro Fisiológico 0.9%',
  'Soro Glicosado 5%',
  'Ringer Lactato',
  'Ringer Simples',
  'Solução Hipertônica 7.5%',
];

export const VIAS_ADMINISTRACAO: { value: string; label: string }[] = [
  { value: 'IV', label: 'Intravenosa (IV)' },
  { value: 'VO', label: 'Via Oral (VO)' },
  { value: 'SC', label: 'Subcutânea (SC)' },
  { value: 'IM', label: 'Intramuscular (IM)' },
  { value: 'Tópica', label: 'Tópica' },
  { value: 'Otológica', label: 'Via Otológica' },
  { value: 'Oftálmica', label: 'Via Oftálmica' },
  { value: 'Inalação', label: 'Inalação' },
  { value: 'Procedimento', label: 'Procedimento' },
];

export const SINTOMAS_PADRAO: string[] = [
  'Vômito',
  'Diarreia',
  'Anorexia',
  'Apatia',
  'Dispneia',
  'Tosse',
  'Dor',
  'Claudicação',
  'Convulsão',
  'Secreção Ocular',
  'Secreção Nasal',
  'Prurido',
  'Hematúria',
  'Disúria',
  'Prostração',
  'Tremores',
];

export const NIVEIS_ASSISTENCIA: Record<
  CareLevel,
  { label: string; shortLabel: string; description: string; dotClass: string; textClass: string }
> = {
  1: {
    label: 'Nível 1',
    shortLabel: 'Estável',
    description: 'Monitoramento padrão de rotina',
    dotClass: 'nivel-1',
    textClass: 'text-emerald-800',
  },
  2: {
    label: 'Nível 2',
    shortLabel: 'Moderado',
    description: 'Acompanhamento intermediário frequente',
    dotClass: 'nivel-2',
    textClass: 'text-amber-800',
  },
  3: {
    label: 'Nível 3',
    shortLabel: 'Crítico',
    description: 'Paciente crítico com vigilância contínua',
    dotClass: 'nivel-3',
    textClass: 'text-rose-800',
  },
  4: {
    label: 'Nível 4',
    shortLabel: 'UTI - Intensivismo',
    description: 'Unidade de terapia intensiva e suporte máximo',
    dotClass: 'nivel-4',
    textClass: 'text-slate-900',
  },
};

export const REFERENCIAS_ESPECIE: Record<
  SpeciesType,
  { fc: [number, number]; fr: [number, number]; temp: [number, number]; label: string }
> = {
  Canina: {
    fc: [60, 140],
    fr: [10, 30],
    temp: [37.5, 39.2],
    label: 'Referência (Canina): FC 60–140 bpm · FR 10–30 mpm · Temp 37,5–39,2°C',
  },
  Felina: {
    fc: [140, 220],
    fr: [20, 30],
    temp: [38.0, 39.2],
    label: 'Referência (Felina): FC 140–220 bpm · FR 20–30 mpm · Temp 38,0–39,2°C',
  },
  Silvestres: {
    fc: [80, 260],
    fr: [15, 50],
    temp: [36.5, 40.0],
    label: 'Referência variável conforme espécie silvestre',
  },
  Outras: {
    fc: [60, 200],
    fr: [12, 40],
    temp: [37.0, 39.5],
    label: 'Referência variável conforme espécie',
  },
};

export interface ClinicalParamDefinition {
  key:
    | 'alimentacao'
    | 'tipoAlimento'
    | 'ingestaoHidrica'
    | 'miccao'
    | 'defecacao'
    | 'vomito'
    | 'diarreia'
    | 'dispneia'
    | 'tosse'
    | 'secrecao'
    | 'atitude'
    | 'deambulacao'
    | 'dor';
  title: string;
  defaultLabel: string;
  options: string[];
}

export const PARAMETROS_CLICAVEIS: ClinicalParamDefinition[] = [
  {
    key: 'alimentacao',
    title: 'Alimentação',
    defaultLabel: 'Normal',
    options: [
      'Jejum',
      'Não se alimentou',
      'Se alimentou forçado por sonda',
      'Se alimentou forçado',
      'Se alimentou com ajuda',
      'Se alimentou pouco',
      'Se alimentou normalmente',
      'Se alimentou muito bem',
    ],
  },
  {
    key: 'tipoAlimento',
    title: 'Tipo de Alimento',
    defaultLabel: 'Não informado',
    options: [
      'Ração',
      'Sachê',
      'Ração com sachê',
      'Patê',
      'Ração com patê',
      'Alimento caseiro',
      'Alimento hipercalórico',
    ],
  },
  {
    key: 'ingestaoHidrica',
    title: 'Ingestão Hídrica',
    defaultLabel: 'Normal',
    options: [
      'Jejum',
      'Não bebeu água',
      'Bebeu água forçada pela sonda',
      'Bebeu água forçada',
      'Bebeu água com ajuda',
      'Bebeu pouca água',
      'Bebeu água normalmente',
      'Polidipsia',
    ],
  },
  {
    key: 'miccao',
    title: 'Micção',
    defaultLabel: 'Normal',
    options: [
      'Não urinou',
      'Urinou por sonda uretral',
      'Urinou com ajuda',
      'Urinou pouco',
      'Urinou normalmente',
      'Poliúria',
      'Hematúria',
      'Disúria',
    ],
  },
  {
    key: 'defecacao',
    title: 'Defecação',
    defaultLabel: 'Normal',
    options: [
      'Não defecou',
      'Defecou pouco',
      'Defecou normalmente',
      'Defecou após intervenção',
      'Fezes pastosas',
      'Fezes líquidas',
      'Fezes ressecadas',
      'Hematoquezia',
      'Melena',
    ],
  },
  {
    key: 'vomito',
    title: 'Vômito',
    defaultLabel: 'Ausente',
    options: [
      'Ausente',
      'Vomitou 1x',
      'Vomitou 2-3x',
      'Vomitou >3x',
      'Vômito bilioso',
      'Vômito alimentar',
      'Vômito com sangue',
    ],
  },
  {
    key: 'diarreia',
    title: 'Diarreia',
    defaultLabel: 'Ausente',
    options: [
      'Ausente',
      'Fezes amolecidas',
      'Diarreia leve',
      'Diarreia moderada',
      'Diarreia intensa',
      'Diarreia sanguinolenta',
    ],
  },
  {
    key: 'dispneia',
    title: 'Dispneia',
    defaultLabel: 'Ausente',
    options: ['Ausente', 'Dispneia leve', 'Dispneia moderada', 'Dispneia intensa', 'Ortopneia'],
  },
  {
    key: 'tosse',
    title: 'Tosse',
    defaultLabel: 'Ausente',
    options: ['Ausente', 'Tosse ocasional', 'Tosse frequente', 'Tosse produtiva', 'Tosse seca'],
  },
  {
    key: 'secrecao',
    title: 'Secreção',
    defaultLabel: 'Ausente',
    options: [
      'Ausente',
      'Secreção nasal serosa',
      'Secreção nasal mucopurulenta',
      'Secreção ocular',
      'Secreção oral',
    ],
  },
  {
    key: 'atitude',
    title: 'Atitude',
    defaultLabel: 'Normal',
    options: ['Alerta e responsivo', 'Quieto mas responsivo', 'Apático', 'Prostrado', 'Comatoso'],
  },
  {
    key: 'deambulacao',
    title: 'Deambulação',
    defaultLabel: 'Normal',
    options: [
      'Deambulando normalmente',
      'Claudicação leve',
      'Claudicação moderada',
      'Não deambula',
      'Ataxia',
      'Paresia',
      'Paralisia',
    ],
  },
  {
    key: 'dor',
    title: 'Dor',
    defaultLabel: 'Ausente',
    options: ['Ausente', 'Dor leve', 'Dor moderada', 'Dor intensa', 'Vocalização de dor'],
  },
];
