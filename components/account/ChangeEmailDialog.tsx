"use client";

import { useState } from "react";
import { Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ChangeEmailForm } from "./ChangeEmailForm";

export function ChangeEmailDialog() {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="default">
          <Mail className="mr-2 h-4 w-4" />
          Change email
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change login email</DialogTitle>
        </DialogHeader>
        <ChangeEmailForm onSuccess={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
