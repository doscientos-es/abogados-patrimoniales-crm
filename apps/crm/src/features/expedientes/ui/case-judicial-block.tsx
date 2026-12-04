import { Pencil, Plus, Star, X } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { courtLabel, type CourtOption } from "@/features/configuracion/application/judicial-courts";
import {
  sortInstances,
  type GuardarInstanciaInput,
  type InstanciaJudicial,
} from "@/features/expedientes/application/judicial-instances";

import { CaseJudicialInstanceDialog } from "./case-judicial-instance-dialog";
import { IconAction } from "./case-participants-groups";

/** Instancias judiciales del expediente. Solo se monta en expedientes de naturaleza Judicial. */
export function CaseJudicialBlock({
  expedienteId,
  instancias,
  juzgados,
  pending,
  onSave,
  onRemove,
}: {
  expedienteId: string;
  instancias: InstanciaJudicial[];
  juzgados: CourtOption[];
  pending: boolean;
  onSave: (input: GuardarInstanciaInput) => Promise<unknown>;
  onRemove: (input: {
    expedienteId: string;
    instanciaId: string;
    reemplazoId: string | null;
  }) => Promise<unknown>;
}) {
  const [dialog, setDialog] = useState<{ editing: InstanciaJudicial | null } | null>(null);
  const [removing, setRemoving] = useState<InstanciaJudicial | null>(null);
  const [replacement, setReplacement] = useState("");
  const sorted = useMemo(() => sortInstances(instancias), [instancias]);
  const courtsById = useMemo(() => new Map(juzgados.map((c) => [c.id, c])), [juzgados]);
  const others = removing ? sorted.filter((i) => i.id !== removing.id) : [];
  const needsReplacement = Boolean(removing?.vigente && others.length);

  const run = async (action: () => Promise<unknown>, success: string) => {
    try {
      await action();
      toast.success(success);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo completar la acción.");
    }
  };
  const confirmRemove = async () => {
    if (!removing) return;
    await run(
      () =>
        onRemove({
          expedienteId,
          instanciaId: removing.id,
          reemplazoId: needsReplacement ? replacement : null,
        }),
      "Instancia retirada. Se conserva en el histórico.",
    );
    setRemoving(null);
    setReplacement("");
  };

  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">
          Instancias judiciales
          <span className="text-muted-foreground ml-2 text-sm font-normal">{sorted.length}</span>
        </h2>
        <Button size="sm" onClick={() => setDialog({ editing: null })}>
          <Plus className="size-4" /> Añadir instancia
        </Button>
      </div>
      {sorted.length ? (
        <ul className="divide-y rounded-lg border">
          {sorted.map((instance) => {
            const court = instance.juzgadoId ? courtsById.get(instance.juzgadoId) : undefined;
            const detail = [
              instance.referenciaProcedimiento,
              instance.nig ? `NIG ${instance.nig}` : "",
            ].filter(Boolean);
            return (
              <li
                key={instance.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <div className="min-w-0 text-sm">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{instance.fase}</span>
                    {instance.vigente ? <Badge variant="secondary">Actual</Badge> : null}
                  </p>
                  <p className="text-muted-foreground break-words">{courtLabel(court)}</p>
                  {detail.length ? (
                    <p className="text-muted-foreground text-xs">{detail.join(" · ")}</p>
                  ) : null}
                </div>
                <div className="flex items-center gap-0.5">
                  {!instance.vigente ? (
                    <IconAction
                      label="Marcar como actual"
                      disabled={pending}
                      onClick={() =>
                        void run(
                          () =>
                            onSave({
                              expedienteId,
                              instanciaId: instance.id,
                              juzgadoId: instance.juzgadoId,
                              fase: instance.fase,
                              referenciaProcedimiento: instance.referenciaProcedimiento,
                              nig: instance.nig,
                              hacerVigente: true,
                            }),
                          "Instancia actual actualizada.",
                        )
                      }
                    >
                      <Star className="size-4" />
                    </IconAction>
                  ) : null}
                  <IconAction
                    label="Editar instancia"
                    onClick={() => setDialog({ editing: instance })}
                  >
                    <Pencil className="size-4" />
                  </IconAction>
                  <IconAction label="Quitar instancia" onClick={() => setRemoving(instance)}>
                    <X className="size-4" />
                  </IconAction>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground rounded-lg border px-4 py-6 text-center text-sm">
          Sin instancias. Añade la primera para indicar fase y órgano.
        </p>
      )}

      <CaseJudicialInstanceDialog
        open={dialog !== null}
        editing={dialog?.editing ?? null}
        courts={juzgados}
        hasCurrent={sorted.some((i) => i.vigente)}
        pending={pending}
        onClose={() => setDialog(null)}
        onSubmit={async (values) => {
          await onSave({ expedienteId, instanciaId: dialog?.editing?.id ?? null, ...values });
          toast.success("Instancia guardada.");
        }}
      />

      {removing ? (
        <div
          role="alertdialog"
          aria-label="Quitar instancia"
          className="bg-card grid gap-2 rounded-lg border p-3 text-sm"
        >
          <p className="font-medium">¿Quitar la instancia «{removing.fase}»?</p>
          {needsReplacement ? (
            <label className="grid gap-1">
              <span>Es la actual. Elige cuál pasa a ser la actual:</span>
              <select
                className="border-input bg-background h-9 rounded-md border px-3"
                value={replacement}
                onChange={(e) => setReplacement(e.target.value)}
              >
                <option value="">Selecciona…</option>
                {others.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.fase}
                    {i.referenciaProcedimiento ? ` · ${i.referenciaProcedimiento}` : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : !others.length ? (
            <p className="text-muted-foreground">Es la última instancia del expediente.</p>
          ) : null}
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setRemoving(null)}>
              Cancelar
            </Button>
            <Button
              size="sm"
              disabled={pending || (needsReplacement && !replacement)}
              onClick={() => void confirmRemove()}
            >
              Quitar
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
