"use client";

import { useRef, type FormEventHandler, type ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";

type Props = {
  title: ReactNode;
  description: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
  returnFocus?: HTMLElement;
  onClose: () => void;
  onSubmit?: FormEventHandler<HTMLFormElement>;
};

// Mounted on demand. The trigger lives outside the lazy dialog, so remember
// where keyboard focus should return when the focus trap is removed.
export default function RideDialog({ title, description, children, footer, className, returnFocus, onClose, onSubmit }: Props) {
  const trigger = useRef<HTMLElement | null>(null);
  const contents = <>
    <DialogHeader>
      <DialogTitle>{title}</DialogTitle>
      <DialogDescription>{description}</DialogDescription>
    </DialogHeader>
    {children}
    {footer && <DialogFooter>{footer}</DialogFooter>}
  </>;
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className={className} onOpenAutoFocus={() => {
      trigger.current = returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    }} onCloseAutoFocus={(event) => {
      event.preventDefault();
      trigger.current?.focus();
    }}>
      {onSubmit ? <form className="account-form" onSubmit={onSubmit}>{contents}</form> : contents}
    </DialogContent>
  </Dialog>;
}
