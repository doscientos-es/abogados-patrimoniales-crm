# LEX en ChatGPT: piloto privado de solo lectura

Estado: **desactivado por defecto**, no desplegado ni publicado. El piloto solo ofrece `lex_search_cases`
y `lex_get_case`. Devuelve referencia, estado básico, fecha de actualización e identificador/enlace a LEX.
La búsqueda admite referencias, no texto libre. No incluye títulos, notas, próximos pasos, posición actual,
documentos, Drive, Gmail, contactos, leads ni escrituras.

## Experiencia del despacho

1. Un administrador configura el endpoint HTTPS como servidor MCP privado con OAuth en el espacio de ChatGPT.
2. ChatGPT abre LEX. La persona usa su inicio de sesión habitual, comprueba el despacho y pulsa **Autorizar
   solo lectura** o **Cancelar**. No copia tokens ni comparte contraseñas.
3. ChatGPT renueva las credenciales de 15 minutos sin volver a pedir el acceso. El permiso dura **hasta
   30 días desde que se concede** (no desde la última consulta). Al vencer, vuelve a autorizar en LEX.
4. En LEX, **Configuración → Gestionar conexión con ChatGPT → Desconectar ChatGPT** revoca tanto las
   consultas existentes como las futuras renovaciones. Una nueva conexión sustituye la anterior.
5. Cada consulta respeta el acceso actual de la persona en LEX. Lo consultado puede aparecer en el
   historial de ChatGPT. No usar información real antes de validar autorización y condiciones de datos.

## Configuración en staging, antes de publicar

1. Elegir dos orígenes HTTPS distintos **en el mismo sitio registrable** para la cookie de consentimiento
   (Secure, HttpOnly, SameSite=Lax), por ejemplo `https://staging.lex.example` y
   `https://mcp-staging.lex.example`. Si se aprueba usar los dominios reales, la app actualmente
   redirige el ápice a `https://www.lex.eus`; configurar el origen canónico, nunca comodines.
2. En un Supabase **aislado y sintético**, aplicar las migraciones existentes de LEX MCP y la de
   `lex_chatgpt_oauth_leases`. La tabla privada `lex_mcp.oauth_issuers` queda vacía; la emisión
   es imposible hasta provisionar una fila para el despacho de prueba.
3. Generar un secreto exclusivo de este Worker (32 bytes aleatorios, hexadecimal minúsculo). Guardarlo
   como secreto de Cloudflare `LEX_OAUTH_ISSUER_SECRET`, no como variable pública. Desde una sesión
   autorizada de administración Postgres, insertar en `lex_mcp.oauth_issuers` el `firm_id` sintético y
   **solo el SHA-256 del texto hexadecimal original** (no del buffer decodificado). Pasar el hash al
   script por parámetros, sin escribir el secreto en SQL, logs ni Git. No usar `service_role`.
4. Configurar CRM de staging con `VITE_LEX_MCP_ORIGIN` igual al origen exacto del Worker. Si no se
   configura, no se puede aprobar la conexión. La ruta `/conexion-chatgpt` añade el origen a la política
   de conexión del CRM; la pantalla de gestión usa la sesión habitual y no un token manual.
5. Hacer una copia privada de `apps/mcp/wrangler.oauth.example.jsonc`; asociar KV y rate limiter
   exclusivos. Ajustar `LEX_OAUTH_MCP_ORIGIN`, `LEX_OAUTH_APP_ORIGIN`, `LEX_OAUTH_PILOT_FIRM_ID`,
   `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` y, si conviene, `LEX_OAUTH_CONSENT_DAYS`
   (1 a 30; por defecto, 30). Verificar orígenes y TLS antes de poner `LEX_OAUTH_ENABLED=true`.
   No habilitar preview URLs ni registrar cuerpos, tokens ni URLs de consentimiento.
6. Endpoint para ChatGPT: `<origen del Worker>/mcp`. Comprobar `/.well-known/oauth-authorization-server`
   y `/.well-known/oauth-protected-resource/mcp`. La identificación se limita al documento CIMD
   `https://chatgpt.com/oauth/client.json` y al callback exacto
   `https://chatgpt.com/connector_platform_oauth_redirect`. Si la UI muestra otra variante,
   comprobar la documentación de OpenAI antes de modificar el par.
7. Probar en ChatGPT web con dos usuarios sintéticos: cancelar, reconectar, consulta de un expediente
   asignado, mismo despacho sin asignación, otro despacho, baja de membresía y desconexión.
   Verificar renovación sin intervención tras caducar la primera credencial de 15 minutos.

## Importar en el ChatGPT privado del despacho

La integración se importa por **URL del servidor MCP**, no mediante un token, un archivo que
contenga credenciales ni una publicación en el directorio de ChatGPT. No enviar la URL al
despacho hasta completar la lista de verificación.

- Antes de probar, usar un proyecto de Supabase vacío, con usuarios y expedientes ficticios.
  Las dos URLs HTTPS, CRM y Worker, deben compartir sitio. No apuntar un Worker de prueba a la
  base real ni sustituir el sandbox del cliente. Mantener el Worker apagado mientras se configura.
- Con los recursos de prueba configurados, un administrador comprueba el Worker sin credenciales:
  `node apps/mcp/scripts/verify-chatgpt-import.mjs https://mcp-staging.lex.example/mcp`.
  La comprobación valida los metadatos OAuth, las dos herramientas de lectura y el rechazo de
  ambas sin sesión. No consulta, escribe ni envía expedientes. Un resultado verde no comprueba el login.
- En ChatGPT web, seleccionar el workspace del despacho. Un propietario o administrador usa
  **Plugins → añadir servidor MCP** (o **Workspace settings → Apps → Create** en la interfaz anterior).
  Nombre: **LEX**. URL: **URL exacta validada, terminada en /mcp**. Autenticación: **OAuth**.
  Usar el inicio de sesión de LEX y revisar que el despacho que muestra el consentimiento sea el esperado.
- En una conversación nueva, comprobar que aparecen solo las dos herramientas esperadas.
  Validar estas escenas con cuentas ficticias: ver un expediente propio, no ver otro despacho ni
  asignaciones ajenas, volver a consultar después de 15 minutos sin entrar otra vez y desconectar
  desde LEX. Tras desconectar, una consulta existente tiene que fallar.
- El administrador del despacho distribuye la conexión solo en su workspace y a los usuarios
  que correspondan, después de la validación del piloto. No usar la vía del directorio público.

## Límites de confianza y pausa

OAuth usa PKCE S256, coincidencia exacta de cliente/callback/recurso y consentimiento de navegador de
un solo uso ligado a cookie. La sesión LEX solo se presenta al aprobar, nunca se guarda ni se envía
a ChatGPT. El Worker no conserva JWT, refresh tokens de Supabase ni credenciales de administrador.
El grant cifrado contiene una credencial específica de renovación; los tokens de consulta contienen
otra distinta, de solo lectura. Postgres solo conserva hashes de ambas y comprueba cuenta,
membresía/rol, firma y caducidad; cada expediente pasa por la misma regla de acceso actual de LEX.
Las credenciales del piloto no sirven para el MCP de claves personales.

Cloudflare emite un refresh token nuevo cada vez. Si una petición válida intenta reutilizar una
renovación ya consumida, el candado de base de datos rechaza la repetición incluso ante KV desactualizado
y retira ese permiso. Cuando Cloudflare rechaza un token más antiguo antes del intercambio, la
petición también queda denegada. Si se perdió la respuesta de renovación, puede ser necesario
reconectar; no se recupera mediante un token ya usado. Un cambio de rol o estado de membresía revoca
el permiso y exige autorizar de nuevo. Los bloqueos de cuenta también cortan las lecturas y renovaciones.

Para pausar consultas, volver a `LEX_OAUTH_ENABLED=false`. Para revocar todos los permisos del piloto
e impedir emitir otros, eliminar la fila del emisor del despacho de staging; las credenciales se
eliminan en cascada. Para revocar solo una cuenta, usar la pantalla de LEX o
`crm_mcp_oauth_revoke(firm_id, user_id)` con un administrador de ese despacho. Eliminar o desconectar
solo en ChatGPT no sustituye una revocación en LEX. En las revisiones operativas, purgar los permisos
vencidos del entorno de staging (los hashes asociados se eliminan en cascada).

[Autenticación para plugins de OpenAI](https://developers.openai.com/plugins/build/auth) ·
[Conectar MCP privados en ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) ·
[Cloudflare Workers OAuth Provider](https://github.com/cloudflare/workers-oauth-provider)
