import { useState } from 'react';
import { FileText, Image as ImageIcon, User } from 'lucide-react';
import { sanitizeUrl } from '../lib/firebase';

export function SafeAvatar({
  src,
  alt,
  size = 'md',
  fallbackLabel,
}: {
  src?: string;
  alt: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  fallbackLabel?: string;
}) {
  const [failed, setFailed] = useState(false);
  const safeSrc = sanitizeUrl(src || '');

  const sizeClass =
    size === 'sm'
      ? 'w-8 h-8 text-xs'
      : size === 'lg'
        ? 'w-12 h-12 text-sm'
        : size === 'xl'
          ? 'w-16 h-16 text-lg'
          : 'w-10 h-10 text-xs';

  const initials = (fallbackLabel || alt || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  if (!safeSrc || failed) {
    return (
      <div
        className={`${sizeClass} shrink-0 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold flex items-center justify-center border border-slate-300/60 dark:border-slate-700/80`}
        aria-label={alt}
      >
        {initials || <User className="w-4 h-4 text-slate-500" />}
      </div>
    );
  }

  return (
    <img
      src={safeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} shrink-0 rounded-full object-cover border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900`}
    />
  );
}

export function SafeThumbnail({
  src,
  alt,
  kind = 'image',
  className = 'w-full h-40',
}: {
  src?: string;
  alt: string;
  kind?: 'image' | 'document' | 'video';
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const safeSrc = sanitizeUrl(src || '');

  if (!safeSrc || failed || kind !== 'image') {
    return (
      <div
        className={`${className} rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center gap-2 text-slate-400 p-4 text-center`}
      >
        {kind === 'document' ? (
          <FileText className="w-6 h-6" />
        ) : (
          <ImageIcon className="w-6 h-6" />
        )}
        <span className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 max-w-[180px]">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={safeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} rounded-lg object-cover border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900`}
    />
  );
}
