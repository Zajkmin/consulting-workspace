"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ModalSaveContext } from "@/hooks/use-confirmed-save";
import { dismissWhenIdle } from "@/lib/workspace-feedback";

export function Modal({ open, onClose, title, children, describedBy, trapFocus = false }: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  describedBy?: string;
  trapFocus?: boolean;
}) {
  const titleId = useId();
  const section = useRef<HTMLElement>(null);
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismissWhenIdle(pending, onClose);
      if (event.key !== "Tab" || !trapFocus || !section.current) return;

      const dialog = section.current;
      const focusable = [...dialog.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, [tabindex]',
      )].filter(element => element.tabIndex >= 0 && !element.matches(":disabled") && element.getClientRects().length);
      const first = focusable[0];
      const last = focusable.at(-1);
      const active = document.activeElement;

      if (!first) {
        event.preventDefault();
        dialog.focus();
      } else if (
        !active || !focusable.includes(active as HTMLElement) ||
        (event.shiftKey ? active === first : active === last)
      ) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose, trapFocus]);

  if (!open) return null;

  const dismiss = () => dismissWhenIdle(pending, onClose);
  return (
    <div className="overlay modal-overlay" onMouseDown={event => {
      if (event.target === event.currentTarget) dismiss();
    }}>
      <section
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        ref={section}
        tabIndex={trapFocus ? -1 : undefined}
      >
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="close" aria-label="Cerrar" onClick={dismiss} disabled={saving}>×</button>
        </div>
        <ModalSaveContext.Provider value={{ pending, saving, setSaving }}>
          {children}
        </ModalSaveContext.Provider>
      </section>
    </div>
  );
}
