'use client';

import React, { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams, useRouter } from 'next/navigation';
import {
  Home,
  Search,
  Settings,
  HelpCircle,
  ChevronDown,
  ChevronRight,
  LogOut,
  User,
  X,
  ShieldCheck,
  FileText,
  Package
} from 'lucide-react';
import { useLanguage } from '@/components/i18n/LanguageContext';

interface SubItem {
  name: string;
  path: string;
  badge?: number;
}

interface NavItem {
  name: string;
  label: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  subItems?: SubItem[];
}

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

function SidebarNavInner({ onClose }: { onClose: () => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { t } = useLanguage();

  const [missingCount, setMissingCount] = useState<number>(0);
  const [currentUser, setCurrentUser] = useState<{
    name: string;
    email: string;
    image?: string | null;
  } | null>(null);

  const fetchStats = useCallback(async () => {
    try {
      const res = await fetch('/api/references');
      const json = await res.json();
      if (json.success && json.stats) {
        setMissingCount(Number(json.stats.missing) || 0);
      }
    } catch {
      // ignore network errors
    }
  }, []);

  const fetchUser = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me');
      const json = await res.json();
      if (json.success && json.user) {
        setCurrentUser({
          name: json.user.name || 'User',
          email: json.user.email,
          image: json.user.image || null,
        });
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    fetchStats();
    fetchUser();

    const handleUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<{ missing?: number }>;
      if (customEvent.detail && typeof customEvent.detail.missing === 'number') {
        setMissingCount(customEvent.detail.missing);
      } else {
        fetchStats();
      }
    };

    const handleUserUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<{ name?: string; email?: string; image?: string | null }>;
      if (customEvent.detail) {
        setCurrentUser((prev) => ({
          name: customEvent.detail.name || prev?.name || 'User',
          email: customEvent.detail.email || prev?.email || '',
          image: customEvent.detail.image !== undefined ? customEvent.detail.image : prev?.image || null,
        }));
      }
    };


    window.addEventListener('references-updated', handleUpdate);
    window.addEventListener('user-profile-updated', handleUserUpdate);
    return () => {
      window.removeEventListener('references-updated', handleUpdate);
      window.removeEventListener('user-profile-updated', handleUserUpdate);
    };
  }, [fetchStats, fetchUser]);

  const navigationItems: NavItem[] = useMemo(() => [
    {
      name: 'Home',
      label: t('Beranda', 'Home'),
      path: '/dashboard',
      icon: Home,
    },
    {
      name: 'References',
      label: t('Dokumen', 'References'),
      path: '/dashboard/references',
      icon: Search,
      badge: missingCount > 0 ? missingCount : undefined,
      subItems: [
        { name: t('Semua Dokumen', 'All Document'), path: '/dashboard/references' },
        {
          name: t('Belum Lengkap', 'Missing'),
          path: '/dashboard/references?status=missing',
          badge: missingCount > 0 ? missingCount : undefined,
        },
        { name: t('Lengkap', 'Complete'), path: '/dashboard/references?status=complete' },
      ],
    },
    {
      name: 'DocumentContents',
      label: t('Isi Dokumen', 'Document Contents'),
      path: '/dashboard/documents',
      icon: FileText,
      subItems: [
        { name: 'BOM - Bill of Materials', path: '/dashboard/documents/bom' },
        { name: 'PR - Purchase Requisition', path: '/dashboard/documents/pr' },
        { name: 'PO - Purchase Order', path: '/dashboard/documents/po' },
        { name: 'GRN - Goods Received Note', path: '/dashboard/documents/grn' },
        { name: 'PI - Purchase Invoice', path: '/dashboard/documents/pi' },
        { name: 'PP - Payment Proof', path: '/dashboard/documents/pp' },
      ],
    },
    {
      name: 'MasterItems',
      label: t('Master Material', 'Master Items'),
      path: '/dashboard/items',
      icon: Package,
    },
    {
      name: 'Settings',
      label: t('Pengaturan', 'Settings'),
      path: '/dashboard/settings',
      icon: Settings,
      subItems: [
        { name: t('Profil', 'Profile'), path: '/dashboard/settings/profile' },
        { name: t('Keamanan', 'Security'), path: '/dashboard/settings/security' },
      ],
    },
  ], [missingCount, t]);

  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({
    References: true, // Default open References as primary focus
  });
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);

  // Combine pathname and search string to match full query paths
  const currentFullPath = searchParams?.toString()
    ? `${pathname}?${searchParams.toString()}`
    : pathname;

  const isSubItemActive = (subPath: string) => {
    const [subItemPath, subItemQuery] = subPath.split('?');
    if (pathname !== subItemPath) return false;

    if (subItemQuery) {
      const targetParams = new URLSearchParams(subItemQuery);
      for (const [key, val] of targetParams.entries()) {
        const currentVal = searchParams?.get(key);
        if (key === 'status') {
          if (val === 'missing' && (currentVal === 'missing' || currentVal === 'pending')) continue;
          if (val === 'complete' && (currentVal === 'complete' || currentVal === 'valid')) continue;
        }
        if (currentVal !== val) {
          return false;
        }
      }
      return true;
    }

    // Default item without query parameters (e.g. "All References", "All Documents")
    // Active only when no active filter query parameters exist (or status === 'all')
    const currentStatus = searchParams?.get('status');
    const currentView = searchParams?.get('view');
    const currentSort = searchParams?.get('sort');

    return (!currentStatus || currentStatus === 'all') && !currentView && !currentSort;
  };

  // Auto-expand item if current path matches any sub-item
  useEffect(() => {
    navigationItems.forEach((item) => {
      if (item.subItems) {
        const isChildActive = item.subItems.some((sub) => isSubItemActive(sub.path));
        if (isChildActive) {
          setExpandedItems((prev) => ({ ...prev, [item.name]: true }));
        }
      }
    });
  }, [pathname, searchParams]);

  // Read saved expanded state from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem('sidebar_expanded_state');
      if (saved) {
        setExpandedItems((prev) => ({ ...prev, ...JSON.parse(saved) }));
      }
    } catch {
      // ignore
    }
  }, []);

  const toggleExpand = (itemName: string) => {
    setExpandedItems((prev) => {
      const next = { ...prev, [itemName]: !prev[itemName] };
      try {
        localStorage.setItem('sidebar_expanded_state', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const isParentActive = (item: NavItem) => {
    if (item.path === '/dashboard') {
      return pathname === '/dashboard';
    }
    return pathname.startsWith(item.path);
  };

  const handleSignOut = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    router.push('/auth/login');
  };

  const userDisplayName = currentUser?.name || 'Pengguna';
  const userDisplayEmail = currentUser?.email || '';
  const userInitials = (function () {
    if (!userDisplayName) return 'U';
    const parts = userDisplayName.trim().split(/\s+/);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return userDisplayName.slice(0, 2).toUpperCase();
  })();

  return (
    <div className="flex flex-col h-full bg-white dark:bg-[#12141A] border-r border-gray-200 dark:border-white/[0.08] transition-colors duration-200">
      {/* 1. Header / Logo Area */}
      <div className="h-16 px-6 flex items-center justify-between border-b border-gray-100 dark:border-white/[0.08] flex-shrink-0">
        <Link href="/dashboard" className="flex items-center gap-3 group" onClick={onClose}>
          <div className="w-9 h-9 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold text-lg shadow-sm shadow-blue-200 dark:shadow-none group-hover:bg-blue-700 transition">
            V
          </div>
          <div className="flex flex-col">
            <span className="font-bold text-gray-900 dark:text-[#F8FAFC] text-base leading-tight">Validex</span>
            <span className="text-[11px] text-gray-400 dark:text-[#94A3B8] font-medium tracking-tight">Validate. Organize. Trust.</span>
          </div>
        </Link>
        {/* Close Button for Mobile */}
        <button
          type="button"
          onClick={onClose}
          className="lg:hidden p-1.5 rounded-lg text-gray-400 dark:text-[#94A3B8] hover:text-gray-700 dark:hover:text-neutral-200 hover:bg-gray-100 dark:hover:bg-[#1A1D24] transition"
          aria-label="Close sidebar"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* 2. Scrollable Navigation List */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1.5 custom-scrollbar">
        <div className="px-3 pb-2 text-[11px] font-semibold text-gray-400 dark:text-[#94A3B8] uppercase tracking-wider">
          Main Navigation
        </div>

        {navigationItems.map((item) => {
          const Icon = item.icon;
          const hasChildren = Boolean(item.subItems && item.subItems.length > 0);
          const isExpanded = Boolean(expandedItems[item.name]);
          const parentActive = isParentActive(item);

          return (
            <div key={item.name} className="space-y-0.5">
              {hasChildren ? (
                <div
                  className={`group flex items-center justify-between w-full px-3 py-2 rounded-lg text-[13.5px] transition-all duration-200 ease-out active:opacity-80 cursor-pointer select-none ${
                    parentActive
                      ? 'bg-blue-50/90 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400 font-semibold'
                      : 'text-gray-700 dark:text-neutral-300 font-medium hover:bg-gray-100/80 dark:hover:bg-[#1A1D24]/80 hover:text-gray-900 dark:hover:text-[#F8FAFC]'
                  }`}
                  onClick={() => toggleExpand(item.name)}
                >
                  <div className="flex items-center gap-3">
                    <span className="relative w-5 h-5 flex items-center justify-center flex-shrink-0">
                      <span
                        className={`absolute w-[3px] h-4 rounded-full bg-blue-600 dark:bg-blue-400 transition-opacity duration-200 ${
                          parentActive ? 'opacity-100' : 'opacity-0'
                        }`}
                      />
                      <Icon
                        className={`w-[18px] h-[18px] text-gray-500 dark:text-[#94A3B8] group-hover:text-gray-700 dark:group-hover:text-neutral-200 transition-opacity duration-200 ${
                          parentActive ? 'opacity-0' : 'opacity-100'
                        }`}
                      />
                    </span>
                    <span className="transition-transform duration-200 ease-out group-hover:translate-x-0.5">
                      {item.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {Boolean(item.badge && item.badge > 0) && (
                      <span className="px-1.5 py-0.5 text-[11px] font-bold text-white bg-blue-600 rounded-full">
                        {item.badge}
                      </span>
                    )}
                    <ChevronRight
                      className={`w-4 h-4 transition-transform duration-200 ease-out ${
                        isExpanded ? 'rotate-90' : 'rotate-0'
                      } ${
                        parentActive
                          ? 'text-blue-600 dark:text-blue-400'
                          : 'text-gray-400 dark:text-[#94A3B8]'
                      }`}
                    />
                  </div>
                </div>
              ) : (
                <Link
                  href={item.path}
                  onClick={onClose}
                  className={`group flex items-center justify-between px-3 py-2 rounded-lg text-[13.5px] transition-all duration-200 ease-out active:opacity-80 ${
                    parentActive
                      ? 'bg-blue-50/90 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400 font-semibold'
                      : 'text-gray-700 dark:text-neutral-300 font-medium hover:bg-gray-100/80 dark:hover:bg-[#1A1D24]/80 hover:text-gray-900 dark:hover:text-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="relative w-5 h-5 flex items-center justify-center flex-shrink-0">
                      <span
                        className={`absolute w-[3px] h-4 rounded-full bg-blue-600 dark:bg-blue-400 transition-opacity duration-200 ${
                          parentActive ? 'opacity-100' : 'opacity-0'
                        }`}
                      />
                      <Icon
                        className={`w-[18px] h-[18px] text-gray-500 dark:text-[#94A3B8] group-hover:text-gray-700 dark:group-hover:text-neutral-200 transition-opacity duration-200 ${
                          parentActive ? 'opacity-0' : 'opacity-100'
                        }`}
                      />
                    </span>
                    <span className="transition-transform duration-200 ease-out group-hover:translate-x-0.5">
                      {item.label}
                    </span>
                  </div>
                  {Boolean(item.badge && item.badge > 0) && (
                    <span className="px-1.5 py-0.5 text-[11px] font-bold text-white bg-blue-600 rounded-full">
                      {item.badge}
                    </span>
                  )}
                </Link>
              )}

              {/* Smooth Accordion Sub-items tree with dashed vertical connector */}
              {hasChildren && (
                <div
                  className={`grid transition-all duration-200 ease-out ${
                    isExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                  }`}
                >
                  <div className="overflow-hidden">
                    <div className="ml-[21px] pl-4 py-1 space-y-0.5 border-l border-dashed border-gray-300 dark:border-white/[0.15]">
                      {item.subItems?.map((sub) => {
                        const active = isSubItemActive(sub.path);
                        return (
                          <Link
                            key={sub.path}
                            href={sub.path}
                            onClick={onClose}
                            className={`group flex items-center justify-between px-3 py-1.5 rounded-lg text-[13px] transition-all duration-200 ease-out active:opacity-80 ${
                              active
                                ? 'bg-blue-50/90 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400 font-semibold'
                                : 'text-gray-500 dark:text-[#94A3B8] font-normal hover:bg-gray-100/80 dark:hover:bg-[#1A1D24]/80 hover:text-gray-900 dark:hover:text-[#F8FAFC]'
                            }`}
                          >
                            <span className="truncate transition-transform duration-200 ease-out group-hover:translate-x-0.5">
                              {sub.name}
                            </span>
                            {Boolean(sub.badge && sub.badge > 0) && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold text-white bg-blue-600 rounded-full">
                                {sub.badge}
                              </span>
                            )}
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* 3. Divider & Secondary items */}
        <div className="pt-4 pb-2">
          <div className="border-t border-gray-100 dark:border-white/[0.08]" />
        </div>

        <div className="px-3 pb-2 text-[11px] font-semibold text-gray-400 dark:text-[#94A3B8] uppercase tracking-wider">
          {t('Bantuan', 'Support')}
        </div>

        <Link
          href="/dashboard/help"
          onClick={onClose}
          className={`group flex items-center gap-3 px-3 py-2 rounded-lg text-[13.5px] transition-all duration-200 ease-out active:opacity-80 ${
            pathname.startsWith('/dashboard/help')
              ? 'bg-blue-50/90 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400 font-semibold'
              : 'text-gray-700 dark:text-neutral-300 font-medium hover:bg-gray-100/80 dark:hover:bg-[#1A1D24]/80 hover:text-gray-900 dark:hover:text-[#F8FAFC]'
          }`}
        >
          <span className="relative w-5 h-5 flex items-center justify-center flex-shrink-0">
            <span
              className={`absolute w-[3px] h-4 rounded-full bg-blue-600 dark:bg-blue-400 transition-opacity duration-200 ${
                pathname.startsWith('/dashboard/help') ? 'opacity-100' : 'opacity-0'
              }`}
            />
            <HelpCircle
              className={`w-[18px] h-[18px] text-gray-500 dark:text-[#94A3B8] group-hover:text-gray-700 dark:group-hover:text-neutral-200 transition-opacity duration-200 ${
                pathname.startsWith('/dashboard/help') ? 'opacity-0' : 'opacity-100'
              }`}
            />
          </span>
          <span className="transition-transform duration-200 ease-out group-hover:translate-x-0.5">
            {t('Pusat Bantuan', 'Help & Support')}
          </span>
        </Link>
      </nav>

      {/* 4. User Profile Section & Dropdown */}
      <div className="p-3 border-t border-gray-100 dark:border-white/[0.08] flex-shrink-0 relative">
        {/* Dropdown Popover */}
        {isProfileMenuOpen && (
          <div className="absolute bottom-full left-3 right-3 mb-2 bg-white dark:bg-[#1A1D24] rounded-xl shadow-xl border border-gray-100 dark:border-white/[0.08] py-1.5 z-50 animate-in fade-in slide-in-from-bottom-2 duration-150">
            <div className="px-3.5 py-2 border-b border-gray-100 dark:border-white/[0.08]">
              <p className="text-xs font-semibold text-gray-900 dark:text-[#F8FAFC]">{t('Masuk sebagai', 'Signed in as')}</p>
              <p className="text-xs text-gray-500 dark:text-[#94A3B8] truncate">{userDisplayEmail || userDisplayName}</p>
            </div>

            <Link
              href="/dashboard/settings/profile"
              onClick={() => {
                setIsProfileMenuOpen(false);
                onClose();
              }}
              className="flex items-center gap-2.5 px-3.5 py-2 text-xs text-gray-700 dark:text-neutral-300 hover:bg-gray-50 dark:hover:bg-[#1A1D24]/60 hover:text-gray-900 dark:hover:text-white transition"
            >
              <User className="w-4 h-4 text-gray-400 dark:text-[#94A3B8]" />
              <span>{t('Profil Saya', 'My Profile')}</span>
            </Link>

            <Link
              href="/dashboard/settings"
              onClick={() => {
                setIsProfileMenuOpen(false);
                onClose();
              }}
              className="flex items-center gap-2.5 px-3.5 py-2 text-xs text-gray-700 dark:text-neutral-300 hover:bg-gray-50 dark:hover:bg-[#1A1D24]/60 hover:text-gray-900 dark:hover:text-white transition"
            >
              <Settings className="w-4 h-4 text-gray-400 dark:text-[#94A3B8]" />
              <span>{t('Pengaturan', 'Settings')}</span>
            </Link>

            <div className="border-t border-gray-100 dark:border-white/[0.08] my-1" />

            <button
              type="button"
              onClick={handleSignOut}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition text-left cursor-pointer"
            >
              <LogOut className="w-4 h-4 text-red-500 dark:text-red-400" />
              <span>{t('Keluar', 'Sign Out')}</span>
            </button>
          </div>
        )}

        {/* Profile Card / Trigger */}
        <button
          type="button"
          onClick={() => setIsProfileMenuOpen(!isProfileMenuOpen)}
          className="w-full flex items-center justify-between p-2 rounded-lg hover:bg-gray-50 dark:hover:bg-[#1A1D24]/60 transition text-left cursor-pointer"
          aria-expanded={isProfileMenuOpen}
          aria-haspopup="true"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-blue-100 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400 font-bold text-xs flex items-center justify-center flex-shrink-0 border border-blue-200 dark:border-blue-500/30 uppercase overflow-hidden">
              {currentUser?.image ? (
                <img
                  src={currentUser.image}
                  alt={userDisplayName}
                  className="w-full h-full object-cover"
                />
              ) : (
                userInitials
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-gray-900 dark:text-[#F8FAFC] truncate">{userDisplayName}</p>
              <p className="text-xs text-gray-500 dark:text-[#94A3B8] truncate">{userDisplayEmail}</p>
            </div>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-gray-400 dark:text-[#94A3B8] transition-transform duration-200 ${
              isProfileMenuOpen ? 'rotate-180 text-gray-600 dark:text-neutral-300' : ''
            }`}
          />
        </button>
      </div>
    </div>
  );
}

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  return (
    <>
      {/* Desktop Persistent Sidebar (Fixed 280px on desktop) */}
      <aside className="hidden lg:block w-[280px] h-screen sticky top-0 flex-shrink-0 z-30">
        <Suspense
          fallback={
            <div className="w-[280px] h-screen bg-white dark:bg-[#12141A] border-r border-gray-200 dark:border-white/[0.08] p-6">
              <div className="h-8 bg-gray-100 dark:bg-[#1A1D24] rounded animate-pulse mb-6" />
              <div className="space-y-3">
                <div className="h-6 bg-gray-100 dark:bg-[#1A1D24] rounded animate-pulse" />
                <div className="h-6 bg-gray-100 dark:bg-[#1A1D24] rounded animate-pulse" />
                <div className="h-6 bg-gray-100 dark:bg-[#1A1D24] rounded animate-pulse" />
              </div>
            </div>
          }
        >
          <SidebarNavInner onClose={onClose} />
        </Suspense>
      </aside>

      {/* Mobile Backdrop & Drawer (<lg screens) */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-gray-900/60 backdrop-blur-xs z-40 lg:hidden transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed top-0 bottom-0 left-0 w-[280px] bg-white dark:bg-[#12141A] border-r border-gray-200 dark:border-white/[0.08] z-50 lg:hidden transform transition-transform duration-300 ease-in-out shadow-2xl ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <Suspense
          fallback={
            <div className="w-full h-full bg-white dark:bg-[#12141A] p-6">
              <div className="h-8 bg-gray-100 dark:bg-[#1A1D24] rounded animate-pulse mb-6" />
            </div>
          }
        >
          <SidebarNavInner onClose={onClose} />
        </Suspense>
      </aside>
    </>
  );
}
