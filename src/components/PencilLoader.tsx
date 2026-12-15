import React from 'react';

interface PencilLoaderProps {
  label?: string;
}

/**
 * Minimalist static loading indicator without motion animations or boxy borders.
 */
export const PencilLoader: React.FC<PencilLoaderProps> = ({ label = 'Loading...' }) => {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl bg-[var(--bg-surface)] px-5 py-3.5 text-center">
      <div className="h-1 w-28 overflow-hidden rounded-full bg-[var(--bg-surface-alt)]">
        <div className="h-full w-1/2 rounded-full bg-[var(--primary-blue)]" />
      </div>
      <span className="font-mono text-xs font-medium text-[var(--ink-muted)]">{label}</span>
    </div>
  );
};
