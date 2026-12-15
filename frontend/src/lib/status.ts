export type StatusTone = "neutral" | "success" | "warning" | "danger";

const accountStatusLabels: Record<string, string> = {
  enabled: "启用",
  disabled: "禁用",
};

const checkStateLabels: Record<string, string> = {
  unchecked: "未检查",
  valid: "有效",
  invalid: "无效",
  error: "异常",
};

const resultStatusLabels: Record<string, string> = {
  pending: "等待中",
  queued: "排队中",
  running: "执行中",
  succeeded: "成功",
  partially_succeeded: "部分成功",
  failed: "失败",
  cancelled: "已取消",
};

const operationLabels: Record<string, string> = {
  check: "检查",
  refresh: "刷新",
  credit: "查询积分",
  credit_claim: "领取积分",
  import: "导入",
  enable: "启用",
  disable: "禁用",
  delete: "删除",
};

const operationSuccessLabels: Record<string, string> = {
  check: "检查通过",
  refresh: "刷新成功",
  credit: "积分查询成功",
  credit_claim: "积分领取成功",
};

const auditActionLabels: Record<string, string> = {
  login: "登录",
  login_failed: "登录失败",
  login_rate_limited: "登录限流",
  logout: "退出登录",
  password_change: "修改密码",
  token_create: "创建 GPT账号",
  token_update: "更新 GPT账号",
  token_delete: "删除 GPT账号",
  token_check: "检查 GPT账号",
  token_refresh: "刷新 GPT账号",
  token_import: "导入 GPT账号",
  token_export: "导出 GPT账号",
  token_library_delete: "删除资料库图片",
  token_batch_check: "批量检查 GPT账号",
  token_batch_refresh: "批量刷新 GPT账号",
  token_batch_enable: "批量启用 GPT账号",
  token_batch_disable: "批量禁用 GPT账号",
  token_batch_delete: "批量删除 GPT账号",
  dreamina_create: "创建即梦账号",
  dreamina_update: "更新即梦账号",
  dreamina_delete: "删除即梦账号",
  dreamina_check: "检查即梦账号",
  dreamina_refresh: "刷新即梦账号",
  dreamina_credit: "查询即梦积分",
  dreamina_credit_claim: "领取即梦积分",
  dreamina_import: "导入即梦账号",
  dreamina_export: "导出即梦账号",
  dreamina_batch_check: "批量检查即梦账号",
  dreamina_batch_refresh: "批量刷新即梦账号",
  dreamina_batch_enable: "批量启用即梦账号",
  dreamina_batch_disable: "批量禁用即梦账号",
  dreamina_batch_delete: "批量删除即梦账号",
  job_cancel: "取消任务",
  job_delete: "删除任务",
  job_batch_delete: "批量删除任务",
  history_cleanup: "清理历史日志",
  settings_update: "更新系统设置",
  proxy_test: "测试网络代理",
  wecom_notify_test: "发送企业微信测试通知",
  api_key_create: "新增 API Key",
  api_key_copy: "复制 API Key",
  api_key_delete: "删除 API Key",
};

const targetKindLabels: Record<string, string> = {
  auth: "认证",
  token: "GPT账号",
  dreamina: "即梦账号",
  job: "任务",
  settings: "系统设置",
  api_key: "API Key",
};

export function accountStatusLabel(value: string) {
  return accountStatusLabels[value] || value || "—";
}

export function accountStatusTone(value: string): StatusTone {
  return value === "enabled" ? "success" : "neutral";
}

export function checkStateLabel(value: string) {
  return checkStateLabels[value] || value || "—";
}

export function checkStateTone(value: string): StatusTone {
  if (value === "valid") return "success";
  if (value === "invalid") return "danger";
  if (value === "error") return "warning";
  return "neutral";
}

export function resultStatusLabel(value: string) {
  return resultStatusLabels[value] || value || "—";
}

export function resultStatusTone(value: string): StatusTone {
  if (value === "succeeded") return "success";
  if (value === "failed") return "danger";
  if (value === "partially_succeeded") return "warning";
  return "neutral";
}

export function operationLabel(value: string) {
  return operationLabels[value] || value || "—";
}

export function operationSuccessLabel(value: string) {
  if (operationSuccessLabels[value]) return operationSuccessLabels[value];
  if (operationLabels[value]) return `${operationLabels[value]}成功`;
  return "执行成功";
}

export function auditActionLabel(value: string) {
  return auditActionLabels[value] || value || "—";
}

export function targetKindLabel(value: string) {
  return targetKindLabels[value] || value || "—";
}

function auditActionTargetKind(action: string): string {
  if (action.includes("_batch_") || action.startsWith("job_")) return "job";
  if (action.startsWith("token_")) return "token";
  if (action.startsWith("dreamina_")) return "dreamina";
  if (action.startsWith("api_key_")) return "api_key";
  if (
    action === "history_cleanup" ||
    action === "settings_update" ||
    action === "proxy_test" ||
    action === "wecom_notify_test"
  ) {
    return "settings";
  }
  return "auth";
}

export const auditTargetKindOptions = [
  { value: "all", label: "全部类型" },
  ...Object.entries(targetKindLabels).map(([value, label]) => ({ value, label })),
];

export function getAuditActionOptions(targetKind = "all") {
  const entries = Object.entries(auditActionLabels).filter(
    ([action]) => !targetKind || targetKind === "all" || auditActionTargetKind(action) === targetKind,
  );
  return [
    { value: "all", label: "全部动作" },
    ...entries.map(([value, label]) => ({ value, label })),
  ];
}
