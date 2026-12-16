import { ChevronDown, ChevronUp, History, Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { QuestionAnswer } from '../types';
import { AnswerCard } from './AnswerCard';

interface HistoryPanelProps {
  items: QuestionAnswer[];
  total: number;
  search: string;
  typeFilter: string;
  canDelete?: boolean;
  compact?: boolean;
  onFilterChange: (search: string, type: string) => void;
  onDeleteItem?: (id: number) => void;
  onClearAll?: () => void;
}

const QUESTION_TYPES = [
  'all',
  'MCQ',
  'Multi-Select',
  'True/False',
  'Fill-in-the-Blank',
  'Programming',
  'Mathematical',
  'Logical Reasoning',
  'Quantitative Aptitude',
  'Technical',
  'Descriptive',
  'Diagram-Based',
];

export function HistoryPanel({
  items,
  total,
  search,
  typeFilter,
  canDelete = false,
  compact = false,
  onFilterChange,
  onDeleteItem,
  onClearAll,
}: HistoryPanelProps) {
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <section className="app-surface rounded-2xl p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <History className="h-4.5 w-4.5 text-blue-400" />
          <h2 className="text-base font-semibold">Answer History</h2>
          <span className="rounded-full bg-slate-700/50 px-2 py-0.5 text-xs app-text-secondary tabular-nums">
            {total}
          </span>
        </div>

        {canDelete && items.length > 0 && onClearAll && (
          <div className="flex items-center gap-2">
            {confirmClear ? (
              <>
                <span className="text-xs text-rose-400">Clear all?</span>
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                  }}
                  className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-500 cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded-lg border app-border px-2.5 py-1 text-xs app-text-secondary cursor-pointer"
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border app-border px-2.5 py-1.5 text-xs font-medium app-text-secondary transition hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear all
              </button>
            )}
          </div>
        )}
      </div>

      {/* Filters */}
      <div className={`mb-4 grid gap-2.5 ${compact ? 'grid-cols-1' : 'sm:grid-cols-[1fr_190px]'}`}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 app-text-muted" />
          <input
            type="search"
            placeholder="Search questions or answers..."
            value={search}
            onChange={(e) => onFilterChange(e.target.value, typeFilter)}
            className="w-full rounded-xl border app-border app-elevated py-2 pl-9 pr-3 text-sm outline-none transition focus:border-blue-500"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => onFilterChange(search, e.target.value)}
          className="rounded-xl border app-border app-elevated px-3 py-2 text-sm outline-none transition focus:border-blue-500"
        >
          {QUESTION_TYPES.map((t) => (
            <option key={t} value={t}>
              {t === 'all' ? 'All Categories' : t}
            </option>
          ))}
        </select>
      </div>

      {/* List */}
      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed app-border py-10 text-center text-sm app-text-muted">
          {search || typeFilter !== 'all'
            ? 'No matching history entries found.'
            : 'No answered questions recorded yet. Start monitoring to build history.'}
        </div>
      ) : (
        <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
          {items.map((item) => {
            const expanded = expandedId === item.id;
            return (
              <div key={item.id} className="rounded-xl border app-border app-elevated overflow-hidden">
                <div className="flex items-start justify-between gap-3 p-3.5">
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : item.id)}
                    className="flex-1 text-left min-w-0 cursor-pointer"
                  >
                    <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="rounded-md bg-blue-500/15 px-1.5 py-0.5 font-semibold text-blue-400">
                        {item.question_type}
                      </span>
                      {item.source_mode === 'mock' && (
                        <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-400">
                          MOCK
                        </span>
                      )}
                      {item.source_mode === 'ollama' && (
                        <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-400">
                          LOCAL
                        </span>
                      )}
                      <span className="app-text-muted">
                        {new Date(item.created_at).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="truncate text-sm font-medium">{item.question}</p>
                    <p className="mt-0.5 truncate text-xs text-emerald-400">
                      {item.answer
                        .replace(/```[\s\S]*?```/g, '[Code snippet]')
                        .replace(/\$\$/g, '')
                        .replace(/\$/g, '')}
                    </p>
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    {canDelete && onDeleteItem && (
                      <button
                        type="button"
                        onClick={() => onDeleteItem(item.id)}
                        title="Delete entry"
                        className="rounded-lg p-1.5 app-text-muted transition hover:bg-rose-500/15 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : item.id)}
                      className="rounded-lg p-1.5 app-text-muted hover:text-blue-400 cursor-pointer"
                      aria-label={expanded ? 'Collapse answer' : 'Expand answer'}
                    >
                      {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
                {expanded && (
                  <div className="border-t app-border p-3 bg-[var(--bg-page)]/40">
                    <AnswerCard item={item} mode="detailed" compact />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
