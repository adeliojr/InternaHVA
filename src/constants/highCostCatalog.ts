import type {
  HighCostPriceTier,
  HighCostPricingMode,
  HighCostThresholdMode,
  HighCostUnit,
} from '../types/vet';

export interface HighCostPresetDefinition {
  presetKey: string;
  nome: string;
  aliases?: string;
  criterio: HighCostThresholdMode;
  volumeLimite: number;
  unidade: HighCostUnit;
  modeloPreco: HighCostPricingMode;
  valorFixo?: number;
  valorPercentualFixo?: number;
  volumeFranquia?: number;
  faixas?: HighCostPriceTier[];
  observacao?: string;
}

/**
 * Tabela oficial "MEDICAÇÕES ALTO CUSTO - INTERNAÇÃO" (HVA)
 */
export const DEFAULT_HIGH_COST_TABLE: HighCostPresetDefinition[] = [
  {
    presetKey: 'cerenia',
    nome: 'Cerenia',
    aliases: 'Maropitant',
    criterio: 'sempre',
    volumeLimite: 0,
    unidade: 'ml',
    modeloPreco: 'faixa_peso',
    faixas: [
      { ate: 5, label: 'Até 5kg', valor: 30, valorPercentual: 5.55 },
      { ate: 10, label: 'Até 10kg', valor: 40, valorPercentual: 5.1 },
      { ate: 15, label: 'Até 15kg', valor: 55, valorPercentual: 6.15 },
      { ate: 20, label: 'Até 20kg', valor: 65, valorPercentual: 5.7 },
      { ate: 30, label: 'Até 30kg', valor: 85, valorPercentual: 4.8 },
    ],
    observacao: 'Tabela por peso do paciente (até 30kg)',
  },
  {
    presetKey: 'eritropoetina',
    nome: 'Eritropoetina',
    aliases: 'Alfaepoetina, EPO',
    criterio: 'sempre',
    volumeLimite: 0,
    unidade: 'ui',
    modeloPreco: 'faixa_peso',
    faixas: [
      { ate: 5, label: 'Até 5kg', valor: 20, valorPercentual: 4.8 },
      { ate: 10, label: 'Até 10kg', valor: 30, valorPercentual: 6.6 },
      { ate: 15, label: 'Até 15kg', valor: 40, valorPercentual: 8.4 },
      { ate: 20, label: 'Até 20kg', valor: 45, valorPercentual: 8.7 },
      { ate: 30, label: 'Até 30kg', valor: 55, valorPercentual: 9.3 },
    ],
    observacao: 'Tabela por peso do paciente (até 30kg)',
  },
  {
    presetKey: 'filgrastim',
    nome: 'Filgrastim',
    aliases: 'Filgrastima',
    criterio: 'sempre',
    volumeLimite: 0,
    unidade: 'ml',
    modeloPreco: 'faixa_peso',
    faixas: [
      { ate: 5, label: 'Até 5kg', valor: 20, valorPercentual: 4.75 },
      { ate: 10, label: 'Até 10kg', valor: 30, valorPercentual: 6.51 },
      { ate: 15, label: 'Até 15kg', valor: 40, valorPercentual: 8.7 },
      { ate: 20, label: 'Até 20kg', valor: 50, valorPercentual: 10.89 },
      { ate: 30, label: 'Até 30kg', valor: 60, valorPercentual: 11.77 },
    ],
    observacao: 'Tabela por peso do paciente (até 30kg)',
  },
  {
    presetKey: 'ceftriaxona',
    nome: 'Ceftriaxona',
    criterio: 'dose_maior',
    volumeLimite: 5,
    unidade: 'ml',
    modeloPreco: 'excedente_volume',
    volumeFranquia: 5,
    faixas: [
      { ate: 1, label: '1 ml acima de 5ml', valor: 15, valorPercentual: 4.2 },
      { ate: 2, label: '2 ml acima de 5ml', valor: 20, valorPercentual: 5.4 },
      { ate: 3, label: '3 ml acima de 5ml', valor: 25, valorPercentual: 6.6 },
      { ate: 4, label: '4 ml acima de 5ml', valor: 30, valorPercentual: 7.8 },
      { ate: 999, label: 'O Frasco (> 9ml)', valor: 35, valorPercentual: 9.0 },
    ],
    observacao: 'Cobrar apenas a diferença acima de 5 ml por aplicação',
  },
  {
    presetKey: 'omeprazol',
    nome: 'Omeprazol',
    criterio: 'sempre',
    volumeLimite: 0,
    unidade: 'ml',
    modeloPreco: 'faixa_peso',
    faixas: [
      { ate: 5, label: 'Até 5kg', valor: 20, valorPercentual: 5.1 },
      { ate: 10, label: 'Até 10kg', valor: 30, valorPercentual: 7.2 },
      { ate: 15, label: 'Até 15kg', valor: 40, valorPercentual: 9.3 },
      { ate: 20, label: 'Até 20kg', valor: 50, valorPercentual: 11.4 },
      { ate: 30, label: 'Até 30kg', valor: 60, valorPercentual: 12.6 },
    ],
    observacao: 'Tabela por peso do paciente (até 30kg)',
  },
  {
    presetKey: 'transamin',
    nome: 'Transamin',
    aliases: 'Ácido Tranexâmico, Tranexâmico',
    criterio: 'sempre',
    volumeLimite: 0,
    unidade: 'ml',
    modeloPreco: 'faixa_volume',
    faixas: [
      { ate: 2.5, label: 'Até 2,5 ml', valor: 20, valorPercentual: 5.17 },
      { ate: 5, label: 'Até 5 ml', valor: 30, valorPercentual: 7.65 },
      { ate: 7.5, label: 'Até 7,5 ml', valor: 40, valorPercentual: 9.97 },
      { ate: 10, label: 'Até 10 ml', valor: 50, valorPercentual: 12.3 },
      { ate: 20, label: 'Até 20 ml', valor: 60, valorPercentual: 13.9 },
    ],
    observacao: 'Tabela por volume aplicado (ml)',
  },
  {
    presetKey: 'sucralfato',
    nome: 'Sucralfato',
    criterio: 'sempre',
    volumeLimite: 0,
    unidade: 'ml',
    modeloPreco: 'fixo',
    valorFixo: 0,
    valorPercentualFixo: 0,
    observacao: 'Incluído da tabela — definir valor na configuração',
  },
];
