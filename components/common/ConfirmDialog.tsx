"use client"

import type { ReactNode } from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

type ConfirmDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  /** Body copy, rendered as the dialog's accessible description. */
  description: ReactNode
  /** Extra content under the description (e.g. an inline error). */
  children?: ReactNode
  confirmLabel?: ReactNode
  cancelLabel?: ReactNode
  /** `destructive` (default) renders a solid red confirm button. */
  tone?: "destructive" | "default"
  /** Shows a spinner on confirm and disables both buttons. */
  loading?: boolean
  confirmDisabled?: boolean
  onConfirm: () => void
  /** Optional action on the left side of the footer. */
  footerStart?: ReactNode
  contentClassName?: string
  confirmClassName?: string
}

/**
 * Controlled confirmation dialog: title, description, Cancel + Confirm.
 * The caller owns open/loading state and what happens on confirm.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "destructive",
  loading = false,
  confirmDisabled = false,
  onConfirm,
  footerStart,
  contentClassName,
  confirmClassName,
}: ConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={contentClassName}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogDescription asChild>
          <div className="mt-2 space-y-2">{description}</div>
        </DialogDescription>
        {children}
        <DialogFooter className="mt-4 flex justify-end gap-2">
          {footerStart && <div className="mr-auto">{footerStart}</div>}
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={loading}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={tone === "destructive" ? "destructive" : "default"}
            className={cn(confirmClassName)}
            onClick={onConfirm}
            loading={loading}
            disabled={confirmDisabled}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
