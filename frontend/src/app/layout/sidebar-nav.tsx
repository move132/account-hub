import { NavLink } from "react-router-dom";
import BookOpenText from "lucide-react/dist/esm/icons/book-open-text.mjs";
import Key from "lucide-react/dist/esm/icons/key.mjs";
import LayoutDashboard from "lucide-react/dist/esm/icons/layout-dashboard.mjs";
import ListTodo from "lucide-react/dist/esm/icons/list-todo.mjs";
import ScrollText from "lucide-react/dist/esm/icons/scroll-text.mjs";
import Settings from "lucide-react/dist/esm/icons/settings.mjs";
import SquareTerminal from "lucide-react/dist/esm/icons/square-terminal.mjs";
import UsersRound from "lucide-react/dist/esm/icons/users-round.mjs";
import { cn } from "@/lib/cn";

const navGroups = [
  {
    label: "账号管理",
    items: [
      { to: "/overview", label: "账号总览", icon: LayoutDashboard },
      { to: "/tokens", label: "GPT账号", icon: Key },
      { to: "/dreamina", label: "即梦账号", icon: UsersRound },
    ],
  },
  {
    label: "系统管理",
    items: [
      { to: "/jobs", label: "批量任务", icon: ListTodo },
      { to: "/audit-logs", label: "审计日志", icon: ScrollText },
      { to: "/runtime-logs", label: "实时日志", icon: SquareTerminal },
      { to: "/settings", label: "系统设置", icon: Settings },
    ],
  },
  {
    label: "文档",
    items: [{ to: "/api-docs", label: "接口调用", icon: BookOpenText }],
  },
] as const;

export function SidebarNav({ label, onNavigate }: { label: string; onNavigate?: () => void }) {
  return (
    <nav aria-label={label} className="space-y-7">
      {navGroups.map((group) => (
        <div key={group.label} role="group" aria-label={group.label}>
          <p className="mb-2 px-3.5 text-xs font-semibold text-app-nav-foreground">{group.label}</p>
          <div className="space-y-1">
            {group.items.map(({ to, label: itemLabel, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    "group flex h-11 items-center gap-3 rounded-lg px-3.5 text-[14px] font-medium transition-colors",
                    isActive
                      ? "bg-app-nav-active text-app-nav-active-foreground"
                      : "text-app-nav-foreground hover:bg-app-nav-hover hover:text-app-foreground",
                  )
                }
              >
                <Icon aria-hidden="true" className="size-[18px] shrink-0" />
                <span className="flex-1">{itemLabel}</span>
                <span
                  aria-hidden="true"
                  className="size-1.5 shrink-0 rounded-full bg-app-primary opacity-0 group-aria-[current=page]:opacity-100"
                />
              </NavLink>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}
