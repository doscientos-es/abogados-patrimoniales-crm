# Pasarela HTTPS para LEX

Solo necesaria si el DNS de lex.eus permanece en CDMon y el Worker de LEX no puede recibir directamente el subdominio. La pasarela no autentica usuarios ni conserva expedientes: reenvía las rutas OAuth/MCP permitidas al Worker.

- Alojamiento Node 22.19+ en una cuenta controlada por LEX. Ejecutar node apps/mcp-gateway/start.mjs, usar /healthz para disponibilidad y asignar solo mcp.lex.eus.
- LEX_GATEWAY_UPSTREAM es el origen HTTPS exacto del Worker. Generar un secreto exclusivo hexadecimal aleatorio de 32 bytes y poner LEX_OAUTH_GATEWAY_SECRET en ambos servicios, nunca en Git ni en el DNS.
- En el Worker, LEX_OAUTH_GATEWAY_ORIGIN es su origen HTTPS real y LEX_OAUTH_MCP_ORIGIN es https://mcp.lex.eus. En el CRM, el origen de conexión es https://mcp.lex.eus. El secreto del emisor OAuth es otro.
- Crear en CDMon solo el CNAME exacto que muestre el alojamiento de la pasarela. No tocar el dominio raíz, www, el correo ni los servidores DNS. Verificar el HTTPS con OAuth apagado antes de conectar la base ficticia.
- Comprobar el flujo real de ChatGPT, la renovación y la desconexión antes de entregar la URL. Mantener el Worker con OAuth apagado hasta disponer de una cuenta ficticia apta para probarlo.

## Proyecto separado en Vercel

Crear un proyecto nuevo en un espacio de LEX con un plan apto para uso comercial, con Root Directory apps/mcp-gateway. No enlazar ni modificar el proyecto del CRM. Para un despliegue reproducible, ejecutar node build-vercel.mjs desde apps/mcp-gateway y desplegar el resultado con vercel deploy --prebuilt --prod desde ese directorio enlazado al proyecto nuevo. Esto publica rutas explícitas; no confiar en la detección automática de server.ts.

1. Definir LEX_GATEWAY_UPSTREAM y LEX_OAUTH_GATEWAY_SECRET como variables de servidor de producción del proyecto nuevo, sin prefijo público.
2. Desplegar y comprobar que el dominio asignado por Vercel responde 204 en /healthz y no sirve /mcp. El dominio autorizado por la aplicación para MCP/OAuth es únicamente mcp.lex.eus.
3. Añadir mcp.lex.eus en Domains del proyecto nuevo. Usar en CDMon exactamente el CNAME y, si se solicita, el TXT que indique ese proyecto. No reaprovechar los registros de www.lex.eus.
4. Verificar HTTPS, rutas OAuth y renovaciones con usuarios ficticios antes de distribuir el MCP.
