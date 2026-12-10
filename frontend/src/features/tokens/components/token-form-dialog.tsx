import { useEffect, useLayoutEffect, useState, type FormEvent } from "react";
import { Button, Dialog, Field, Input, Select, Textarea } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { createLatestRequest } from "@/lib/latest-request";
import { useToast } from "@/providers/toast-provider";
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

export function TokenFormDialog({
  open,
  editing,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  editing: TokenEditView | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void> | void;
}) {
  const [form, setForm] = useState<TokenFormValues>({ ...emptyForm });
  const [saving, setSaving] = useState(false);
  const [saveRequest] = useState(createLatestRequest);
  const { notify } = useToast();

  useLayoutEffect(() => saveRequest.abort, [saveRequest]);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setForm({
        name: editing.name,
        email: editing.email,
        access_token: editing.access_token,
        session_token: editing.session_token,
        status: editing.status,
        note: editing.note,
      });
    } else {
      setForm({ ...emptyForm });
    }
  }, [open, editing]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    await saveRequest.run(
      () => editing ? updateToken(editing.id, form) : createToken(form),
      async () => {
        onOpenChange(false);
        notify(editing ? "GPT账号已更新" : "GPT账号已创建");
        await onSaved();
      },
      (error) => notify("保存失败", errorMessage(error), "danger"),
      () => setSaving(false),
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? "编辑 GPT账号" : "新增 GPT账号"}
      description="凭据在列表中仍以遮罩显示"
    >
      <form className="grid gap-3" onSubmit={submit}>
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
            placeholder={editing ? "留空则保留原 Session Token" : "请粘贴 Session Token（可选，用于刷新 Access Token）"}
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
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={() => onOpenChange(false)}>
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
