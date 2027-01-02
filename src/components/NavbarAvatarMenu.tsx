import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LayoutDashboard, LogOut, Settings } from 'lucide-react';
import type { PublicUser, UserRole } from '../types/domain.ts';

const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin Operasional',
  partner_group: 'Partner Grup',
  partner: 'Partner Reseller',
  client: 'Client',
};

export function UserOutlined({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="64 64 896 896"
      focusable="false"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M858.5 763.6a374 374 0 00-80.6-119.5 375.63 375.63 0 00-119.5-80.6c-.4-.2-.8-.3-1.2-.5C719.5 518 760 444.7 760 362c0-137-111-248-248-248S264 225 264 362c0 82.7 40.5 156 102.8 201.1-.4.2-.8.3-1.2.5-44.8 18.9-85 46-119.5 80.6a375.63 375.63 0 00-80.6 119.5A371.7 371.7 0 00136 901.8a8 8 0 008 8.2h60c4.4 0 7.9-3.5 8-7.8 2-77.2 33-149.5 87.8-204.3 56.7-56.7 132-87.9 212.2-87.9s155.5 31.2 212.2 87.9C779 752.7 810 825 812 902.2c.1 4.4 3.6 7.8 8 7.8h60a8 8 0 008-8.2c-1-47.8-10.9-94.3-29.5-138.2zM512 534c-45.9 0-89.1-17.9-121.6-50.4S340 407.9 340 362c0-45.9 17.9-89.1 50.4-121.6S466.1 190 512 190s89.1 17.9 121.6 50.4S684 316.1 684 362c0 45.9-17.9 89.1-50.4 121.6S557.9 534 512 534z" />
    </svg>
  );
}

export function Avatar({
  alt,
  children,
  className = '',
}: {
  alt: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      role="img"
      aria-label={alt}
      title={alt}
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#BAE0FF] bg-[#E6F4FF] text-[#1677FF] dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-400 ${className}`}
    >
      {children}
    </span>
  );
}

interface NavbarAvatarMenuProps {
  user: PublicUser;
  onOpenSetting: () => void;
  onLogout: () => void;
  onOpenPortal?: () => void;
  showUserText?: boolean;
}

export function NavbarAvatarMenu({
  user,
  onOpenSetting,
  onLogout,
  onOpenPortal,
  showUserText = true,
}: NavbarAvatarMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-2.5 rounded-lg p-1 text-left transition-colors hover:bg-[#F5F6F8] focus-visible:outline-2 focus-visible:outline-[#1677FF] dark:hover:bg-slate-800"
      >
        <Avatar alt="Basic">
          <UserOutlined className="h-4 w-4" />
        </Avatar>
        {showUserText && (
          <div className="hidden pr-1 sm:block">
            <div className="max-w-[140px] truncate text-xs font-semibold text-[#1D2129] dark:text-white">
              {user.name}
            </div>
            <div className="max-w-[140px] truncate text-[11px] text-slate-500 dark:text-slate-400">
              {ROLE_LABELS[user.role]}
            </div>
          </div>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-56 overflow-hidden rounded-xl border border-[#E6E8EC] bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="border-b border-[#E6E8EC] px-4 py-3 dark:border-slate-800">
            <div className="truncate text-xs font-semibold text-[#1D2129] dark:text-white">
              {user.name}
            </div>
            <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {user.email}
            </div>
            <div className="mt-0.5 text-[11px] font-medium text-[#1677FF]">
              {ROLE_LABELS[user.role]}
              {user.partnerCode ? ` · ${user.partnerCode}` : ''}
            </div>
          </div>

          <div className="p-1.5">
            {onOpenPortal && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onOpenPortal();
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#1D2129] transition-colors hover:bg-[#F5F6F8] dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <LayoutDashboard className="h-3.5 w-3.5 text-slate-500" />
                <span>Buka Portal</span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onOpenSetting();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#1D2129] transition-colors hover:bg-[#F5F6F8] dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Settings className="h-3.5 w-3.5 text-slate-500" />
              <span>Setting</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onLogout();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-[#FF4D4F] transition-colors hover:bg-red-50 dark:hover:bg-red-950/30"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
