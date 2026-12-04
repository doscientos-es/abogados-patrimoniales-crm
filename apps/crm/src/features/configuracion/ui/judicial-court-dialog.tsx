import { useEffect, useState } from "react";
import { toast } from "sonner";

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
import type { CourtInput, CourtOption } from "@/features/configuracion/application/judicial-courts";
import { useGuardarJuzgado } from "@/features/configuracion/infrastructure/judicial-courts";

const empty: CourtInput = {
  codigo: "",
  nombre: "",
  nombreAnterior: "",
  territorio: "",
  partido: "",
};

/** Alta manual o edición de un órgano. El código oficial de un órgano importado no se cambia. */
export function JudicialCourtDialog({
  firmId,
  open,
  editing,
  territories,
  onClose,
}: {
  firmId: string;
  open: boolean;
  editing: CourtOption | null;
  territories: string[];
  onClose: () => void;
}) {
  const save = useGuardarJuzgado(firmId);
  const [values, setValues] = useState<CourtInput>(empty);
  useEffect(() => {
    if (!open) return;
    setValues(
      editing
        ? {
            codigo: editing.codigo ?? "",
            nombre: editing.nombre,
            nombreAnterior: editing.nombreAnterior,
            territorio: editing.territorio,
            partido: editing.partido,
          }
        : empty,
    );
  }, [open, editing]);

  const set = (key: keyof CourtInput) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setValues((current) => ({ ...current, [key]: event.target.value }));
  const submit = async () => {
    try {
      await save.mutateAsync({ id: editing?.id ?? null, valores: values });
      toast.success("Órgano guardado.");
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo guardar el órgano.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Editar órgano" : "Añadir órgano"}</DialogTitle>
          <DialogDescription>
            Para órganos fuera de Euskadi, Audiencia Provincial, TSJ o Supremo. El código oficial es
            opcional y no se inventa.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="court-name">Denominación</Label>
            <Input id="court-name" value={values.nombre} maxLength={300} onChange={set("nombre")} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="court-previous">Denominación anterior</Label>
            <Input
              id="court-previous"
              value={values.nombreAnterior}
              maxLength={300}
              onChange={set("nombreAnterior")}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="court-code">Código oficial</Label>
              <Input
                id="court-code"
                inputMode="numeric"
                value={values.codigo}
                disabled={editing?.origen === "justizia"}
                onChange={set("codigo")}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="court-territory">Territorio</Label>
              <Input
                id="court-territory"
                list="court-territories"
                value={values.territorio}
                onChange={set("territorio")}
              />
              <datalist id="court-territories">
                {territories.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="court-district">Partido judicial</Label>
              <Input id="court-district" value={values.partido} onChange={set("partido")} />
            </div>
          </div>
        </div>
        <DialogFooter className="border-t-0">
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={save.isPending} onClick={() => void submit()}>
            Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
