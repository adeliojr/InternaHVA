import React from 'react';
import type { EvaluationRecord } from '../types/vet';
import { parseDataHoraBr } from '../utils/clinicalReports';

interface VitalTrendsChartProps {
  evaluations: EvaluationRecord[];
}

interface MetricConfig {
  key: 'temp' | 'fc' | 'fr' | 'peso';
  label: string;
  unit: string;
  stroke: string;
}

const METRICS: MetricConfig[] = [
  { key: 'temp', label: 'Temperatura', unit: '°C', stroke: '#e11d48' },
  { key: 'fc', label: 'Freq. Cardíaca', unit: 'bpm', stroke: '#059669' },
  { key: 'fr', label: 'Freq. Respiratória', unit: 'mpm', stroke: '#0284c7' },
  { key: 'peso', label: 'Peso', unit: 'kg', stroke: '#7c3aed' },
];

export const VitalTrendsChart: React.FC<VitalTrendsChartProps> = ({ evaluations }) => {
  const ordered = [...evaluations]
    .sort((a, b) => {
      const da = parseDataHoraBr(a.dataHora)?.getTime() ?? 0;
      const db = parseDataHoraBr(b.dataHora)?.getTime() ?? 0;
      return da - db;
    })
    .slice(-12);

  if (ordered.length < 2) {
    return null;
  }

  return (
    <div className="border border-slate-200 rounded-xl bg-slate-50/70 p-4 mb-6">
      <div className="flex items-center justify-between mb-3">
        <h5 className="text-sm font-semibold text-slate-900">
          Tendência de Sinais Vitais
        </h5>
        <span className="text-xs text-slate-500 tabular-nums">
          Últimas {ordered.length} avaliações
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {METRICS.map((metric) => {
          const points = ordered
            .map((ev, idx) => {
              const raw = ev[metric.key];
              if (!raw) return null;
              const num = parseFloat(String(raw).replace(',', '.'));
              if (Number.isNaN(num)) return null;
              return { idx, value: num, label: ev.dataHora };
            })
            .filter((pt): pt is { idx: number; value: number; label: string } => pt !== null);

          if (points.length < 2) {
            return (
              <div
                key={metric.key}
                className="bg-white border border-slate-200 rounded-lg p-3 flex flex-col justify-between"
              >
                <div className="text-xs font-medium text-slate-600">{metric.label}</div>
                <div className="text-xs text-slate-400 mt-3">
                  {points.length === 1
                    ? `${points[0].value} ${metric.unit} (1 leitura)`
                    : 'Sem leituras suficientes'}
                </div>
              </div>
            );
          }

          const values = points.map((p) => p.value);
          const min = Math.min(...values);
          const max = Math.max(...values);
          const span = max - min || 1;
          const width = 160;
          const height = 44;
          const pad = 4;

          const coords = points.map((p, i) => {
            const x = pad + (i / (points.length - 1)) * (width - pad * 2);
            const y = height - pad - ((p.value - min) / span) * (height - pad * 2);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          });

          const latest = points[points.length - 1].value;
          const prev = points[points.length - 2].value;
          const diff = latest - prev;

          return (
            <div key={metric.key} className="bg-white border border-slate-200 rounded-lg p-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-slate-600">{metric.label}</span>
                <span className="text-sm font-semibold text-slate-900 font-mono tabular-nums">
                  {latest} {metric.unit}
                </span>
              </div>
              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="w-full h-11 mt-2 overflow-visible"
                aria-label={`Gráfico de ${metric.label}`}
              >
                <polyline
                  fill="none"
                  stroke={metric.stroke}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={coords.join(' ')}
                />
                {coords.map((pt, i) => {
                  const [cx, cy] = pt.split(',');
                  return (
                    <circle
                      key={i}
                      cx={cx}
                      cy={cy}
                      r={i === coords.length - 1 ? 3.2 : 2}
                      fill={metric.stroke}
                    />
                  );
                })}
              </svg>
              <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                <span>
                  Min {min} / Máx {max}
                </span>
                <span>
                  {diff > 0 ? `+${diff.toFixed(1)}` : diff.toFixed(1)} {metric.unit}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
