import { useEffect, useLayoutEffect, useState, type FormEvent } from "react";
import { Button, Dialog, Field, Input, Select, Textarea } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { createLatestRequest } from "@/lib/latest-request";
import { useToast } from "@/providers/toast-provider";
import { createDreaminaAccount, updateDreaminaAccount } from "../api";
import type { DreaminaEditView, DreaminaFormValues } from "../types";

const emptyForm: DreaminaFormValues = { email: "", password: "", session_id: "", status: "enabled", note: "" };
const statusOptions = [
  { value: "enabled", label: "启用" },
  { value: "disabled", label: "禁用" },
];

export function DreaminaFormDialog({
  open,
  editing,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  editing: DreaminaEditView | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void> | void;
}) {
  const [form, setForm] = useState<DreaminaFormValues>({ ...emptyForm });
  const [saving, setSaving] = useState(false);
  const [saveRequest] = useState(createLatestRequest);
  const { notify } = useToast();

  useLayoutEffect(() => saveRequest.abort, [saveRequest]);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setForm({ email: editing.email, password: editing.password, session_id: editing.session_id, status: editing.status, note: editing.note });
    } else {
      setForm({ ...emptyForm });
    }
  }, [open, editing]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    await saveRequest.run(
      () => editing ? updateDreaminaAccount(editing.id, form) : createDreaminaAccount(form),
      async () => {
        onOpenChange(false);
        notify(editing ? "即梦账号已更新" : "即梦账号已创建");
        await onSaved();
      },
      (error) => notify("保存失败", errorMessage(error), "danger"),
      () => setSaving(false),
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={editing ? "编辑即梦账号" : "新增即梦账号"} description="密码和 Session ID 在列表中仍以遮罩显示">
      <form className="grid gap-3" onSubmit={submit}>
        <Field label="邮箱">
          <Input name="email" autoComplete="off" spellCheck={false} type="email" required placeholder="例如：name@example.com（必填）" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
        </Field>
        <Field label="密码">
          <Input name="account-password" autoComplete="off" type={editing ? "text" : "password"} required={!editing} placeholder={editing ? "留空则保留原密码" : "请输入即梦账号登录密码（必填）"} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />
        </Field>
        <Field label="Session ID">
          <Textarea name="session-id" autoComplete="off" placeholder={editing ? "留空则保留原 Session ID" : "请粘贴账号的 Session ID（可选）"} value={form.session_id} onChange={(event) => setForm({ ...form, session_id: event.target.value })} />
        </Field>
        <Field label="状态">
          <Select ariaLabel="即梦账号状态" value={form.status} onValueChange={(value) => setForm({ ...form, status: value as "enabled" | "disabled" })} options={statusOptions} />
        </Field>
        <Field label="备注">
          <Textarea name="note" autoComplete="off" placeholder="请输入用途、来源等备注信息（可选）" value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={() => onOpenChange(false)}>取消</Button>
          <Button type="submit" variant="primary" disabled={saving}>{saving ? "保存中…" : "保存"}</Button>
        </div>
      </form>
    </Dialog>
  );
}
