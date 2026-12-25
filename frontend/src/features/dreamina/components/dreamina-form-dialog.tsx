import { useState, type FormEvent } from "react";
import { Button, Dialog, Field, Input, Select, Textarea } from "@/components/ui";
import type { AccountEditor } from "@/hooks/use-account-editor";
import { createDreaminaAccount, updateDreaminaAccount } from "../api";
import type { DreaminaEditView, DreaminaFormValues } from "../types";

const emptyForm: DreaminaFormValues = { email: "", password: "", session_id: "", status: "enabled", note: "" };
const statusOptions = [
  { value: "enabled", label: "启用" },
  { value: "disabled", label: "禁用" },
];

export function DreaminaFormDialog({ editor }: { editor: AccountEditor<DreaminaEditView> }) {
  const { editing, saving, close } = editor;
  const [form, setForm] = useState<DreaminaFormValues>(() => editing ? {
    email: editing.email,
    password: editing.password,
    session_id: editing.session_id,
    status: editing.status,
    note: editing.note,
  } : emptyForm);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    void editor.save(
      () => editing ? updateDreaminaAccount(editing, form) : createDreaminaAccount(form),
      editing ? "即梦账号已更新" : "即梦账号已创建",
    );
  };

  return (
    <Dialog
      open
      pending={saving}
      onOpenChange={(open) => { if (!open) close(); }}
      title={editing ? "编辑即梦账号" : "新增即梦账号"}
      description="密码和 Session ID 在列表中仍以遮罩显示"
    >
      <form className="grid gap-3" onSubmit={submit}>
        {editor.conflict ? (
          <p role="alert" className="text-sm text-app-danger">
            凭据已更新，本次修改未保存。请复制要保留的内容，再重新打开编辑窗口加载最新凭据。
          </p>
        ) : null}
        <fieldset className="contents" disabled={saving}>
          <Field label="邮箱">
            <Input name="email" autoComplete="off" spellCheck={false} type="email" required placeholder="例如：name@example.com（必填）" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
          </Field>
          <Field label="密码">
            <Input name="account-password" autoComplete="off" type={editing ? "text" : "password"} required={!editing} placeholder={editing ? "留空则保留原密码" : "请输入即梦账号登录密码（必填）"} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />
          </Field>
          <Field label="Session ID">
            <Textarea name="session-id" autoComplete="off" placeholder={editing ? "清空后保存可移除已保存的 Session ID" : "请粘贴账号的 Session ID（可选）"} value={form.session_id} onChange={(event) => setForm({ ...form, session_id: event.target.value })} />
          </Field>
          <Field label="状态">
            <Select ariaLabel="即梦账号状态" value={form.status} onValueChange={(value) => setForm({ ...form, status: value as "enabled" | "disabled" })} options={statusOptions} />
          </Field>
          <Field label="备注">
            <Textarea name="note" autoComplete="off" placeholder="请输入用途、来源等备注信息（可选）" value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} />
          </Field>
        </fieldset>
        <div className="flex justify-end gap-2">
          <Button type="button" disabled={saving} onClick={close}>取消</Button>
          <Button type="submit" variant="primary" disabled={saving}>{saving ? "保存中…" : "保存"}</Button>
        </div>
      </form>
    </Dialog>
  );
}
