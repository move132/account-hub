import * as RadixSwitch from "radix-ui/switch";
import * as RadixSelect from "radix-ui/select";
import * as RadixCheckbox from "radix-ui/checkbox";
import * as RadixProgress from "radix-ui/progress";
import Check from "lucide-react/dist/esm/icons/check.mjs";
import ChevronDown from "lucide-react/dist/esm/icons/chevron-down.mjs";

export function Switch({
  checked,
  onCheckedChange,
  disabled,
  "aria-label": ariaLabel,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  return (
    <RadixSwitch.Root
      aria-label={ariaLabel}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      className="relative h-5 w-9 shrink-0 rounded-full border border-app-border bg-app-muted outline-none transition-colors data-[state=checked]:border-app-primary data-[state=checked]:bg-app-primary disabled:opacity-50"
    >
      <RadixSwitch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[1rem]" />
    </RadixSwitch.Root>
  );
}

export function Checkbox({
  checked,
  onCheckedChange,
  label,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <RadixCheckbox.Root
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onCheckedChange={(value) => onCheckedChange(value === true)}
      className="grid size-4 cursor-pointer place-items-center rounded border border-app-subtle/55 bg-app-surface text-[11px] text-white outline-none transition-colors hover:border-app-primary dark:border-app-subtle/80 dark:bg-app-hover dark:text-black data-[state=checked]:border-app-primary data-[state=checked]:bg-app-primary disabled:pointer-events-none disabled:opacity-40"
    >
      <RadixCheckbox.Indicator>
        <Check aria-hidden="true" className="size-3" strokeWidth={2.25} />
      </RadixCheckbox.Indicator>
    </RadixCheckbox.Root>
  );
}

export function Progress({ value, label = "进度" }: { value: number; label?: string }) {
  const normalized = Math.max(0, Math.min(100, value));
  return (
    <RadixProgress.Root value={normalized} aria-label={label} className="h-1.5 overflow-hidden rounded-full bg-app-muted">
      <RadixProgress.Indicator
        className="h-full rounded-full bg-app-primary transition-transform"
        style={{ transform: `translateX(-${100 - normalized}%)` }}
      />
    </RadixProgress.Root>
  );
}

export function Select({
  value,
  onValueChange,
  options,
  placeholder,
  ariaLabel = "选择选项",
}: {
  value?: string;
  onValueChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  placeholder?: string;
  ariaLabel?: string;
}) {
  return (
    <RadixSelect.Root value={value} onValueChange={onValueChange}>
      <RadixSelect.Trigger
        aria-label={ariaLabel}
        className="inline-flex h-8 min-w-28 items-center justify-between gap-2 rounded-md border border-app-border bg-app-surface px-2 text-xs outline-none transition-colors hover:bg-app-nav-active hover:text-app-nav-active-foreground focus:border-app-primary focus:ring-0 focus-visible:!outline-none data-[state=open]:border-app-primary"
      >
        <RadixSelect.Value placeholder={placeholder} />
        <RadixSelect.Icon>
          <ChevronDown aria-hidden="true" className="size-3.5" />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={6}
          collisionPadding={10}
          className="z-50 overflow-hidden rounded-lg border border-app-border bg-app-surface shadow-xl"
        >
          <RadixSelect.Viewport className="max-h-72 overflow-y-auto p-1">
            {options.map((option) => (
              <RadixSelect.Item
                key={option.value}
                value={option.value}
                className="relative flex h-7 min-w-32 cursor-pointer select-none items-center rounded-md pl-7 pr-2.5 text-xs outline-none data-[state=checked]:bg-app-nav-active data-[state=checked]:text-app-nav-active-foreground data-[highlighted]:bg-app-nav-active data-[highlighted]:text-app-nav-active-foreground"
              >
                <RadixSelect.ItemIndicator className="absolute left-2">
                  <Check aria-hidden="true" className="size-3" strokeWidth={2.25} />
                </RadixSelect.ItemIndicator>
                <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}
