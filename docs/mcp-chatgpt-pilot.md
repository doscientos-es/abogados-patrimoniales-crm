# LEX en ChatGPT: piloto privado de solo lectura

Estado: implementación preparada, **desactivada por defecto**, no desplegada ni publicada. El piloto solo ofrece `lex_search_cases` y `lex_get_case`. Devuelve únicamente referencia, estado básico reconocido, fecha de actualización e identificador/enlace a LEX. La búsqueda admite referencia de expediente, no texto libre. No incluye títulos, notas, próximos pasos, posición actual, documentos, Drive, Gmail, contactos, leads ni escrituras. No requiere una migración nueva; el entorno piloto debe tener ya instaladas y validadas las migraciones existentes de LEX MCP.

## Experiencia del despacho

1. Un administrador configura el endpoint HTTPS del piloto como servidor MCP personalizado privado en su espacio de ChatGPT, con OAuth. No se publica en el directorio.
2. ChatGPT abre LEX. La persona usa su inicio de sesión habitual, comprueba el despacho y pulsa **Autorizar solo lectura** o **Cancelar**. No copia tokens ni comparte contraseñas.
3. ChatGPT vuelve con una autorización opaca de hasta 15 minutos. Vencida la autorización, se vuelve a conectar. El piloto no renueva sesiones en segundo plano.
4. El plugin respeta el acceso a expedientes de la cuenta en LEX. El contenido consultado puede aparecer en el historial de ChatGPT; no usar información real antes de validar las condiciones de datos y la autorización del despacho.

## Configuración en staging, antes de publicar

- Elegir dos orígenes HTTPS distintos **en el mismo sitio registrable** para que funcione la cookie de consentimiento (`Secure`, `HttpOnly`, `SameSite=Lax)): el CRM de staging y el Worker de staging, por ejemplo `https://staging.lex.example` y `https://mcp-staging.lex.example`. Los ejemplos son ficticios. El mismo diseño está preparado para el origen real de LEX cuando se apruebe.
- Desplegar la aplicación de staging con `VITE_LEX_MCP_ORIGIN` igual al origen exacto del Worker. Si no se configura, no se puede aprobar la conexión. La ruta `/conexion-chatgpt` usa el acceso habitual de LEX y es la única que añade ese origen a la política de conexión del CRM.
- Hacer una copia privada de `apps/mcp/wrangler.oauth.example.jsonc`; asociar un namespace KV y un rate limiter exclusivos del piloto. Ajustar `LEX_OAUTH_MCP_ORIGIN`, `LEX_OAUTH_APP_ORIGIN`, `LEX_OAUTH_PILOT_FIRM_ID`, `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY` al entorno **sintético**. Nunca usar `service_role`, credenciales de otro producto ni configuraciones compartidas. Verificar los dos orígenes y su TLS antes de poner `LEX_OAUTH_ENABLED=true`. No habilitar URLs de vista previa ni registrar cuerpos, tokens ni URLs de consentimiento.
- El endpoint para ChatGPT es `<origen del Worker>/mcp`. Comprobar `/.well-known/oauth-authorization-server` y `/.well-known/oauth-protected-resource/mcp`. Este piloto permite solo el documento CIMD `https://chatgpt.com/oauth/client.json` y el callback exacto `https://chatgpt.com/connector_platform_oauth_redirect`. Si la UI muestra otra variante, validarla con la documentación de OpenAI antes de modificar el par; no usar comodines.
- Probar en ChatGPT web con dos usuarios sintéticos y expedientes de distinta visibilidad. Confirmar que se piden permisos en LEX, que funciona cancelar y retomar el inicio de sesión, que otro despacho no conecta y que un expediente sin acceso no aparece. Probar además expiración y baja de membresía. En producción, antes de extender el piloto, revisar las aprobaciones del despacho y la retención del espacio de ChatGPT.

## Límites de confianza y pausa

Se usa el OAuth Provider de Cloudflare, PKCE S256, coincidencia exacta de cliente, callback y recurso, transacción de consentimiento de un solo uso ligada a cookie y limitación por IP. No se acepta un JWT de LEX como token MCP. El Worker comprueba la sesión de LEX solo para crear una clave interna de hasta 15 minutos limitada a expedientes y un único despacho permitido. El Worker no conserva la sesión de LEX ni su refresh token. El proveedor cifra la clave interna del grant y ChatGPT recibe un token diferente, ligado al recurso del Worker. La RPC de LEX ya comprueba caducidad, revocación de clave, estado de cuenta, membresía y visibilidad del expediente en cada llamada, sin una clave compartida ni acceso administrativo. Una nueva conexión revoca los grants previos de ese usuario para el mismo cliente/recurso.

Para pausar el piloto, volver a `LEX_OAUTH_ENABLED=false` y desplegar el Worker de ese entorno, o retirar solo su dominio. Desconectar en ChatGPT retira su copia del token; la clave interna caduca en un máximo de 15 minutos y puede revocarse antes con la RPC autenticada existente `crm_mcp_revoke_key`. No extender sesiones ni enviar JWT de Supabase a un cliente MCP para evitar reautorizaciones.

[Autenticación para plugins de OpenAI](https://developers.openai.com/plugins/build/auth) · [Conectar MCP privados en ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) · [Cloudflare Workers OAuth Provider](https://github.com/cloudflare/workers-oauth-provider)
