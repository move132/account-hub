import { useState, type FormEvent } from "react";
import { Button, Dialog, Field, Input, Select, Textarea } from "@/components/ui";
import type { AccountEditor } from "@/hooks/use-account-editor";
import { createToken, updateToken } from "../api";
import type { TokenEditView, TokenFormValues } from "../types";

const emptyForm: TokenFormValues = {
  name: "",
  email: "",
  access_token: "",
  session_token: "",
  status: "enabled",
  note: "",
};

const statusOptions = [
  { value: "enabled", label: "启用" },
  { value: "disabled", label: "禁用" },
];

export function TokenFormDialog({ editor }: { editor: AccountEditor<TokenEditView> }) {
  const { editing, saving, close } = editor;
  const [form, setForm] = useState<TokenFormValues>(() => editing ? {
    name: editing.name,
    email: editing.email,
    access_token: editing.access_token,
    session_token: editing.session_token,
    status: editing.status,
    note: editing.note,
  } : emptyForm);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    void editor.save(
      () => editing ? updateToken(editing, form) : createToken(form),
      editing ? "GPT账号已更新" : "GPT账号已创建",
    );
  };

  return (
    <Dialog
      open
      pending={saving}
      onOpenChange={(open) => { if (!open) close(); }}
      title={editing ? "编辑 GPT账号" : "新增 GPT账号"}
      description="凭据在列表中仍以遮罩显示"
    >
      <form className="grid gap-3" onSubmit={submit}>
        {editor.conflict ? (
          <p role="alert" className="text-sm text-app-danger">
            凭据已更新，本次修改未保存。请复制要保留的内容，再重新打开编辑窗口加载最新凭据。
          </p>
        ) : null}
        <fieldset className="contents" disabled={saving}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="名称">
              <Input
                name="name"
                autoComplete="off"
                placeholder="请输入账号名称（可选）"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            </Field>
            <Field label="邮箱">
              <Input
                name="email"
                autoComplete="off"
                spellCheck={false}
                type="email"
                placeholder="例如：name@example.com（可选）"
                value={form.email}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
              />
            </Field>
          </div>
          <Field label="Access Token">
            <Textarea
              name="access-token"
              autoComplete="off"
              required={!editing}
              placeholder={editing ? "留空则保留原 Access Token" : "请粘贴完整的 Access Token（必填）"}
              value={form.access_token}
              onChange={(event) => setForm({ ...form, access_token: event.target.value })}
            />
          </Field>
          <Field label="Session Token">
            <Textarea
              name="session-token"
              autoComplete="off"
              placeholder={editing ? "清空后保存可移除已保存的 Session Token" : "请粘贴 Session Token（可选，用于刷新 Access Token）"}
              value={form.session_token}
              onChange={(event) => setForm({ ...form, session_token: event.target.value })}
            />
          </Field>
          <Field label="状态">
            <Select
              ariaLabel="GPT账号状态"
              value={form.status}
              onValueChange={(value) => setForm({ ...form, status: value as "enabled" | "disabled" })}
              options={statusOptions}
            />
          </Field>
          <Field label="标注">
            <Textarea
              name="note"
              autoComplete="off"
              placeholder="请输入用途、来源等标注信息（可选）"
              value={form.note}
              onChange={(event) => setForm({ ...form, note: event.target.value })}
            />
          </Field>
        </fieldset>
        <div className="flex justify-end gap-2">
          <Button type="button" disabled={saving} onClick={close}>
            取消
          </Button>
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? "保存中…" : "保存"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
