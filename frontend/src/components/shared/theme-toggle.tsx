import Moon from "lucide-react/dist/esm/icons/moon.mjs";
import Sun from "lucide-react/dist/esm/icons/sun.mjs";
import { Button, cn } from "@/components/ui";
import { useTheme } from "@/providers/theme-provider";

export function ThemeToggle({
  className,
  iconClassName = "size-5",
}: {
  className?: string;
  iconClassName?: string;
}) {
  const { mode, toggleMode } = useTheme();
  const label = mode === "dark" ? "切换为浅色主题" : "切换为深色主题";

  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      aria-label={label}
      title={label}
      className={cn("size-9 px-0", className)}
      onClick={toggleMode}
    >
      {mode === "dark" ? (
        <Sun aria-hidden="true" className={iconClassName} />
      ) : (
        <Moon aria-hidden="true" className={iconClassName} />
      )}
    </Button>
  );
}
