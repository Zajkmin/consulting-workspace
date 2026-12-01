type MutationResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string; errorId: string; data?: T };

export async function settleWorkspaceSave<T>(
  work: Promise<MutationResult<T>>,
  success: string,
  apply: (data: T) => void,
  notify: (message: string, kind: "success" | "error") => void,
): Promise<boolean> {
  try {
    const result = await work;
    if (result.ok) {
      apply(result.data);
      notify(success, "success");
      return true;
    }
    if (result.data !== undefined) apply(result.data);
    notify(`${result.message} Código: ${result.errorId}`, "error");
  } catch {
    notify("No se pudo confirmar el guardado. Verificá el estado antes de reintentar.", "error");
  }
  return false;
}

export async function runConfirmedSave(
  pending: { current: boolean },
  operation: () => boolean | void | Promise<boolean | void>,
  showPending: (value: boolean) => void,
  onSuccess: () => void,
): Promise<void> {
  if (pending.current) return;
  pending.current = true;
  showPending(true);
  try {
    if (await operation() !== false) onSuccess();
  } finally {
    pending.current = false;
    showPending(false);
  }
}

export function dismissWhenIdle(pending: { current: boolean }, onClose: () => void): void {
  if (!pending.current) onClose();
}
