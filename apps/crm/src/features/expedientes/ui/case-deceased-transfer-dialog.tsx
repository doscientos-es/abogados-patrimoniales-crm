import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Revisa nombre y fecha antes de pasar un vínculo «Causante» heredado a Datos del expediente. */
export function CaseDeceasedTransferDialog({
  name,
  open,
  pending,
  blockedReason,
  onCancel,
  onConfirm,
}: {
  name: string;
  open: boolean;
  pending: boolean;
  /** Si ya hay otro causante, no se sobrescribe: se pide revisión. */
  blockedReason: string | null;
  onCancel: () => void;
  onConfirm: (date: string | null) => void;
}) {
  const [date, setDate] = useState("");
  useEffect(() => {
    if (open) setDate("");
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Trasladar a Datos del expediente</DialogTitle>
          <DialogDescription>
            {name} pasará a ser el causante del expediente. El vínculo anterior se retira de
            Intervinientes y su historial se conserva.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="deceased-transfer-date">Fecha de fallecimiento</Label>
          <Input
            id="deceased-transfer-date"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
          <p className="text-muted-foreground text-xs">Puedes dejarla vacía si no se conoce.</p>
        </div>
        {blockedReason ? (
          <p role="alert" className="text-destructive text-sm">
            {blockedReason}
          </p>
        ) : null}
        <DialogFooter className="border-t-0">
          <Button variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
          <Button
            disabled={pending || Boolean(blockedReason)}
            onClick={() => onConfirm(date || null)}
          >
            Trasladar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
