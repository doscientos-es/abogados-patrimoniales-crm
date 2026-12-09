# Contrato del motor de coincidencias de Gmail

El motor puro `supabase/functions/_shared/lex-gmail-matching.ts` únicamente devuelve revisión, una sugerencia permitida o un candidato automático cuando el despacho lo ha habilitado. No lee Gmail, ejecuta consultas, escribe historial ni copia adjuntos. Queda sin efecto hasta que lo conecte un adaptador privado del servidor.

El adaptador tiene que:

1. Verificar identidad, buzón personal conectado, pertenencia activa y despacho. Leer el mensaje con el token de esa conexión, sin confiar en participantes, destino, recencia o preferencias que envíe el navegador.
2. Parsear por completo From y To/Cc con una biblioteca de correo RFC; no usar Reply-To para identificar contactos, ni asumir que el dominio equivale a un participante interno. Marcar los casos incompletos, reenviados/mezclados no clasificables o de hilo mixto. En esta fase los alias de envío, los recibidos sin el buzón conectado en To/Cc y los formatos fuera del subconjunto conservador quedan para revisión.
3. Obtener una visión completa y limitada al despacho de las identidades CRM verificadas y sus asociaciones (incluidas las no autorizadas para el titular). Proyectar como bloqueado todo lo confidencial, archivado, sin permiso o inaccesible por ACL real. Si la consulta falla, es incompleta, está truncada o no garantiza consistencia, no pedir un autovínculo. No devolver al navegador contactos ni candidatos de esta consulta ni facilitar nombres, recuentos, motivos o estados bloqueados. Un selector manual se alimenta únicamente de las consultas ya autorizadas por ficha.
4. Capturar recencia de actuaciones y comunicaciones, no de `updated_at` de la ficha. Antes de persistir, comprobar de nuevo pertenencia, ACL vigente, destino, política del despacho y unicidad en el mismo paso protegido de escritura; la decisión del motor no es una autorización. El historial guarda solo el extracto aprobado; el correo y el acceso al buzón siguen siendo privados. Los adjuntos requieren una confirmación aparte y sus propias comprobaciones.

Por defecto no hay autovínculo. Una única oportunidad abierta solo puede ganar si no existe ninguna asociación a expediente; un contacto suelto nunca se comparte automáticamente. Los primeros pilotos pueden limitarse a sugerencias privadas hasta acordar cobertura y política.

## One-message adapter

`supabase/functions/_shared/lex-gmail-link-suggestion.ts` joins an owner-bound Gmail metadata fetch
and the matcher. It deliberately does not install a client-callable route or an incomplete directory
fallback. [Gmail messages.get](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get)
is called on `users/me` with `format=metadata` and an explicit header allowlist. The chosen message ID
is the only client input needed; a thread ID, email, candidate list or rule sent by the browser must
not be accepted. A body, snippet, subject, attachment, or raw message is never requested or
returned. Bcc header presence vetoes the suggestion; Bcc identities never reach the CRM lookup.
Messages with an ambiguous recipient, inconsistent reply address, unsupported syntax, unavailable
metadata, draft, spam, or trash state remain an ordinary review. The feature treats `SENT` as
outbound only if the authenticated mailbox address is also the From; received mail must have
`INBOX` and the connected address explicitly in To/Cc. Archival is never inferred from Gmail's
metadata. Returned suggestions are always private and never implicitly store or share mail.

To introduce the route:

1. Reuse the Gmail feature's exact-app-origin POST guard and validated bearer. Resolve
   `requireGmailMember` and `getMailboxAccessToken` server-side for the application's configured
   firm, then pass the mailbox email and active member from those results. At response time recheck
   active membership and that the encrypted refresh credential still has the same connection tag.
2. Implement `findDirectory` as one trusted snapshot constrained to that firm, using exact
   normalized CRM emails. Enumerate all active and inactive CRM matches before filtering, through
   the primary contact, linked contacts, linked participants and genuine open opportunities. A
   duplicate or archived contact is not silently discarded. A participant for which trusted CRM
   data is missing stays blocked. Do not rank using `crm_cases.updated_at`.
3. LEX exposes case reads through `crm_can_access_case`: owner/admin or an active member who
   created or is assigned the case. `crm_case_contacts` has a broader membership policy; it is
   useful for discovery but is not evidence that the viewer can see its case. Likewise a bare
   `crm_case_participants` relation is not evidence that its confidentiality can be ignored. Cases
   and opportunities must pass caller-scoped data access with the user's JWT; block closed/archived
   and confidential associations that have no proven permission. Never return the raw candidate
   set, partial counts or ACL reasons. When the snapshot cannot enumerate invisible candidates
   safely, use `coverage: 'incomplete'` and no suggestion, not a visible-only query.
4. `crm_contacts.email` is a staff-entered field, not evidence that an external identity controls
   that address. The opportunity quote acceptance flow has a verified recipient, which may be
   used only when its proof is bound to the same contact and its current exact address. A distinct
   review/verification source is still needed for general contact and participant coverage. An
   apparent address in Gmail controls neither identity proof nor permission.
5. The final callback `isStillPermitted` checks the same firm and caller-scoped target in addition
   to rechecking the mailbox grant. Keep confirmation separate from any later mutation route;
   independently authenticate, authorize, and re-resolve the exact selected message before any
   eventual record write. Do not call the automatic-link mode from this endpoint.
