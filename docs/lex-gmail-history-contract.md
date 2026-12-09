# Persistencia del historial de Gmail

La migración `20261209161000_lex_gmail_message_links.sql` requiere
`20261209154500_personal_gmail_connections.sql` (conexiones OAuth personales).
No sincroniza ni activa Gmail por sí sola. No se aplica a Sandbox.

## Contrato de integración

- La Edge Function autentica al usuario y deriva `target_firm` de su sesión.
  Obtiene `connection_tag` de la conexión activa y lee el mensaje concreto de
  ese buzón. Nunca acepta del cliente el ID de usuario, la dirección del
  mensaje, la fecha, la marca de conexión ni el origen automático/manual. El
  ID de mensaje que el cliente indique es solo un selector que Gmail debe
  resolver para el buzón verificado; no es prueba de existencia ni de acceso.
- `lex_gmail_write_link` es exclusiva de `service_role`. Acepta
  `target_firm`, `target_user`, `connection_tag`, `provider_message_id`,
  `message_direction` (`received` o `sent`), `message_occurred_at`
  (fecha interna de Gmail), `target_kind` (`case`, `lead` o `contact`),
  `target_id`, `link_source` (`manual` o `automatic`) y
  `expected_link_id` (opcional). Reintentar el mismo enlace no sobrescribe
  datos. Para moverlo hay que indicar el ID activo esperado. Para quitarlo se
  conserva dicho ID esperado y se pasan tipo y destino nulos; devuelve nulo.
  Una nueva sincronización no deshace un desvínculo manual.
- Una coincidencia dudosa, oculta, múltiple o sin consentimiento no llega a
  esta escritura; un conflicto se presenta sin revelar la ficha anterior. El
  guardado de adjuntos requiere su propia confirmación y permisos de archivos.
- `lex_gmail_list_links` se ejecuta con el JWT de la persona (no con una
  clave de servicio). Recibe `target_firm`, `target_kind`, `target_id`
  y, opcionalmente, `max_rows` (1–100, 50 por defecto). Devuelve
  `id`, `direction`, `occurred_at`, `linked_at` y `source`.
  Un expediente no accesible no devuelve historial. No se devuelve identidad
  del buzón, enlaces a Gmail, asunto, texto, cabeceras ni adjuntos.
- No se almacenan IDs de Gmail en claro: solo resúmenes para evitar duplicados.
  El historial confirmado permanece al desconectar; una nueva asociación se
  revalida contra la conexión actual y los permisos de la ficha. Las filas
  cerradas se mantienen para auditoría y no se leen desde el navegador.
  No se registra ningún evento de Gmail en el portal ni se expone al MCP.

## Verificación

Ejecutar `supabase/tests/lex_gmail_message_links_regression.sql` en la base
local de desarrollo una vez aplicadas ambas migraciones. Todas las filas de
prueba son ficticias y se revierten al finalizar.
