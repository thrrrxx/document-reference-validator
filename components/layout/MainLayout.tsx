'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Menu, Search } from 'lucide-react';
import Sidebar from './Sidebar';
import ThemeToggle from '@/components/theme/ThemeToggle';
import LanguageToggle from '@/components/i18n/LanguageToggle';
import { useLanguage } from '@/components/i18n/LanguageContext';

interface MainLayoutProps {
  children: React.ReactNode;
}

export default function MainLayout({ children }: MainLayoutProps) {
  const { t } = useLanguage();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [userInitials, setUserInitials] = useState<string>('U');
  const [userImage, setUserImage] = useState<string | null>(null);

  useEffect(() => {
    async function loadUser() {
      try {
        const res = await fetch('/api/auth/me');
        const json = await res.json();
        if (json.success && json.user) {
          if (json.user.name) {
            const parts = json.user.name.trim().split(/\s+/);
            const initials =
              parts.length >= 2
                ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
                : json.user.name.slice(0, 2).toUpperCase();
            setUserInitials(initials);
          }
          if (json.user.image !== undefined) {
            setUserImage(json.user.image);
          }
        }
      } catch {
        // ignore
      }
    }

    loadUser();

    const handleUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<{ name?: string; image?: string | null }>;
      if (customEvent.detail) {
        if (customEvent.detail.name) {
          const parts = customEvent.detail.name.trim().split(/\s+/);
          const initials =
            parts.length >= 2
              ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
              : customEvent.detail.name.slice(0, 2).toUpperCase();
          setUserInitials(initials);
        }
        if (customEvent.detail.image !== undefined) {
          setUserImage(customEvent.detail.image);
        }
      }
    };

    window.addEventListener('user-profile-updated', handleUpdate);
    return () => window.removeEventListener('user-profile-updated', handleUpdate);
  }, []);


  return (
    <div className="min-h-screen flex bg-gray-50 dark:bg-[#0A0B0E] text-gray-900 dark:text-[#F8FAFC] transition-colors duration-200">
      {/* 1. Sidebar Component (Desktop sticky & Mobile Drawer) */}
      <Sidebar
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
      />

      {/* 2. Main Content Wrapper */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Top Header */}
        <header className="h-16 bg-white dark:bg-[#12141A] border-b border-gray-200 dark:border-white/[0.08] sticky top-0 z-20 px-4 sm:px-6 lg:px-8 flex items-center justify-between shadow-xs transition-colors duration-200">
          {/* Left section: Hamburger (Mobile) + Global Search */}
          <div className="flex items-center gap-4 flex-1 max-w-xl">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg text-gray-500 dark:text-[#94A3B8] hover:text-gray-900 dark:hover:text-neutral-100 hover:bg-gray-100 dark:hover:bg-[#1A1D24] transition focus:outline-hidden"
              aria-label="Open sidebar"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Search Bar */}
            <div className="relative w-full max-w-md hidden sm:block">
              <Search className="absolute left-3.5 top-2.5 w-4 h-4 text-gray-400 dark:text-[#94A3B8] pointer-events-none" />
              <input
                type="text"
                placeholder={t('Cari referensi, dokumen, atau tag...', 'Search references, documents, or tags...')}
                className="w-full bg-gray-50/80 dark:bg-[#1A1D24] hover:bg-gray-50 dark:hover:bg-[#1A1D24] focus:bg-white dark:focus:bg-[#1A1D24] text-sm text-gray-900 dark:text-[#F8FAFC] placeholder:text-gray-400 dark:placeholder:text-[#94A3B8] pl-10 pr-12 py-2 border border-gray-200 dark:border-white/[0.08] rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
              />
              <div className="absolute right-2.5 top-2.5 flex items-center gap-0.5 pointer-events-none">
                <kbd className="px-1.5 py-0.5 text-[10px] font-semibold text-gray-400 dark:text-[#94A3B8] bg-gray-200/60 dark:bg-[#12141A] rounded border border-gray-300/50 dark:border-white/[0.08]">
                  Ctrl K
                </kbd>
              </div>
            </div>
          </div>

          {/* Right section: System Status, ThemeToggle, Notifications & Profile Shortcut */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* System Status Pill */}
            <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-[#10B981]/10 border border-emerald-200/60 dark:border-[#10B981]/30 text-emerald-700 dark:text-[#10B981] text-xs font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-[#10B981] animate-pulse" />
              <span>Validator Online</span>
            </div>

            {/* Language Switcher (ID / EN) */}
            <LanguageToggle />

            {/* Theme Toggle Button (Light/Dark Mode) */}
            <ThemeToggle />


            <div className="h-6 w-px bg-gray-200 dark:bg-neutral-700 mx-0.5 sm:mx-1 hidden sm:block" />

            {/* Quick Profile Icon link */}
            <Link
              href="/dashboard/settings/profile"
              className="flex items-center gap-2 p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-[#1A1D24] transition group"
              title="View profile settings"
            >
              <div className="w-8 h-8 rounded-full bg-blue-600 text-white font-semibold text-xs flex items-center justify-center shadow-xs group-hover:bg-blue-700 transition uppercase overflow-hidden">
                {userImage ? (
                  <img
                    src={userImage}
                    alt="Profile"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  userInitials
                )}
              </div>

            </Link>
          </div>
        </header>

        {/* Page Content Body */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <div className="max-w-7xl mx-auto">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
