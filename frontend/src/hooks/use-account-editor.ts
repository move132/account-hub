import { useLayoutEffect, useMemo, useState } from "react";
import { ApiError, errorMessage } from "@/lib/api";
import { createLatestRequest } from "@/lib/latest-request";
import { useToast } from "@/providers/toast-provider";

export interface AccountEditor<T> {
  editing: T | null;
  saving: boolean;
  conflict: boolean;
  close: () => void;
  save: (write: () => Promise<unknown>, message: string) => Promise<void>;
}

type FetchEdit<T> = (id: string, signal: AbortSignal) => Promise<T>;
type Notify = ReturnType<typeof useToast>["notify"];

export function createAccountEditor<T>(
  fetchEdit: FetchEdit<T>,
  publish: (editor: AccountEditor<T> | null) => void,
  notify: Notify,
  onSaved: () => void,
) {
  const request = createLatestRequest();
  // Guard callbacks synchronously, even before React renders the disabled controls.
  let saving = false;

  function close() {
    if (saving) return;
    request.abort();
    publish(null);
  }

  function show(editing: T | null) {
    const editor: AccountEditor<T> = {
      editing, close, saving: false, conflict: false,
      save(write, message) {
        if (saving) return Promise.resolve();
        saving = true;
        publish({ ...editor, saving: true });
        return request.run(
          write,
          () => {
            publish(null);
            notify(message);
            onSaved();
          },
          (error) => {
            const conflict = error instanceof ApiError && error.errorCode === "CREDENTIAL_CONFLICT";
            publish({ ...editor, conflict });
            if (!conflict) notify("保存失败", errorMessage(error), "danger");
          },
        ).finally(() => { saving = false; });
      },
    };
    publish(editor);
  }

  function openEdit({ id }: { id: string }) {
    if (saving) return Promise.resolve();
    return request.run(
      (signal) => fetchEdit(id, signal),
      show,
      (error) => notify("加载编辑信息失败", errorMessage(error), "danger"),
    );
  }

  function openCreate() {
    if (saving) return;
    request.abort();
    show(null);
  }

  return { openEdit, openCreate, abort: request.abort };
}

export function useAccountEditor<T>(fetchEdit: FetchEdit<T>, onSaved: () => void) {
  const [editor, setEditor] = useState<AccountEditor<T> | null>(null);
  const { notify } = useToast();
  const actions = useMemo(() => createAccountEditor(fetchEdit, setEditor, notify, onSaved), [fetchEdit, notify, onSaved]);
  useLayoutEffect(() => actions.abort, [actions]);
  return { editor, openEdit: actions.openEdit, openCreate: actions.openCreate };
}
