import { Button, Input, Select } from "@/components/ui";

const targetKindOptions = [
  { value: "all", label: "全部类型" },
  { value: "token", label: "GPT账号" },
  { value: "dreamina", label: "即梦账号" },
];

const actionOptions = [
  { value: "all", label: "全部动作" },
  { value: "import", label: "导入" },
  { value: "check", label: "检查" },
  { value: "refresh", label: "刷新" },
  { value: "enable", label: "启用" },
  { value: "disable", label: "禁用" },
  { value: "delete", label: "删除" },
];

const stateOptions = [
  { value: "all", label: "全部状态" },
  { value: "queued", label: "排队中" },
  { value: "running", label: "执行中" },
  { value: "succeeded", label: "成功" },
  { value: "partially_succeeded", label: "部分成功" },
  { value: "failed", label: "失败" },
  { value: "cancelled", label: "已取消" },
];

export type JobFilterKey = "search" | "target_kind" | "action" | "state";

interface JobFiltersProps {
  searchInput: string;
  targetKind: string;
  action: string;
  state: string;
  updateParam: (key: JobFilterKey, value: string) => void;
  resetFilters?: () => void;
}

export function JobFilters({ searchInput, targetKind, action, state, updateParam, resetFilters }: JobFiltersProps) {
  return (
    <div className="flex min-h-14 flex-wrap items-center gap-3 border-b border-app-border p-3">
      <Input
        aria-label="搜索任务记录"
        name="job-search"
        autoComplete="off"
        spellCheck={false}
        className="max-w-sm"
        placeholder="搜索任务 ID 或目标账号…"
        value={searchInput}
        onChange={(event) => updateParam("search", event.target.value)}
      />
      <Select
        ariaLabel="目标类型筛选"
        value={targetKind}
        onValueChange={(value) => updateParam("target_kind", value)}
        options={targetKindOptions}
      />
      <Select
        ariaLabel="任务动作筛选"
        value={action}
        onValueChange={(value) => updateParam("action", value)}
        options={actionOptions}
      />
      <Select
        ariaLabel="任务状态筛选"
        value={state}
        onValueChange={(value) => updateParam("state", value)}
        options={stateOptions}
      />
      {resetFilters && (
        <Button size="sm" className="h-8" onClick={resetFilters}>
          重置
        </Button>
      )}
    </div>
  );
}
