import { AlertTriangle, Check, Clock, Copy, Sparkles, Tag, Zap } from 'lucide-react';
import { useState } from 'react';
import type { FontScale } from '../hooks/usePreferences';
import type { AnswerMode, QuestionAnswer } from '../types';
import { MarkdownContent } from './MarkdownContent';

interface AnswerCardProps {
  item: QuestionAnswer;
  mode: AnswerMode;
  fontScale?: FontScale;
  compact?: boolean;
  indexLabel?: string;
}

const FONT_SIZE_CLASS: Record<FontScale, string> = {
  sm: 'text-[13px]',
  md: 'text-[15px]',
  lg: 'text-[17px]',
  xl: 'text-[19px]',
};

const CONFIDENCE_STYLES: Record<string, string> = {
  high: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  medium: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  low: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
};

function matchesWinningOption(option: string, answer: string): boolean {
  const optNorm = option.trim().toLowerCase();
  const ansNorm = answer.trim().toLowerCase();
  if (!optNorm || !ansNorm) return false;
  if (ansNorm === optNorm) return true;
  const optLetter = optNorm.match(/^([a-z])[\)\.\:\s]/);
  const ansLetter = ansNorm.match(/(?:^|\b)([a-z])[\)\.\:\s]/);
  if (optLetter && ansLetter && optLetter[1] === ansLetter[1] && ansNorm.length <= optNorm.length + 18) {
    return true;
  }
  const optTextOnly = optNorm.replace(/^[a-z][\)\.\:\s]+/, '').trim();
  if (optTextOnly.length >= 2 && ansNorm.includes(optTextOnly)) {
    return true;
  }
  return false;
}

function formatTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function AnswerCard({ item, mode, fontScale = 'md', compact = false, indexLabel }: AnswerCardProps) {
  const [copied, setCopied] = useState(false);

  const isMcq = ['MCQ', 'Multi-Select'].includes(item.question_type) && item.options.length > 0;
  const answerText = item.answer;
  const explanationText = mode === 'detailed' ? item.detailed_explanation || item.explanation : item.explanation;

  const copyAnswer = async () => {
    const plain = [
      `Question: ${item.question}`,
      `Answer: ${item.answer}`,
      mode !== 'quick' && explanationText ? `Explanation: ${explanationText}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(plain);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = plain;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  return (
    <article
      className={`app-surface rounded-2xl transition-colors ${compact ? 'p-4' : 'p-5 sm:p-6'} shadow-lg shadow-slate-950/15`}
    >
      {/* Metadata Header */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {indexLabel && (
            <span className="rounded-full bg-slate-700/60 px-2.5 py-0.5 text-[11px] font-semibold text-slate-200">
              {indexLabel}
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/15 border border-blue-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-blue-400">
            <Tag className="h-3 w-3" />
            {item.question_type}
          </span>
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize ${CONFIDENCE_STYLES[item.confidence] || CONFIDENCE_STYLES.medium}`}
            title="AI confidence estimate — not a guarantee of correctness"
          >
            {item.confidence} est.
          </span>
          {item.cached && (
            <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 border border-violet-500/30 px-2.5 py-0.5 text-[11px] font-medium text-violet-400">
              <Zap className="h-3 w-3" />
              Cached
            </span>
          )}
          {item.source_mode === 'mock' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-amber-400">
              MOCK AI
            </span>
          )}
          {item.source_mode === 'ollama' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">
              LOCAL AI
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] app-text-muted">
            <Clock className="h-3 w-3" />
            {formatTime(item.reused_at || item.created_at)}
            {item.response_time_ms > 0 ? ` · ${(item.response_time_ms / 1000).toFixed(1)}s` : ''}
          </span>
          <button
            type="button"
            onClick={copyAnswer}
            className="inline-flex items-center gap-1 rounded-lg border app-border px-2.5 py-1 text-xs font-medium app-text-secondary transition hover:border-blue-500/50 hover:text-blue-400 cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>

      {/* Detected Question */}
      {mode !== 'quick' && (
        <div className={`mb-4 rounded-xl app-elevated px-4 py-3 ${FONT_SIZE_CLASS[fontScale]}`}>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider app-text-muted">
            Detected Question
          </div>
          <MarkdownContent content={item.question} className="font-medium leading-relaxed" />
        </div>
      )}

      {/* Prominent Answer Box */}
      <div className="rounded-xl border border-blue-500/35 bg-gradient-to-br from-blue-500/12 via-blue-500/6 to-violet-500/10 px-4 py-3.5">
        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-400">
          <Sparkles className="h-3.5 w-3.5" />
          Answer
        </div>
        <div className={`${FONT_SIZE_CLASS[fontScale]} font-semibold leading-relaxed`}>
          <MarkdownContent content={answerText} />
        </div>
      </div>

      {/* MCQ Options Highlight */}
      {isMcq && mode !== 'quick' && (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">
          {item.options.map((opt, idx) => {
            const isCorrect = matchesWinningOption(opt, answerText);
            return (
              <li
                key={`${item.question_id}-opt-${idx}`}
                className={`rounded-xl border px-3.5 py-2 text-sm flex items-start gap-2 ${
                  isCorrect
                    ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-300 font-medium'
                    : 'app-border app-elevated app-text-secondary'
                }`}
              >
                {isCorrect && <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />}
                <span className="min-w-0 break-words">{opt}</span>
              </li>
            );
          })}
        </ul>
      )}

      {/* Explanation (Standard & Detailed modes) */}
      {mode !== 'quick' && explanationText && (
        <div className="mt-4 pt-3.5 border-t app-border">
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider app-text-muted">
            {mode === 'detailed' ? 'Detailed Explanation' : 'Explanation'}
          </div>
          <MarkdownContent
            content={explanationText}
            className={`${FONT_SIZE_CLASS[fontScale]} app-text-secondary`}
          />
        </div>
      )}

      {/* Uncertainty / Mock notice */}
      {item.uncertainty_note && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="break-words">{item.uncertainty_note}</span>
        </div>
      )}
    </article>
  );
}
