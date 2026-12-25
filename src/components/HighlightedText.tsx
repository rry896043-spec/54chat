import { buildHighlightSegments, detectDirection } from '../lib/arabicSearch';

interface HighlightedTextProps {
  text: string;
  query: string;
  languageMode?: 'auto' | 'ar' | 'en';
  className?: string;
  forceDir?: 'rtl' | 'ltr';
}

/**
 * Safely renders matched Arabic & English tokens inside <mark> elements
 * using React JSX bindings (never dangerouslySetInnerHTML) and preserving original text verbatim.
 */
export function HighlightedText({
  text,
  query,
  languageMode = 'auto',
  className = '',
  forceDir,
}: HighlightedTextProps) {
  const segments = buildHighlightSegments(text, query, languageMode);
  const dir = forceDir ?? detectDirection(text);

  return (
    <span dir={dir} className={`${dir === 'rtl' ? 'text-right' : 'text-left'} ${className}`}>
      {segments.map((seg, idx) =>
        seg.highlighted ? (
          <mark
            key={idx}
            className="bg-sky-200/80 dark:bg-sky-500/30 text-slate-950 dark:text-sky-100 rounded px-0.5 font-medium"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={idx}>{seg.text}</span>
        )
      )}
    </span>
  );
}
