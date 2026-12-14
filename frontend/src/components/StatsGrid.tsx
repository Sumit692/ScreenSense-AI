import { Activity, BrainCircuit, CheckCircle2, CopySlash, Gauge, Smartphone } from 'lucide-react';
import type { Statistics } from '../types';

interface StatsGridProps {
  stats: Statistics;
}

export function StatsGrid({ stats }: StatsGridProps) {
  const avgSec = stats.avg_response_time_ms > 0 ? `${(stats.avg_response_time_ms / 1000).toFixed(2)}s` : '—';

  const cards = [
    {
      label: 'Detected',
      value: stats.total_questions_detected,
      icon: Activity,
      tone: 'text-blue-400 bg-blue-500/12 border-blue-500/20',
    },
    {
      label: 'Answered',
      value: stats.total_questions_answered,
      icon: CheckCircle2,
      tone: 'text-emerald-400 bg-emerald-500/12 border-emerald-500/20',
    },
    {
      label: 'Duplicates Skipped',
      value: stats.duplicate_questions_skipped,
      icon: CopySlash,
      tone: 'text-violet-400 bg-violet-500/12 border-violet-500/20',
    },
    {
      label: 'AI Requests',
      value: stats.ai_api_requests,
      icon: BrainCircuit,
      tone: 'text-cyan-400 bg-cyan-500/12 border-cyan-500/20',
    },
    {
      label: 'Avg Latency',
      value: avgSec,
      icon: Gauge,
      tone: 'text-amber-400 bg-amber-500/12 border-amber-500/20',
    },
    {
      label: 'Connected Devices',
      value: stats.connected_devices,
      icon: Smartphone,
      tone: 'text-indigo-400 bg-indigo-500/12 border-indigo-500/20',
    },
  ];

  return (
    <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div key={card.label} className="app-surface rounded-2xl p-4 flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium app-text-secondary">{card.label}</span>
              <span className={`flex h-7 w-7 items-center justify-center rounded-lg border ${card.tone}`}>
                <Icon className="h-3.5 w-3.5" />
              </span>
            </div>
            <div className="text-2xl font-bold tracking-tight tabular-nums">{card.value}</div>
          </div>
        );
      })}
    </section>
  );
}
