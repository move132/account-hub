import { useState } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import LockKeyhole from "lucide-react/dist/esm/icons/lock-keyhole.mjs";
import LogOut from "lucide-react/dist/esm/icons/log-out.mjs";
import Menu from "lucide-react/dist/esm/icons/menu.mjs";
import ShieldCheck from "lucide-react/dist/esm/icons/shield-check.mjs";
import { ActionMenu, Button, ConfirmDialog, Dialog } from "@/components/ui";
import { ThemeToggle } from "@/components/shared";
import { PasswordForm } from "@/features/auth/password-form";
import { errorMessage } from "@/lib/api";
import { useAuth } from "@/providers/auth-provider";
import { useToast } from "@/providers/toast-provider";
import { SidebarNav } from "./sidebar-nav";

export function AppLayout() {
  const { session, logout } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const onLogout = async () => {
    try {
      await logout();
      navigate("/login");
    } catch (error) {
      notify("退出失败", errorMessage(error), "danger");
    }
  };

  const accountActions = [
    {
      label: "修改密码",
      icon: <LockKeyhole aria-hidden="true" className="size-3.5" />,
      onSelect: () => setPasswordOpen(true),
    },
    {
      label: "退出",
      icon: <LogOut aria-hidden="true" className="size-3.5" />,
      onSelect: () => setLogoutConfirmOpen(true),
      danger: true,
    },
  ];

  return (
    <div className="min-h-screen bg-app-background text-app-foreground">
      <a
        href="#main-content"
        className="fixed left-3 top-3 z-[120] -translate-y-20 rounded-lg bg-app-primary px-3 py-2 font-medium text-black focus:translate-y-0"
      >
        跳到主内容
      </a>
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 flex-col border-r border-app-border bg-app-sidebar md:flex">
        <div className="flex h-16 items-center justify-between gap-2 px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-md bg-app-primary text-white">
              <ShieldCheck className="size-[17px]" strokeWidth={2.2} />
            </span>
            <div className="min-w-0">
              <p className="truncate font-semibold tracking-tight">Account Hub</p>
              <p className="text-[11px] text-app-subtle">账号管理</p>
            </div>
          </div>
          <ThemeToggle />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6 pt-5">
          <SidebarNav label="主导航" />
        </div>
        <div className="border-t border-app-border p-3">
          <div className="flex items-center justify-between rounded-md px-1 py-1">
            <div>
              <p className="text-sm font-medium">{session?.username}</p>
              <p className="text-[11px] text-app-subtle">管理员</p>
            </div>
            <ActionMenu label="账户操作" items={accountActions} side="top" />
          </div>
        </div>
      </aside>
      <header className="sticky top-0 z-10 flex h-12 items-center justify-between border-b border-app-border bg-app-sidebar/95 px-4 backdrop-blur md:hidden">
        <Button size="sm" onClick={() => setMenuOpen(true)}>
          <Menu aria-hidden="true" className="size-3.5" />
          菜单
        </Button>
        <span className="font-semibold">Account Hub</span>
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <ActionMenu label="账户操作" items={accountActions} />
        </div>
      </header>
      <Dialog open={menuOpen} onOpenChange={setMenuOpen} title="导航">
        <SidebarNav label="移动端主导航" onNavigate={() => setMenuOpen(false)} />
      </Dialog>
      <Dialog open={passwordOpen} onOpenChange={setPasswordOpen} title="修改密码" description="修改后其他登录会话将失效">
        <PasswordForm onSaved={() => setPasswordOpen(false)} />
      </Dialog>
      <ConfirmDialog
        open={logoutConfirmOpen}
        onOpenChange={setLogoutConfirmOpen}
        title="退出登录"
        description="确定要退出当前账号吗？"
        confirmLabel="确认退出"
        danger
        onConfirm={() => void onLogout()}
      />
      <main
        id="main-content"
        className="min-h-[calc(100dvh-3rem)] bg-app-surface px-4 py-5 md:ml-60 md:min-h-dvh md:px-6 lg:px-8 dark:bg-app-background"
      >
        <div className="mx-auto max-w-[1440px] h-full">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
