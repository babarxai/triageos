"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  FlaskConical,
  Inbox,
  LayoutGrid,
  LogOut,
  PanelLeft,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatUserRoleLabel, type AuthenticatedUserContext } from "@/lib/auth-profile";
import { hardNavigate } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/components/brand-logo";

interface AppSidebarProps {
  user: AuthenticatedUserContext;
  queueCount: number | null;
}

interface NavItem {
  label: "Queue" | "Eval" | "Dashboard" | "Knowledge Base";
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number | null;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AppSidebar({ user, queueCount }: AppSidebarProps) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = React.useState(false);
  const [isSigningOut, setIsSigningOut] = React.useState(false);

  const navItems: NavItem[] = [
    {
      label: "Queue",
      href: "/queue",
      icon: Inbox,
      badge: queueCount,
    },
    {
      label: "Eval",
      href: "/eval",
      icon: FlaskConical,
    },
    {
      label: "Dashboard",
      href: "/dashboard",
      icon: LayoutGrid,
    },
    {
      label: "Knowledge Base",
      href: "/knowledge-base",
      icon: BookOpen,
    },
  ];

  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } finally {
      // Hard navigation: guarantees the server renders /login with the cleared
      // session cookies and no stale authenticated RSC payload.
      hardNavigate("/login");
    }
  }

  return (
    <aside
      className={cn(
        "flex h-screen shrink-0 flex-col border-r border-slate-200/80 bg-[#f4f6f9] transition-[width] duration-200 select-none",
        collapsed ? "w-[68px]" : "w-[256px]"
      )}
      aria-label="Primary Sidebar"
    >
      {/* Top Workspace / Brand Header */}
      <div
        className={cn(
          "flex h-14 items-center border-b border-slate-200/80 px-3.5",
          collapsed ? "justify-center" : "justify-between"
        )}
      >
        {!collapsed && (
          <Link
            href="/queue"
            className="flex items-center gap-2.5 min-w-0 focus-visible:outline-none"
          >
            <BrandLogo variant="blue" className="h-7 w-7 rounded-lg" />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold tracking-tight text-slate-900">
                TriageOS
              </p>
            </div>
          </Link>
        )}

        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200/60 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/20 cursor-pointer"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? (
            <BrandLogo variant="blue" className="h-7 w-7 rounded-lg" />
          ) : (
            <PanelLeft className="h-4 w-4" />
          )}
        </button>
      </div>

      {/* Workspace Label (when expanded) */}
      {!collapsed && (
        <div className="border-b border-slate-200/80 px-4 py-2.5">
          <p className="truncate text-xs font-medium text-slate-500">
            {user.workspaceName}
          </p>
        </div>
      )}

      {/* Main Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Workspace Navigation">
        {!collapsed && (
          <p className="mb-2 px-2.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Menu
          </p>
        )}

        <ul className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              pathname === item.href || pathname.startsWith(`${item.href}/`);

            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  title={collapsed ? item.label : undefined}
                  aria-current={isActive ? "page" : undefined}
                  className={cn(
                    "group flex items-center rounded-lg text-[13.5px] transition-all",
                    collapsed ? "justify-center px-2 py-2.5" : "justify-between px-3 py-2",
                    isActive
                      ? "border border-slate-200/90 bg-white font-medium text-slate-900 shadow-xs"
                      : "border border-transparent font-normal text-slate-600 hover:bg-slate-200/50 hover:text-slate-900"
                  )}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0",
                        isActive
                          ? "text-blue-600"
                          : "text-slate-500 group-hover:text-slate-800"
                      )}
                    />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </span>

                  {!collapsed && item.badge !== undefined && item.badge !== null && (
                    <span
                      className={cn(
                        "ml-2 inline-flex min-w-[20px] items-center justify-center rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
                        isActive
                          ? "bg-slate-100 text-slate-700"
                          : "text-slate-500"
                      )}
                    >
                      {item.badge}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Bottom User Identity & Logout */}
      <div className="border-t border-slate-200/80 p-3">
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700"
              title={`${user.fullName} (${formatUserRoleLabel(user.role)})`}
            >
              {getInitials(user.fullName)}
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={isSigningOut}
              className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-50 cursor-pointer"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 rounded-lg px-1.5 py-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700">
                {getInitials(user.fullName)}
              </div>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium text-slate-900 leading-tight">
                  {user.fullName}
                </p>
                <p className="truncate text-[11px] text-slate-500 leading-tight mt-0.5">
                  {formatUserRoleLabel(user.role)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleSignOut}
              disabled={isSigningOut}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/20 disabled:opacity-50 cursor-pointer"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
