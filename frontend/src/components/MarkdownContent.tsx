import { Check, Copy } from 'lucide-react';
import { isValidElement, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

interface MarkdownContentProps {
  content: string;
  className?: string;
}

function extractText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return '';
}

function CodeBlock({ language, codeText, children }: { language: string; codeText: string; children: ReactNode }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeText.replace(/\n$/, ''));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback for non-secure HTTP origins on mobile browsers
      const ta = document.createElement('textarea');
      ta.value = codeText.replace(/\n$/, '');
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
    <div className="my-3 overflow-hidden rounded-xl border border-slate-700/70 bg-[#0d1117]">
      <div className="flex items-center justify-between border-b border-slate-700/60 bg-slate-900/90 px-3 py-1.5 text-xs text-slate-300">
        <span className="font-mono uppercase tracking-wider text-[11px] text-slate-400">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-slate-700/70 cursor-pointer"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy code'}
        </button>
      </div>
      <div className="overflow-x-auto p-3.5 text-slate-100">{children}</div>
    </div>
  );
}

export function MarkdownContent({ content, className = '' }: MarkdownContentProps) {
  return (
    <div className={`md-content ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, [rehypeHighlight, { detect: true, ignoreMissing: true }]]}
        components={{
          pre({ children }) {
            let language = '';
            let rawCode = '';
            if (isValidElement<{ className?: string; children?: ReactNode }>(children)) {
              const cls = children.props.className || '';
              const match = cls.match(/language-([\w+-]+)/);
              if (match) language = match[1];
              rawCode = extractText(children.props.children);
            } else {
              rawCode = extractText(children);
            }
            return (
              <CodeBlock language={language} codeText={rawCode}>
                <pre>{children}</pre>
              </CodeBlock>
            );
          },
          a({ href, children }) {
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-400 underline decoration-blue-400/40 hover:text-blue-300"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
