import React from 'react';
import { Sun, Moon } from 'lucide-react';

interface SketchThemeToggleProps {
  isDark: boolean;
  onToggle: () => void;
  compact?: boolean;
}

/**
 * Clean static light/dark theme toggle button.
 */
export const SketchThemeToggle: React.FC<SketchThemeToggleProps> = ({
  isDark,
  onToggle,
  compact = false,
}) => {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={isDark ? 'Switch to light cream paper theme' : 'Switch to dark charcoal theme'}
      title={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
      className="sketch-btn-sm btn-paper inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
    >
      {isDark ? (
        <Sun className="h-3.5 w-3.5 text-[var(--primary-yellow)]" />
      ) : (
        <Moon className="h-3.5 w-3.5 text-[var(--primary-blue)]" />
      )}
      {!compact && <span>{isDark ? 'Light' : 'Dark'}</span>}
    </button>
  );
};
