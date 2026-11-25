import { jsPDF } from 'jspdf';
import { REFERENCIAS_ESPECIE } from '../constants/clinical';
import type {
  AdministrationRecord,
  EvaluationRecord,
  MedicationRecord,
  PatientRecord,
  ShiftPeriod,
} from '../types/vet';

export function formatarDataChave(data: Date): string {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

export function obterPeriodoPorHora(hora: number): ShiftPeriod {
  if (hora >= 6 && hora < 12) return 'Manhã';
  if (hora >= 12 && hora < 18) return 'Tarde';
  if (hora >= 18 && hora < 24) return 'Noite';
  return 'Madrugada';
}

export function obterPeriodoAtual(data: Date = new Date()): ShiftPeriod {
  return obterPeriodoPorHora(data.getHours());
}

export function horarioInicialEfetivo(
  medicacao: Pick<MedicationRecord, 'horarioInicial'> | undefined,
  horarioInicialGlobal = 9
): number {
  if (!medicacao || medicacao.horarioInicial === undefined || medicacao.horarioInicial === null) {
    return horarioInicialGlobal;
  }
  const n = Number(medicacao.horarioInicial);
  return Number.isNaN(n) ? horarioInicialGlobal : Math.max(0, Math.min(23, n));
}

export function calcularHorariosMedicacao(
  medicacao: Pick<MedicationRecord, 'intervalo' | 'horarioInicial' | 'tipo'>,
  horarioInicialGlobal = 9
): number[] {
  const horarioInicio = horarioInicialEfetivo(medicacao, horarioInicialGlobal);
  if (
    medicacao.tipo === 'fluidoterapia' ||
    medicacao.intervalo === 'dose-unica' ||
    medicacao.intervalo === '48'
  ) {
    return [horarioInicio];
  }
  const intervaloNum = parseInt(medicacao.intervalo, 10);
  if (Number.isNaN(intervaloNum) || intervaloNum <= 0) {
    return [horarioInicio];
  }
  const horarios: number[] = [];
  for (let i = 0; i < 24; i += intervaloNum) {
    horarios.push((horarioInicio + i) % 24);
  }
  return horarios.sort((a, b) => a - b);
}

export function parseDataHoraBr(dataHora: string): Date | null {
  if (!dataHora) return null;
  try {
    const match = dataHora.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,\s*|\s+)(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/);
    if (match) {
      return new Date(
        parseInt(match[3], 10),
        parseInt(match[2], 10) - 1,
        parseInt(match[1], 10),
        parseInt(match[4], 10),
        parseInt(match[5], 10),
        match[6] ? parseInt(match[6], 10) : 0
      );
    }
    const dateOnly = dataHora.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (dateOnly) {
      return new Date(
        parseInt(dateOnly[3], 10),
        parseInt(dateOnly[2], 10) - 1,
        parseInt(dateOnly[1], 10),
        0,
        0,
        0
      );
    }
  } catch {
    return null;
  }
  return null;
}

function getTimestampDate(ts: unknown): Date | null {
  if (!ts || typeof ts !== 'object') return null;
  const maybe = ts as { toDate?: () => Date; seconds?: number };
  if (typeof maybe.toDate === 'function') {
    const d = maybe.toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof maybe.seconds === 'number') {
    return new Date(maybe.seconds * 1000);
  }
  return null;
}

/**
 * Retorna o timestamp efetivo da avaliação em milissegundos para ordenação cronológica.
 * Corrige registros legados afetados pelo fuso UTC (quando salvos após 21h BRT com a data do dia seguinte).
 */
export function obterTimestampAvaliacao(ev: EvaluationRecord): number {
  const parsed = parseDataHoraBr(ev.dataHora);
  const created = getTimestampDate(ev.createdAt);
  if (parsed && created && parsed.getTime() - created.getTime() > 12 * 60 * 60 * 1000) {
    return created.getTime();
  }
  if (parsed) return parsed.getTime();
  if (created) return created.getTime();
  return 0;
}

export function extrairHoraAvaliacao(dataHora: string): number | null {
  if (!dataHora) return null;
  const match = dataHora.match(/(\d{1,2}):\d{2}/);
  if (!match) return null;
  const h = parseInt(match[1], 10);
  return Number.isNaN(h) ? null : h;
}

export function extrairDiaKeyAvaliacao(dataHora: string): string | null {
  const match = dataHora.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!match) return null;
  const dia = match[1].padStart(2, '0');
  const mes = match[2].padStart(2, '0');
  const ano = match[3];
  return `${ano}-${mes}-${dia}`;
}

export function tocarAlarmeSonoro(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const audioContext = new AudioCtx();
    for (let i = 0; i < 3; i++) {
      setTimeout(() => {
        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();
        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);
        oscillator.frequency.value = 800;
        oscillator.type = 'sine';
        gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.3);
        oscillator.start(audioContext.currentTime);
        oscillator.stop(audioContext.currentTime + 0.3);
      }, i * 400);
    }
  } catch {
    // Ignore audio context block when user hasn't interacted yet
  }
}

function gerarResumoConsolidado24h(
  parametros24h: EvaluationRecord[],
  paciente: PatientRecord
): string {
  const ordemPeriodos: ShiftPeriod[] = ['Manhã', 'Tarde', 'Noite', 'Madrugada'];
  const porPeriodo: Record<ShiftPeriod, EvaluationRecord[]> = {
    Manhã: [],
    Tarde: [],
    Noite: [],
    Madrugada: [],
  };

  parametros24h.forEach((p) => {
    if (p.periodo && porPeriodo[p.periodo]) {
      porPeriodo[p.periodo].push(p);
    }
  });

  const frasesPorPeriodo: string[] = [];

  ordemPeriodos.forEach((periodo) => {
    const avaliacoes = porPeriodo[periodo];
    if (avaliacoes.length === 0) return;

    const ultima = avaliacoes[avaliacoes.length - 1];
    const detalhes: string[] = [];
    const sintomasEvolucao: string[] = [];

    if (paciente.sintomasIniciais?.length && ultima.evolucaoSintomas) {
      paciente.sintomasIniciais.forEach((sintoma) => {
        const evolucao = ultima.evolucaoSintomas?.[sintoma];
        if (!evolucao) return;
        const sl = sintoma.toLowerCase();
        if (evolucao === 'Melhora') sintomasEvolucao.push(`apresentou melhora do quadro de ${sl}`);
        else if (evolucao === 'Piora') sintomasEvolucao.push(`apresentou piora do quadro de ${sl}`);
        else if (evolucao === 'Estável') sintomasEvolucao.push(`manteve quadro estável de ${sl}`);
        else if (evolucao === 'Resolvido') {
          sintomasEvolucao.push(`teve resolução completa do quadro de ${sl}`);
        }
      });
    }

    const atitudeMap: Record<string, string> = {
      'Alerta e responsivo': 'manteve-se alerta e responsivo',
      'Quieto mas responsivo': 'apresentou-se quieto porém responsivo',
      Apático: 'apresentou apatia',
      Prostrado: 'apresentou prostração',
      Comatoso: 'apresentou estado comatoso',
    };
    if (ultima.atitude && atitudeMap[ultima.atitude]) detalhes.push(atitudeMap[ultima.atitude]);

    const alimentacaoMap: Record<string, string> = {
      'Não se alimentou': 'recusou alimentação',
      'Se alimentou forçado por sonda': 'foi alimentado por sonda',
      'Se alimentou forçado': 'foi alimentado de forma forçada',
      'Se alimentou pouco': 'aceitou pequena quantidade de alimento',
      'Se alimentou normalmente': 'alimentou-se adequadamente',
      'Se alimentou muito bem': 'alimentou-se muito bem',
    };
    if (ultima.alimentacao && alimentacaoMap[ultima.alimentacao]) {
      detalhes.push(alimentacaoMap[ultima.alimentacao]);
    }

    const hidricaMap: Record<string, string> = {
      'Não bebeu água': 'não ingeriu água',
      'Bebeu água forçada pela sonda': 'foi hidratado por sonda',
      'Bebeu água forçada': 'foi hidratado de forma forçada',
      'Bebeu pouca água': 'ingeriu pequena quantidade de água',
      Polidipsia: 'apresentou polidipsia',
    };
    if (ultima.ingestaoHidrica && hidricaMap[ultima.ingestaoHidrica]) {
      detalhes.push(hidricaMap[ultima.ingestaoHidrica]);
    }

    const vomitoMap: Record<string, string> = {
      'Vomitou 1x': 'apresentou um episódio de vômito',
      'Vomitou 2-3x': 'apresentou dois a três episódios de vômito',
      'Vomitou >3x': 'apresentou múltiplos episódios de vômito',
      'Vômito bilioso': 'apresentou vômito bilioso',
      'Vômito alimentar': 'apresentou vômito alimentar',
      'Vômito com sangue': 'apresentou hematêmese',
    };
    if (ultima.vomito && ultima.vomito !== 'Ausente' && vomitoMap[ultima.vomito]) {
      detalhes.push(vomitoMap[ultima.vomito]);
    }

    const diarreiaMap: Record<string, string> = {
      'Fezes amolecidas': 'evacuou fezes amolecidas',
      'Diarreia leve': 'apresentou diarreia leve',
      'Diarreia moderada': 'apresentou diarreia moderada',
      'Diarreia intensa': 'apresentou diarreia intensa',
      'Diarreia sanguinolenta': 'apresentou diarreia sanguinolenta',
    };
    if (ultima.diarreia && ultima.diarreia !== 'Ausente' && diarreiaMap[ultima.diarreia]) {
      detalhes.push(diarreiaMap[ultima.diarreia]);
    }

    const dispneiaMap: Record<string, string> = {
      'Dispneia leve': 'apresentou leve dificuldade respiratória',
      'Dispneia moderada': 'apresentou dificuldade respiratória moderada',
      'Dispneia intensa': 'apresentou dispneia intensa',
      Ortopneia: 'apresentou ortopneia',
    };
    if (ultima.dispneia && ultima.dispneia !== 'Ausente' && dispneiaMap[ultima.dispneia]) {
      detalhes.push(dispneiaMap[ultima.dispneia]);
    }

    const dorMap: Record<string, string> = {
      'Dor leve': 'apresentou sinais de dor leve',
      'Dor moderada': 'apresentou sinais de dor moderada',
      'Dor intensa': 'apresentou sinais de dor intensa',
      'Vocalização de dor': 'manifestou vocalização de dor',
    };
    if (ultima.dor && ultima.dor !== 'Ausente' && dorMap[ultima.dor]) {
      detalhes.push(dorMap[ultima.dor]);
    }

    const todosDetalhes = [...sintomasEvolucao, ...detalhes];
    if (todosDetalhes.length > 0) {
      let texto = todosDetalhes.join(', ');
      const ultimaVirgula = texto.lastIndexOf(',');
      if (ultimaVirgula > -1) {
        texto = texto.substring(0, ultimaVirgula) + ' e' + texto.substring(ultimaVirgula + 1);
      }
      const periodoPrefixo =
        periodo === 'Manhã' || periodo === 'Madrugada'
          ? `Na ${periodo.toLowerCase()}`
          : `Durante a ${periodo.toLowerCase()}`;
      frasesPorPeriodo.push(`${periodoPrefixo}, ${texto}.`);
    }
  });

  if (frasesPorPeriodo.length === 0) {
    return 'Paciente manteve-se estável ao longo do período de internação, sem intercorrências significativas.';
  }
  return frasesPorPeriodo.join(' ');
}

export function gerarBoletimVeterinarioTexto(
  paciente: PatientRecord,
  avaliacoes: EvaluationRecord[],
  medicacoes: MedicationRecord[],
  horarioInicialGlobal: number
): string {
  const agora = new Date();
  const ha24h = new Date(agora.getTime() - 24 * 60 * 60 * 1000);
  const ordenadas = [...avaliacoes].sort(
    (a, b) => obterTimestampAvaliacao(a) - obterTimestampAvaliacao(b)
  );

  const parametros24h = ordenadas.filter((p) => {
    const ts = obterTimestampAvaliacao(p);
    return ts > 0 ? ts >= ha24h.getTime() : true;
  });

  const listaParaExibir = parametros24h.length > 0 ? parametros24h : ordenadas.slice(-3);
  const resumoConsolidado = gerarResumoConsolidado24h(listaParaExibir, paciente);
  const ultimoParametro = listaParaExibir[listaParaExibir.length - 1];
  const ativas = medicacoes.filter((m) => m.status === 'ativa');

  const getValor = (val: string | undefined, padrao: string) => val || padrao;

  return `BOLETIM MÉDICO
Hospital Veterinário Araújo

Data: ${agora.toLocaleDateString('pt-BR')} - ${agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
Paciente: ${paciente.nome}
Tutor: ${paciente.tutorNome}
Veterinário Responsável: ${paciente.veterinario}

DIAGNÓSTICO: ${paciente.diagnostico || '-'}
${paciente.sintomasIniciais?.length ? `\nSINTOMAS APRESENTADOS NA INTERNAÇÃO:\n${paciente.sintomasIniciais.join(', ')}\n` : ''}
EVOLUÇÃO CLÍNICA - Últimas 24 horas (${listaParaExibir.length} avaliação(ões))

${resumoConsolidado}
${ultimoParametro?.obs ? `\nObservações: ${ultimoParametro.obs}` : ''}

AVALIAÇÕES REALIZADAS:

${listaParaExibir
  .map(
    (p, idx) => `${idx > 0 ? '\n' : ''}Avaliação ${idx + 1} - ${p.periodo} (${p.dataHora})

Sinais Vitais:
${p.fc ? `  Frequência Cardíaca: ${p.fc} bpm\n` : ''}${p.fr ? `  Frequência Respiratória: ${p.fr} mpm\n` : ''}${p.temp ? `  Temperatura: ${p.temp}°C\n` : ''}${p.pa ? `  Pressão Arterial: ${p.pa} mmHg\n` : ''}${p.peso ? `  Peso: ${p.peso} kg\n` : ''}${p.glicemia ? `  Glicemia: ${p.glicemia} mg/dL\n` : ''}${p.tpc ? `  Tempo de Preenchimento Capilar: ${p.tpc}s\n` : ''}  Hidratação: ${getValor(p.hidratacao, 'Normal')}
  Mucosas: ${getValor(p.mucosas, 'Normocoradas')}

Exame Físico:
  Atitude: ${getValor(p.atitude, 'Alerta e responsivo')}
  Deambulação: ${getValor(p.deambulacao, 'Deambulando normalmente')}
  Dor: ${getValor(p.dor, 'Ausente')}

Sistema Digestório:
  Alimentação: ${getValor(p.alimentacao, 'Se alimentou normalmente')}${p.tipoAlimento ? ` (${p.tipoAlimento})` : ''}
  Ingestão Hídrica: ${getValor(p.ingestaoHidrica, 'Bebeu água normalmente')}
  Vômito: ${getValor(p.vomito, 'Ausente')}
  Diarreia: ${getValor(p.diarreia, 'Ausente')}
  Defecação: ${getValor(p.defecacao, 'Defecou normalmente')}

Sistema Urinário:
  Micção: ${getValor(p.miccao, 'Urinou normalmente')}

Sistema Respiratório:
  Dispneia: ${getValor(p.dispneia, 'Ausente')}
  Tosse: ${getValor(p.tosse, 'Ausente')}
  Secreção: ${getValor(p.secrecao, 'Ausente')}
${p.obs ? `\nObservações desta avaliação: ${p.obs}` : ''}`
  )
  .join('\n\n')}

MEDICAÇÕES EM USO:
${
  ativas.length > 0
    ? ativas
        .map((m) => {
          if (m.tipo === 'fluidoterapia') {
            return `  💧 ${m.nome} - ${m.dose} ml/h${m.medicacoesFluido ? ` (com ${m.medicacoesFluido})` : ''} - IV contínua`;
          }
          const horarios = calcularHorariosMedicacao(m, horarioInicialGlobal);
          const horariosStr = horarios.map((h) => `${h}h`).join(', ');
          return `  • ${m.nome} - ${m.dose} - ${m.via} - a cada ${m.intervalo}h (${horariosStr})`;
        })
        .join('\n')
    : '  Nenhuma medicação prescrita no momento'
}

${paciente.veterinario}
CRMV-SP

Dra. Lorena Ortega Silvestre
Veterinária de Internação
CRMV-SP`.trim();
}

export function gerarBoletimTutorTexto(
  paciente: PatientRecord,
  avaliacoes: EvaluationRecord[],
  medicacoes: MedicationRecord[],
  horarioInicialGlobal: number
): string {
  const ordenadas = [...avaliacoes].sort(
    (a, b) => obterTimestampAvaliacao(a) - obterTimestampAvaliacao(b)
  );
  const recents = ordenadas.slice(-Math.min(2, ordenadas.length));
  const ativas = medicacoes.filter((m) => m.status === 'ativa');
  const ref = REFERENCIAS_ESPECIE[paciente.especie] || REFERENCIAS_ESPECIE.Canina;

  const periodoTexto: Record<ShiftPeriod, string> = {
    Manhã: 'pela manhã',
    Tarde: 'à tarde',
    Noite: 'à noite',
    Madrugada: 'de madrugada',
  };

  const textosPeriodos = recents.map((av, idx) => {
    const periodo = periodoTexto[av.periodo] || 'neste período';
    const ehUltima = idx === recents.length - 1;

    let alim = '';
    if (av.alimentacao) {
      const alimMap: Record<string, string> = {
        Jejum: 'está em jejum',
        'Não se alimentou': 'não se alimentou',
        'Se alimentou forçado por sonda': 'foi realizada alimentação forçada através de sonda',
        'Se alimentou forçado': 'foi realizada alimentação forçada',
        'Se alimentou com ajuda': 'se alimentou com ajuda',
        'Se alimentou pouco': 'se alimentou pouco',
        'Se alimentou normalmente': 'se alimentou normalmente',
        'Se alimentou muito bem': 'se alimentou muito bem',
      };
      let texto = alimMap[av.alimentacao] || av.alimentacao.toLowerCase();

      if (av.ingestaoHidrica) {
        const hidMap: Record<string, string> = {
          Jejum: ' e está em jejum hídrico',
          'Não bebeu água':
            texto !== 'não se alimentou' ? ', mas não ingeriu água' : ' e não ingeriu água',
          'Bebeu água forçada pela sonda': texto.includes('sonda')
            ? ' e água através de sonda'
            : ' e foi realizada hidratação forçada através de sonda',
          'Bebeu água forçada': ' e foi realizada hidratação forçada',
          'Bebeu água com ajuda': ' e bebeu água com ajuda',
          'Bebeu pouca água': ' e ingeriu pouca água',
          'Bebeu água normalmente': ' e ingeriu água normalmente',
          Polidipsia: ' e ingeriu grande quantidade de água',
        };
        texto += hidMap[av.ingestaoHidrica] || ` e ${av.ingestaoHidrica.toLowerCase()}`;
      }
      texto += ` ${periodo}`;
      alim = texto.charAt(0).toUpperCase() + texto.slice(1) + '.';
    }

    let urin = '';
    if (av.miccao) {
      const urinMap: Record<string, string> = {
        'Não urinou': `Não urinou ${periodo}.`,
        'Urinou por sonda uretral': `Urinou através de sonda uretral ${periodo}.`,
        'Urinou com ajuda': `Urinou com ajuda ${periodo}.`,
        'Urinou pouco': `Urinou pouco ${periodo}.`,
        'Urinou normalmente': `Urinou normalmente ${periodo}.`,
        Poliúria: `Urinou em grande quantidade ${periodo}.`,
        Hematúria: `Urinou com presença de sangue ${periodo}.`,
        Disúria: `Urinou com dificuldade ${periodo}.`,
      };
      urin = urinMap[av.miccao] || `${av.miccao} ${periodo}.`;
    }

    let fez = '';
    if (av.defecacao) {
      const fezMap: Record<string, string> = {
        'Não defecou': `Não defecou ${periodo}.`,
        'Defecou pouco': `Defecou pouco ${periodo}.`,
        'Defecou normalmente': `Defecou normalmente ${periodo}.`,
        'Defecou após intervenção': `Defecou ${periodo} após intervenção.`,
        'Fezes pastosas': `Defecou ${periodo} com fezes pastosas.`,
        'Fezes líquidas': `Defecou ${periodo} com fezes líquidas.`,
        'Fezes ressecadas': `Defecou ${periodo} com fezes ressecadas.`,
        Hematoquezia: `Defecou ${periodo} com presença de sangue vivo nas fezes.`,
        Melena: `Defecou ${periodo} com fezes escurecidas (melena).`,
      };
      fez = fezMap[av.defecacao] || `${av.defecacao} ${periodo}.`;
      if (av.diarreia && av.diarreia !== 'Ausente' && !fez.includes('diarreia')) {
        if (fez.includes('Defecou normalmente')) {
          fez = fez.replace('normalmente', 'apresentando diarreia');
        }
      }
    }

    let vom = '';
    if (av.vomito) {
      const vomMap: Record<string, string> = {
        Ausente: 'Não apresentou episódios de vômito ou regurgitação.',
        'Vomitou 1x': `Apresentou um episódio de vômito ${periodo}.`,
        'Vomitou 2-3x': `Apresentou episódios de vômito (2 a 3 vezes) ${periodo}.`,
        'Vomitou >3x': `Apresentou vários episódios de vômito (mais de 3 vezes) ${periodo}.`,
        'Vômito bilioso': `Apresentou vômito bilioso ${periodo}.`,
        'Vômito alimentar': `Apresentou vômito de conteúdo alimentar ${periodo}.`,
        'Vômito com sangue': `Apresentou vômito com presença de sangue ${periodo}.`,
      };
      vom = vomMap[av.vomito] || `${av.vomito} ${periodo}.`;
    }

    let param = '';
    if (ehUltima) {
      const partes: string[] = [];
      if (av.temp) {
        const t = parseFloat(av.temp.replace(',', '.'));
        if (!Number.isNaN(t)) {
          if (t < ref.temp[0]) partes.push(`temperatura abaixo do limite inferior nesse momento (${t}ºC)`);
          else if (t <= ref.temp[1]) partes.push(`temperatura dentro da normalidade (${t}ºC)`);
          else partes.push(`temperatura acima do normal nesse momento (${t}ºC)`);
        }
      }
      let fcTexto = '';
      let frTexto = '';
      if (av.fc) {
        const fc = parseInt(av.fc, 10);
        if (!Number.isNaN(fc)) {
          if (fc >= ref.fc[0] && fc <= ref.fc[1]) fcTexto = 'frequência cardíaca dentro da normalidade';
          else if (fc < ref.fc[0]) fcTexto = 'frequência cardíaca abaixo do normal';
          else fcTexto = 'frequência cardíaca acima do normal';
        }
      }
      if (av.fr) {
        const fr = parseInt(av.fr, 10);
        if (!Number.isNaN(fr)) {
          if (fr >= ref.fr[0] && fr <= ref.fr[1]) frTexto = 'frequência respiratória dentro da normalidade';
          else if (fr < ref.fr[0]) frTexto = 'frequência respiratória abaixo do normal';
          else frTexto = 'frequência respiratória acima do normal';
        }
      }
      if (fcTexto && frTexto) {
        if (fcTexto === frTexto) {
          partes.push(fcTexto.replace('frequência cardíaca', 'frequências cardíaca e respiratória'));
        } else {
          partes.push(fcTexto, frTexto);
        }
      } else if (fcTexto) {
        partes.push(fcTexto);
      } else if (frTexto) {
        partes.push(frTexto);
      }

      if (partes.length === 1) param = `${partes[0]}.`;
      else if (partes.length === 2) param = `${partes[0]} e ${partes[1]}.`;
      else if (partes.length > 2) {
        param = `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}.`;
      }
    }

    return {
      periodo: av.periodo,
      alimentacao: alim,
      urina: urin,
      fezes: fez,
      vomito: vom,
      parametros: param,
      dataHora: av.dataHora,
    };
  });

  let boletimTexto = `*BOLETIM MÉDICO*

*Paciente:* ${paciente.nome}
*Tutor:* ${paciente.tutorNome}
*M.V. Responsável:* ${paciente.veterinario}

`;

  if (textosPeriodos.length === 2) {
    const [primeira, segunda] = textosPeriodos;
    boletimTexto += `*${primeira.periodo}:*\n`;
    if (primeira.alimentacao) boletimTexto += `- Alimentação: ${primeira.alimentacao}\n`;
    if (primeira.urina) boletimTexto += `- Urina: ${primeira.urina}\n`;
    if (primeira.fezes) boletimTexto += `- Fezes: ${primeira.fezes}\n`;
    if (primeira.vomito) boletimTexto += `- Vômito: ${primeira.vomito}\n`;

    boletimTexto += `\n*${segunda.periodo}:*\n`;
    if (segunda.alimentacao) boletimTexto += `- Alimentação: ${segunda.alimentacao}\n`;
    if (segunda.urina) boletimTexto += `- Urina: ${segunda.urina}\n`;
    if (segunda.fezes) boletimTexto += `- Fezes: ${segunda.fezes}\n`;
    if (segunda.vomito) boletimTexto += `- Vômito: ${segunda.vomito}\n`;
    if (segunda.parametros) boletimTexto += `\n*Parâmetros:* ${segunda.parametros}\n`;
    boletimTexto += `\n_Última atualização: ${segunda.dataHora}_`;
  } else if (textosPeriodos.length === 1) {
    const unica = textosPeriodos[0];
    if (unica.alimentacao) boletimTexto += `*Alimentação:* ${unica.alimentacao}\n`;
    if (unica.urina) boletimTexto += `*Urina:* ${unica.urina}\n`;
    if (unica.fezes) boletimTexto += `*Fezes:* ${unica.fezes}\n`;
    if (unica.vomito) boletimTexto += `*Vômito:* ${unica.vomito}\n`;
    if (unica.parametros) boletimTexto += `*Parâmetros:* ${unica.parametros}\n`;
    boletimTexto += `\n_${unica.dataHora}_`;
  }

  if (ativas.length > 0) {
    boletimTexto += `\n\n*MEDICAÇÕES EM USO:*\n`;
    ativas.forEach((m) => {
      if (m.tipo === 'fluidoterapia') {
        boletimTexto += `💧 ${m.nome} - ${m.dose} ml/h${m.medicacoesFluido ? ` _(com ${m.medicacoesFluido})_` : ''}\n`;
      } else {
        const horarios = calcularHorariosMedicacao(m, horarioInicialGlobal);
        const horariosStr = horarios.map((h) => `${h}h`).join(', ');
        boletimTexto += `• ${m.nome} - ${m.dose} - ${m.via} - ${m.intervalo}h _(${horariosStr})_\n`;
      }
    });
  }

  return boletimTexto.trim();
}

export function gerarRelatorioAltaTexto(
  paciente: PatientRecord,
  telefone: string,
  medicacoes: MedicationRecord[],
  avaliacoes: EvaluationRecord[],
  administracoes: AdministrationRecord[],
  horarioInicialGlobal: number,
  dataAltaCustom?: string
): string {
  const dataAlta = dataAltaCustom || paciente.dataDesfecho || new Date().toLocaleString('pt-BR');
  const ativas = medicacoes.filter((m) => m.status === 'ativa');
  const removidas = medicacoes.filter((m) => m.status === 'removida');

  const formatMed = (m: MedicationRecord, idx: number, isRemovida = false) => {
    const remStr = isRemovida && m.dataRemocao ? ` (removida em ${m.dataRemocao})` : '';
    if (m.tipo === 'fluidoterapia') {
      return `${idx + 1}. 💧 ${m.nome} - ${m.dose} ml/h${m.medicacoesFluido ? ` (com ${m.medicacoesFluido})` : ''} - IV contínua${remStr}`;
    }
    const horarios = calcularHorariosMedicacao(m, horarioInicialGlobal);
    const horariosStr = horarios.map((h) => `${h}h`).join(', ');
    return `${idx + 1}. ${m.nome} - ${m.dose} - ${m.via} - a cada ${m.intervalo}h (${horariosStr})${remStr}`;
  };

  // Agrupar administrações por dayKey e hora
  const diasMap = new Map<string, Map<number, string[]>>();
  administracoes
    .filter((a) => a.applied)
    .forEach((a) => {
      if (!diasMap.has(a.dayKey)) diasMap.set(a.dayKey, new Map());
      const horasMap = diasMap.get(a.dayKey)!;
      if (!horasMap.has(a.hora)) horasMap.set(a.hora, []);
      horasMap.get(a.hora)!.push(a.medNome);
    });

  const diasOrdenados = Array.from(diasMap.keys()).sort();
  let totalAplicacoes = 0;
  let historicoStr = '';

  if (diasOrdenados.length === 0) {
    historicoStr = '\nSem administrações registradas no mapa de medicações.\n';
  } else {
    const diasSemana = [
      'Domingo',
      'Segunda-feira',
      'Terça-feira',
      'Quarta-feira',
      'Quinta-feira',
      'Sexta-feira',
      'Sábado',
    ];
    diasOrdenados.forEach((dayKey) => {
      const [ano, mes, dia] = dayKey.split('-').map((n) => parseInt(n, 10));
      const d = new Date(ano, mes - 1, dia);
      const nomeDia = diasSemana[d.getDay()];
      historicoStr += `\nDIA ${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}/${ano} (${nomeDia}):\n`;
      const horasMap = diasMap.get(dayKey)!;
      const horasOrd = Array.from(horasMap.keys()).sort((a, b) => a - b);
      horasOrd.forEach((h) => {
        const meds = horasMap.get(h)!;
        totalAplicacoes += meds.length;
        historicoStr += `  ${String(h).padStart(2, '0')}h: ✓ ${meds.join(', ')}\n`;
      });
    });
    historicoStr += `\nTOTAL DE DIAS COM REGISTRO: ${diasOrdenados.length} dia(s)\n`;
    historicoStr += `TOTAL DE ADMINISTRAÇÕES REGISTRADAS: ${totalAplicacoes} aplicação(ões)\n`;
  }

  const avsOrdenadas = [...avaliacoes].sort(
    (a, b) => obterTimestampAvaliacao(a) - obterTimestampAvaliacao(b)
  );

  return `RELATÓRIO DE ALTA
Hospital Veterinário Araújo

Data da Alta: ${dataAlta}
Data de Internação: ${paciente.dataInternacao}

DADOS DO PACIENTE:
Nome: ${paciente.nome}
Espécie: ${paciente.especie}
Raça: ${paciente.raca || '-'}
Idade: ${paciente.idade || '-'}
Peso: ${paciente.peso} kg
Sexo: ${paciente.sexo || '-'}

Tutor: ${paciente.tutorNome}
Telefone: ${telefone || '-'}
Veterinário Responsável: ${paciente.veterinario}
Baia: ${paciente.baia}

DIAGNÓSTICO: ${paciente.diagnostico || '-'}

${paciente.sintomasIniciais?.length ? `SINTOMAS NA INTERNAÇÃO:\n${paciente.sintomasIniciais.join(', ')}\n` : ''}
MEDICAÇÕES ADMINISTRADAS DURANTE A INTERNAÇÃO:

MEDICAÇÕES ATIVAS:
${ativas.length > 0 ? ativas.map((m, i) => formatMed(m, i, false)).join('\n') : 'Nenhuma medicação ativa no momento da alta'}

${removidas.length > 0 ? `\nMEDICAÇÕES DESCONTINUADAS/ALTERADAS:\n${removidas.map((m, i) => formatMed(m, i, true)).join('\n')}\n` : ''}
HISTÓRICO DETALHADO DE ADMINISTRAÇÕES:
${historicoStr}
HISTÓRICO COMPLETO DE AVALIAÇÕES (${avsOrdenadas.length} avaliação(ões)):

${avsOrdenadas
  .map(
    (p, idx) => `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
AVALIAÇÃO ${idx + 1} - ${p.periodo} (${p.dataHora})
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
${
  p.evolucaoSintomas && Object.keys(p.evolucaoSintomas).length > 0
    ? `\nEvolução dos Sintomas:\n${Object.entries(p.evolucaoSintomas)
        .map(([s, ev]) => `  • ${s}: ${ev}`)
        .join('\n')}\n`
    : ''
}
SINAIS VITAIS:
${p.fc ? `  Frequência Cardíaca: ${p.fc} bpm\n` : ''}${p.fr ? `  Frequência Respiratória: ${p.fr} mpm\n` : ''}${p.temp ? `  Temperatura: ${p.temp}°C\n` : ''}${p.pa ? `  Pressão Arterial: ${p.pa} mmHg\n` : ''}${p.peso ? `  Peso: ${p.peso} kg\n` : ''}${p.glicemia ? `  Glicemia: ${p.glicemia} mg/dL\n` : ''}${p.tpc ? `  TPC: ${p.tpc}s\n` : ''}${p.hidratacao ? `  Hidratação: ${p.hidratacao}\n` : ''}${p.mucosas ? `  Mucosas: ${p.mucosas}\n` : ''}
EXAME FÍSICO:
  Atitude: ${p.atitude || 'Alerta e responsivo'}
  Deambulação: ${p.deambulacao || 'Deambulando normalmente'}
  Dor: ${p.dor || 'Ausente'}

SISTEMA DIGESTÓRIO:
  Alimentação: ${p.alimentacao || 'Se alimentou normalmente'}${p.tipoAlimento ? ` (${p.tipoAlimento})` : ''}
  Ingestão Hídrica: ${p.ingestaoHidrica || 'Bebeu água normalmente'}
  Vômito: ${p.vomito || 'Ausente'}
  Diarreia: ${p.diarreia || 'Ausente'}
  Defecação: ${p.defecacao || 'Defecou normalmente'}

SISTEMA URINÁRIO:
  Micção: ${p.miccao || 'Urinou normalmente'}

SISTEMA RESPIRATÓRIO:
  Dispneia: ${p.dispneia || 'Ausente'}
  Tosse: ${p.tosse || 'Ausente'}
  Secreção: ${p.secrecao || 'Ausente'}
${p.obs ? `\nOBSERVAÇÕES: ${p.obs}` : ''}`
  )
  .join('\n\n')}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

${paciente.veterinario}
CRMV-SP

Dra. Lorena Ortega Silvestre
Veterinária de Internação
CRMV-SP`.trim();
}

export function gerarRelatorioObitoTexto(
  paciente: PatientRecord,
  telefone: string,
  medicacoes: MedicationRecord[],
  avaliacoes: EvaluationRecord[],
  dataHoraObito: string,
  foiEutanasia: boolean,
  horarioInicialGlobal: number
): string {
  const tipoObito = foiEutanasia ? 'EUTANÁSIA' : 'ÓBITO';
  const ativas = medicacoes.filter((m) => m.status === 'ativa');
  const removidas = medicacoes.filter((m) => m.status === 'removida');

  const formatMed = (m: MedicationRecord, idx: number, isRemovida = false) => {
    const remStr = isRemovida && m.dataRemocao ? ` (removida em ${m.dataRemocao})` : '';
    if (m.tipo === 'fluidoterapia') {
      return `${idx + 1}. 💧 ${m.nome} - ${m.dose} ml/h${m.medicacoesFluido ? ` (com ${m.medicacoesFluido})` : ''} - IV contínua${remStr}`;
    }
    const horarios = calcularHorariosMedicacao(m, horarioInicialGlobal);
    const horariosStr = horarios.map((h) => `${h}h`).join(', ');
    return `${idx + 1}. ${m.nome} - ${m.dose} - ${m.via} - a cada ${m.intervalo}h (${horariosStr})${remStr}`;
  };

  const avsOrdenadas = [...avaliacoes].sort(
    (a, b) => obterTimestampAvaliacao(a) - obterTimestampAvaliacao(b)
  );

  return `RELATÓRIO DE ${tipoObito}
Hospital Veterinário Araújo

Data do Óbito: ${dataHoraObito}
Data de Internação: ${paciente.dataInternacao}

DADOS DO PACIENTE:
Nome: ${paciente.nome}
Espécie: ${paciente.especie}
Raça: ${paciente.raca || '-'}
Idade: ${paciente.idade || '-'}
Sexo: ${paciente.sexo || '-'}
Peso: ${paciente.peso} kg

DADOS DO TUTOR:
Nome: ${paciente.tutorNome}
Telefone: ${telefone || '-'}

DADOS DA INTERNAÇÃO:
Veterinário Responsável: ${paciente.veterinario}
Baia: ${paciente.baia}
Diagnóstico: ${paciente.diagnostico || '-'}
${paciente.pertences ? `Pertences: ${paciente.pertences}` : ''}

TIPO DE ÓBITO:
${foiEutanasia ? 'Foi realizada eutanásia humanitária conforme indicação médica veterinária.' : 'Óbito natural durante a internação.'}

MEDICAÇÕES ADMINISTRADAS DURANTE A INTERNAÇÃO:

MEDICAÇÕES ATIVAS:
${ativas.length > 0 ? ativas.map((m, i) => formatMed(m, i, false)).join('\n') : 'Nenhuma medicação ativa no momento do óbito'}

${removidas.length > 0 ? `\nMEDICAÇÕES DESCONTINUADAS/ALTERADAS:\n${removidas.map((m, i) => formatMed(m, i, true)).join('\n')}\n` : ''}
HISTÓRICO DE AVALIAÇÕES (${avsOrdenadas.length} avaliação(ões)):

${avsOrdenadas
  .map(
    (p, idx) => `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
AVALIAÇÃO ${idx + 1} - ${p.dataHora}
Período: ${p.periodo}

SINAIS VITAIS:
  FC: ${p.fc || '-'} bpm
  FR: ${p.fr || '-'} mpm
  Temperatura: ${p.temp || '-'} °C
  TPC: ${p.tpc || '-'}
  PA: ${p.pa || '-'}
  Peso: ${p.peso || '-'} kg
  Glicemia: ${p.glicemia || '-'} mg/dL

PARÂMETROS CLÍNICOS:
  Hidratação: ${p.hidratacao || '-'}
  Mucosas: ${p.mucosas || '-'}
  Alimentação: ${p.alimentacao || '-'}${p.tipoAlimento ? ` (${p.tipoAlimento})` : ''}
  Ingestão Hídrica: ${p.ingestaoHidrica || '-'}
  Micção: ${p.miccao || '-'}
  Defecação: ${p.defecacao || '-'}
  Vômito: ${p.vomito || '-'}
  Diarreia: ${p.diarreia || '-'}
  Dispneia: ${p.dispneia || '-'}
  Tosse: ${p.tosse || '-'}
  Secreção: ${p.secrecao || '-'}
  Atitude: ${p.atitude || '-'}
  Deambulação: ${p.deambulacao || '-'}
  Dor: ${p.dor || '-'}
${p.obs ? `\nOBSERVAÇÕES: ${p.obs}` : ''}`
  )
  .join('\n\n')}

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

${paciente.veterinario}
CRMV-SP

Dra. Lorena Ortega Silvestre
Veterinária de Internação
CRMV-SP`.trim();
}

export function baixarRelatorioPDF(texto: string, nomePaciente: string, sufixo = ''): void {
  const doc = new jsPDF();
  const margemEsquerda = 15;
  const margemDireita = 15;
  const larguraPagina = 210 - margemEsquerda - margemDireita;
  let y = 20;
  const alturaLinha = 6.5;

  const linhas = texto.split('\n');
  doc.setFont('helvetica');

  linhas.forEach((linha) => {
    const linhasQuebradas = doc.splitTextToSize(linha || ' ', larguraPagina) as string[];
    const ehTitulo =
      linha.includes('RELATÓRIO') ||
      linha.includes('BOLETIM') ||
      linha.includes('Hospital Veterinário') ||
      /^[A-ZÁÀÂÃÉÈÊÍÏÓÔÕÖÚÇÑ\s/]+:$/.test(linha.trim());

    linhasQuebradas.forEach((linhaQuebrada) => {
      if (y > 280) {
        doc.addPage();
        y = 20;
      }
      if (ehTitulo) {
        doc.setFontSize(10);
        doc.setFont('helvetica', 'bold');
      } else {
        doc.setFontSize(9);
        doc.setFont('helvetica', 'normal');
      }
      doc.text(linhaQuebrada, margemEsquerda, y);
      y += alturaLinha;
    });
  });

  const cleanName = nomePaciente.replace(/[^a-zA-Z0-9_\-]/g, '_');
  const fileName = sufixo ? `${cleanName}_${sufixo}.pdf` : `${cleanName}.pdf`;
  doc.save(fileName);
}
