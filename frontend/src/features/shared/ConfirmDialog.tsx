import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { QuickExit } from "../vault/PrivacyControls";

export interface ConfirmRequest {
  title: string;
  description: string;
  /** Text of the button that carries out the action. Say what will happen, e.g. "Delete report". */
  confirmLabel?: string;
  onConfirm: () => void;
}

/**
 * A modal confirmation for actions that remove, share or send something. Cancel has focus first, so pressing
 * Enter by accident keeps things as they are, and Escape also cancels. Its text is translated like the rest of
 * the page, unlike the browser's own confirm box.
 */
export function ConfirmDialog({ title, description, confirmLabel = "Confirm", danger = true, onCancel, onConfirm }:
  Omit<ConfirmRequest, "onConfirm"> & { danger?: boolean; onCancel: () => void; onConfirm: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);
  return <dialog ref={dialog} className="panel phase-panel vault-dialog confirm-dialog" aria-label={title}
    onCancel={(event) => { event.preventDefault(); onCancel(); }}>
    <h2>{title}</h2><p>{description}</p>
    <div className="vault-row">
      <button className="soft-button" autoFocus onClick={onCancel}>Cancel</button>
      <button className={danger ? "button danger" : "button"} onClick={onConfirm}>{confirmLabel}</button>
      <QuickExit />
    </div>
  </dialog>;
}

/** Returns the dialog to render (or null) and a function that asks for confirmation. */
export function useConfirm(): [ReactNode, (request: ConfirmRequest) => void] {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const element = request && <ConfirmDialog title={request.title} description={request.description}
    confirmLabel={request.confirmLabel} onCancel={() => setRequest(null)}
    onConfirm={() => { setRequest(null); request.onConfirm(); }} />;
  return [element, setRequest];
}
