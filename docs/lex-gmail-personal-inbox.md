# Conexión personal de Gmail en LEX

## Qué queda listo

La tarjeta **Correo reciente** del Inicio permite que cada profesional conecte su correo corporativo en Google, vea hasta 10 mensajes de su propia Bandeja de entrada en una ventana de 30 días y abra el hilo en su Gmail. No pide acceso de escritura, no devuelve tokens al navegador, solicita un extracto y metadatos excluyendo el cuerpo y los bytes de adjuntos y no copia mensajes a la base de datos. Actualiza al entrar o con **Actualizar**, no recorre buzones en segundo plano. Los datos se mantienen en memoria de la consulta de esa persona; nunca están disponibles en otra cuenta, para un administrador ni mediante el MCP.

El alias de Google usado durante el login no otorga acceso a Gmail. Cada persona acepta una vez el permiso `gmail.readonly` en la cuenta del despacho. El usuario puede desconectar desde Inicio; LEX elimina primero la credencial e intenta revocarla en Google. Si Google no está disponible, se puede retirar a mano en [Conexiones con terceros](https://myaccount.google.com/connections).

No se instalan ni activan aún historial compartido, asociación de expedientes ni importación de adjuntos. No se conectan cuentas compartidas o delegadas. El plan completo sigue en [la especificación](lex-gmail-sync-plan.md).

## Checklist de activación en Nuestro

**Igor o una persona administradora del Workspace**

1. Confirmar el dominio corporativo exacto (el dominio firmado de Workspace, no un alias público de correo) y dar acceso a Doscientos al proyecto de Google Cloud de la organización, o completar allí el paso 2. Los emails de login de LEX deben corresponder al correo corporativo verificado con que se conectará Gmail.
2. En un proyecto de **Google Cloud de la organización del despacho**, habilitar **Gmail API**, configurar la audiencia OAuth **Interna** para sus usuarios y crear un cliente **Aplicación web** exclusivo para Gmail. Autorizar exactamente el callback público de la función de **Nuestro**: `https://<project-ref>.supabase.co/functions/v1/lex-gmail`, o la misma ruta bajo el dominio API de Nuestro si se ha documentado ese dominio. No usar credenciales de Calendar, Drive o del login, ni cambiar Sandbox. Si los controles de acceso a apps de Workspace restringen Gmail, autorizar ese cliente para el grupo de piloto. Si no se puede usar audiencia interna, revisar la verificación de Google para permisos restringidos antes de activar.
3. Compartir el ID y el secreto por el gestor de contraseñas o añadirlos directamente a los secretos de Supabase de Nuestro. No pegarlos en chat, correo, Git ni variables `VITE_*`.

**Doscientos**

1. Aplicar solo la migración `20261209154500_personal_gmail_connections.sql` y desplegar `lex-gmail` exclusivamente en **Nuestro**. El callback es público para completar OAuth, pero cada POST valida el token mediante Supabase Auth y la pertenencia activa; el GET consume una transacción de un solo uso, con caducidad, PKCE, nonce e identidad Google firmada.
2. Configurar los secretos de la función:
   - `LEX_GMAIL_CLIENT_ID`, `LEX_GMAIL_CLIENT_SECRET`: del cliente web dedicado.
   - `LEX_GMAIL_FIRM_ID`: UUID del despacho permitido en Nuestro.
   - `LEX_GMAIL_STAFF_DOMAIN`: dominio Workspace confirmado.
   - `LEX_GMAIL_APP_ORIGIN`: origen HTTPS exacto de la aplicación de Nuestro; sin ruta ni query.
   - `LEX_GMAIL_REDIRECT_URI`: URL HTTPS exacta de callback registrada arriba, termina en `/functions/v1/lex-gmail`.
   - `LEX_GMAIL_ENCRYPTION_KEY`: clave nueva de 32 bytes en base64url sin relleno. Generar en un entorno seguro, por ejemplo, `node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))"`. No guardar su salida en logs persistentes. Si se rota esta clave la conexión anterior deberá renovarse.
3. Establecer `VITE_LEX_GMAIL_ENABLED=true` únicamente en la compilación de Nuestro tras comprobar los secretos y redesplegar la web. Sin esa bandera no aparece la tarjeta.
4. Validar con una persona del piloto que la cuenta correcta conecta, otra cuenta corporativa o una personal no puede conectarse a su usuario LEX, la tarjeta abre Gmail con la cuenta elegida y desconectar elimina la vista. Probar también el cierre de sesión y el cambio entre dos usuarios. No enviar correos de prueba ni tocar Sandbox.

**Cada persona del despacho:** entrar como siempre, pulsar **Conectar Gmail** y aceptar **lectura** usando su propia cuenta corporativa. No hace falta configurar un cliente OAuth por persona. Si Google revoca el permiso, pulsa **Reconectar Gmail**.

Referencias: [OAuth web e identidades Google](https://developers.google.com/identity/openid-connect/openid-connect) y [permisos Gmail](https://developers.google.com/workspace/gmail/api/auth/scopes).
