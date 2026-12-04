import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { euros, type CopiaVersion } from "@/features/crm/application/quote-editor";
import { documentoHtml, imprimir } from "@/features/crm/ui/quote-document";
import {
  confirmarAceptacionOnline,
  solicitarCodigoAceptacion,
  verEnlaceAceptacion,
  type EstadoEnlaceAceptacion,
} from "@/lib/quote-acceptance.functions";

export const Route = createFileRoute("/aceptar/$token")({
  head: () => ({
    meta: [
      { title: "Aceptación de presupuesto — LEX" },
      { name: "description", content: "Consulta y acepta el presupuesto enviado por el despacho." },
      { name: "robots", content: "noindex, nofollow, noarchive" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: AceptarPresupuestoPage,
});

const MENSAJES: Record<string, string> = {
  invalid: "Este enlace no es válido. Pide al despacho un enlace nuevo.",
  expired: "Este enlace ha caducado. Pide al despacho un enlace nuevo.",
  revoked: "Este enlace ya no está activo. Pide al despacho un enlace nuevo.",
  superseded:
    "Este presupuesto ha sido sustituido o ya no está pendiente de aceptación. Contacta con el despacho.",
  unavailable:
    "No podemos mostrar el presupuesto ahora. Inténtalo más tarde o contacta con el despacho.",
  email_unavailable:
    "Este enlace no permite verificar el correo. Pide al despacho un enlace nuevo.",
  rate_limited:
    "Has solicitado demasiados códigos o acabas de pedir uno. Espera antes de intentarlo de nuevo.",
  code_invalid: "El código no es correcto. Compruébalo e inténtalo de nuevo.",
  code_expired: "El código ha caducado o has agotado los intentos. Solicita uno nuevo.",
};

export function AceptarPresupuestoPage() {
  const { token } = Route.useParams();
  const readLink = useServerFn(verEnlaceAceptacion);
  const accept = useServerFn(confirmarAceptacionOnline);
  const requestCode = useServerFn(solicitarCodigoAceptacion);
  const [state, setState] = useState<EstadoEnlaceAceptacion | null>(null);
  const [name, setName] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void readLink({ data: { token } }).then(setState, () => setState({ status: "unavailable" }));
  }, [readLink, token]);

  const snapshot: CopiaVersion | undefined = state?.snapshot;
  const client = { nombre: state?.clientName ?? "", email: "" };
  const firm = state?.firmName || "LEX";

  const submit = async () => {
    if (pending) return;
    setError("");
    setPending(true);
    try {
      const result = await accept({
        data: { token, nombre: name.trim(), acepto: true, codigo: code },
      });
      if (result.status === "accepted") setState(await readLink({ data: { token } }));
      else setError(MENSAJES[result.status] ?? "No se pudo registrar la aceptación.");
    } catch {
      setError("Comprueba el nombre, el código y la casilla de aceptación e inténtalo de nuevo.");
    } finally {
      setPending(false);
    }
  };

  const sendCode = async () => {
    if (pending) return;
    setError("");
    setCodeSent(false);
    setPending(true);
    try {
      const result = await requestCode({ data: { token } });
      if (result.status === "sent") {
        setCode("");
        setCodeSent(true);
      } else if (result.status === "accepted") setState(await readLink({ data: { token } }));
      else if (result.status === "unavailable")
        setError("No se pudo enviar el código. Inténtalo más tarde o contacta con el despacho.");
      else setError(MENSAJES[result.status] ?? "No se pudo enviar el código.");
    } catch {
      setError("No se pudo enviar el código. Inténtalo más tarde o contacta con el despacho.");
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="bg-muted/30 min-h-screen px-4 py-8">
      <div className="mx-auto max-w-3xl space-y-4">
        <h1 className="text-xl font-semibold">
          Presupuesto {state?.reference ? `${state.reference} · versión ${state.version}` : ""}
        </h1>
        {!state ? (
          <output aria-live="polite" className="text-muted-foreground block text-sm">
            Cargando…
          </output>
        ) : null}
        {state && !["valid", "accepted"].includes(state.status) ? (
          <p role="alert" className="bg-card rounded-md border p-4 text-sm">
            {MENSAJES[state.status] ?? "Este enlace no está disponible."}
          </p>
        ) : null}
        {snapshot && (state?.status === "valid" || state?.status === "accepted") ? (
          <>
            <div className="bg-card flex flex-wrap items-center justify-between gap-2 rounded-md border p-4">
              <span className="text-sm">
                Total:{" "}
                <strong className="text-lg">
                  {state.totalCents == null ? "—" : euros(state.totalCents)}
                </strong>
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => imprimir(snapshot, client, firm, state.issuer)}
              >
                Descargar PDF
              </Button>
            </div>
            <div
              className="overflow-x-auto rounded-md border bg-white p-4 text-black"
              dangerouslySetInnerHTML={{
                __html: documentoHtml(snapshot, client, firm, false, state.issuer),
              }}
            />
            {state.status === "accepted" ? (
              <output aria-live="polite" className="bg-card block rounded-md border p-4 text-sm">
                Presupuesto aceptado{state.acceptorName ? ` por ${state.acceptorName}` : ""}
                {state.acceptedAt
                  ? ` el ${new Date(state.acceptedAt).toLocaleString("es-ES")}`
                  : ""}
                . El despacho se pondrá en contacto contigo.
              </output>
            ) : (
              <div className="bg-card space-y-3 rounded-md border p-4">
                <div className="space-y-1">
                  <Label htmlFor="acceptor-name">Nombre y apellidos de quien acepta</Label>
                  <Input
                    id="acceptor-name"
                    value={name}
                    maxLength={160}
                    autoComplete="name"
                    onChange={(event) => setName(event.target.value)}
                  />
                </div>
                <p className="text-sm">
                  Solicita un código al correo registrado para el envío del presupuesto.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => void sendCode()}
                >
                  {codeSent ? "Solicitar otro código" : "Enviar código"}
                </Button>
                {codeSent ? (
                  <output className="block text-sm">
                    Código solicitado. Revisa tu correo; caduca en 10 minutos.
                  </output>
                ) : null}
                <div className="space-y-1">
                  <Label htmlFor="acceptance-code">Código de verificación</Label>
                  <Input
                    id="acceptance-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChange={(event) =>
                      setCode(event.target.value.replace(/[^0-9]/g, "").slice(0, 6))
                    }
                  />
                </div>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={confirmed}
                    onChange={(event) => setConfirmed(event.target.checked)}
                  />
                  He leído y acepto el presupuesto y las condiciones del encargo.
                </label>
                {error ? (
                  <p role="alert" className="text-destructive text-sm">
                    {error}
                  </p>
                ) : null}
                <Button
                  className="w-full"
                  size="lg"
                  disabled={!confirmed || name.trim().length < 2 || code.length !== 6 || pending}
                  onClick={() => void submit()}
                >
                  {pending ? "Confirmando…" : "Confirmar aceptación"}
                </Button>
                <p className="text-muted-foreground text-xs">
                  Se registrarán fecha, hora, nombre, esta versión y la verificación del correo. El
                  código acredita acceso al buzón, no la identidad. No es una firma electrónica
                  cualificada.
                </p>
              </div>
            )}
          </>
        ) : null}
      </div>
    </main>
  );
}
