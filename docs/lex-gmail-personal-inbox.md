# Conexión personal de Gmail en LEX

## Qué queda listo

La tarjeta **Correo reciente** del Inicio permite que cada profesional conecte su correo corporativo en Google, vea hasta 10 mensajes de su propia Bandeja de entrada en una ventana de 30 días y abra el hilo en su Gmail. No pide acceso de escritura, no devuelve tokens al navegador, solicita un extracto y metadatos excluyendo el cuerpo y los bytes de adjuntos y no copia mensajes a la base de datos. Actualiza al entrar o con **Actualizar**, no recorre buzones en segundo plano. Los datos se mantienen en memoria de la consulta de esa persona; nunca están disponibles en otra cuenta, para un administrador ni mediante el MCP.

El alias de Google usado durante el login no otorga acceso a Gmail. Cada persona acepta una vez el permiso `gmail.readonly` en la cuenta del despacho. En **Configuración → Conexiones → Gmail** se puede conectar, reconectar o desconectar la cuenta personal, sin abrir la bandeja. Tras autorizar en Google se vuelve a **Inicio**. También se puede desconectar desde Inicio; LEX elimina primero la credencial e intenta revocarla en Google. Si Google no está disponible, se puede retirar a mano en [Conexiones con terceros](https://myaccount.google.com/connections).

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
3. En el proyecto **Vercel de Nuestro**, establecer `VITE_LEX_GMAIL_ENABLED=true` solo en **Production**, tras comprobar los secretos; luego redesplegar la web. No se configura en Render. Sin esa bandera no aparece la tarjeta.
4. Validar con una persona del piloto que la cuenta correcta conecta, otra cuenta corporativa o una personal no puede conectarse a su usuario LEX, la tarjeta abre Gmail con la cuenta elegida y desconectar elimina la vista. Probar también el cierre de sesión y el cambio entre dos usuarios. No enviar correos de prueba ni tocar Sandbox.

**Cada persona del despacho:** entrar como siempre, pulsar **Conectar Gmail** y aceptar **lectura** usando su propia cuenta corporativa. No hace falta configurar un cliente OAuth por persona. Si Google revoca el permiso, pulsa **Reconectar Gmail**.

## Prueba local (sin Vercel, Nuestro ni Sandbox)

Usa Docker y la CLI de Supabase con una base local vacía y un buzón de prueba del Workspace autorizado. El correo de ese buzón debe contener únicamente datos ficticios. El login de LEX puede ser por contraseña local: el consentimiento de Gmail es un paso distinto.

1. En Google Cloud crea un **segundo** cliente OAuth de tipo **Aplicación web**, solo para desarrollo. En **URIs de redirección autorizados** introduce exactamente `http://127.0.0.1:54321/functions/v1/lex-gmail`. No lo añadas al cliente de producción. Habilita Gmail API en el proyecto de prueba y usa la audiencia y cuenta de prueba autorizadas por Workspace. Google permite HTTP para esta IP local; el navegador y Google tienen que usar las URLs exactas, sin mezclar `localhost` y `127.0.0.1`.
2. En la raíz del repo, con Docker activo, ejecuta `supabase start`. Verifica que la URL de API que muestra `supabase status` es loopback. En Studio **local** crea un usuario Auth confirmado cuyo correo coincida con el buzón ficticio, un despacho de prueba y una pertenencia activa; no restaures un volcado real. Ejemplo para el SQL Editor local con el UUID del usuario que acabas de crear:

   ```sql
   with demo as (
     insert into public.crm_firms(name)
     values ('Prueba local de Gmail')
     returning id
   )
   insert into public.crm_firm_members(firm_id, user_id, role, status)
   select id, '<UUID del usuario Auth local>'::uuid, 'lawyer', 'active' from demo
   returning firm_id;
   ```

3. Copia `supabase/functions/lex-gmail/.env.example` a `supabase/functions/.env.lex-gmail.local` (ignorado por Git). Completa el cliente y secreto locales, el `firm_id` devuelto, el dominio del buzón de prueba y una **nueva** clave local de 32 bytes generada con el comando anterior. No declares `SUPABASE_URL` en ese archivo; el runtime local inyecta su gateway interno. Arranca la función:

   ```sh
   supabase functions serve lex-gmail --env-file supabase/functions/.env.lex-gmail.local
   ```

4. En `apps/crm/.env.gmail-local.local` indica el proyecto local. Es un modo separado: no cambies tu `apps/crm/.env.local` habitual.

   ```dotenv
   VITE_SUPABASE_URL=http://127.0.0.1:54321
   VITE_SUPABASE_PUBLISHABLE_KEY=<clave publicable del Supabase local>
   VITE_LEX_GMAIL_ENABLED=true
   ```

   Abre otro terminal, ejecuta `pnpm --filter abogados-patrimoniales-crm dev --mode gmail-local --host 127.0.0.1 --port 8080 --strictPort` y entra en `http://127.0.0.1:8080`. Haz login como el usuario de prueba y pulsa **Conectar Gmail**. Solo usa mensajes sintéticos.

5. Comprueba que se puede ver y desconectar ese buzón, y que una cuenta distinta no lo puede conectar. El flag `LEX_GMAIL_LOCAL_DEV=true` solo permite loopback si la función se ejecuta en el runtime local con su gateway local. En Supabase alojado el callback y la aplicación siguen requiriendo HTTPS y no se permiten direcciones loopback. No subas el flag, credenciales ni claves de desarrollo a Nuestro, Vercel ni Sandbox.

Referencias locales: [Edge Functions en local](https://supabase.com/docs/guides/functions/development-environment) y [reglas de redirección OAuth de Google](https://developers.google.com/identity/protocols/oauth2/web-server).

Referencias: [OAuth web e identidades Google](https://developers.google.com/identity/openid-connect/openid-connect) y [permisos Gmail](https://developers.google.com/workspace/gmail/api/auth/scopes).
