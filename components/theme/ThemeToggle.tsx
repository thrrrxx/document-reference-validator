'use client';

import React from 'react';
import { Sun, Moon } from 'lucide-react';
import { useTheme } from './ThemeContext';
import { useLanguage } from '@/components/i18n/LanguageContext';

interface ThemeToggleProps {
  className?: string;
  showLabel?: boolean;
}

export default function ThemeToggle({ className = '', showLabel = false }: ThemeToggleProps) {
  const { isDark, toggleTheme } = useTheme();
  const { t } = useLanguage();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={`relative inline-flex items-center gap-2 p-2 rounded-lg text-gray-500 dark:text-[#94A3B8] hover:text-gray-900 dark:hover:text-neutral-100 hover:bg-gray-100 dark:hover:bg-[#1A1D24] transition focus:outline-hidden ${className}`}
      title={isDark ? t('Ubah ke Tema Terang', 'Switch to Light Mode') : t('Ubah ke Tema Gelap', 'Switch to Dark Mode')}
      aria-label={isDark ? t('Ubah ke Tema Terang', 'Switch to Light Mode') : t('Ubah ke Tema Gelap', 'Switch to Dark Mode')}
    >
      <div className="relative w-5 h-5 flex items-center justify-center">
        {isDark ? (
          <Sun className="w-5 h-5 text-amber-400 transition-transform duration-300 rotate-0 hover:rotate-45" />
        ) : (
          <Moon className="w-5 h-5 text-gray-600 transition-transform duration-300 rotate-0 hover:-rotate-12" />
        )}
      </div>
      {showLabel && (
        <span className="text-xs font-medium text-gray-700 dark:text-neutral-300">
          {isDark ? t('Tema Terang', 'Light Mode') : t('Tema Gelap', 'Dark Mode')}
        </span>
      )}
    </button>
  );
}
