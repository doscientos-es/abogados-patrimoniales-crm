# Pasarela HTTPS para LEX

Solo necesaria si el DNS de lex.eus permanece en CDMon y el Worker de LEX no puede recibir directamente el subdominio. La pasarela no autentica usuarios ni conserva expedientes: reenvía las rutas OAuth/MCP permitidas al Worker.

- Alojamiento Node 22.19+ en una cuenta controlada por LEX. Ejecutar node apps/mcp-gateway/start.mjs, usar /healthz para disponibilidad y asignar solo mcp.lex.eus.
- LEX_GATEWAY_UPSTREAM es el origen HTTPS exacto del Worker. Generar un secreto exclusivo hexadecimal aleatorio de 32 bytes y poner LEX_OAUTH_GATEWAY_SECRET en ambos servicios, nunca en Git ni en el DNS.
- En el Worker, LEX_OAUTH_GATEWAY_ORIGIN es su origen HTTPS real y LEX_OAUTH_MCP_ORIGIN es https://mcp.lex.eus. En el CRM, el origen de conexión es https://mcp.lex.eus. El secreto del emisor OAuth es otro.
- Crear en CDMon solo el CNAME exacto que muestre el alojamiento de la pasarela. No tocar el dominio raíz, www, el correo ni los servidores DNS. Verificar el HTTPS con OAuth apagado antes de conectar la base ficticia.
- Comprobar el flujo real de ChatGPT, la renovación y la desconexión antes de entregar la URL. Mantener el Worker con OAuth apagado hasta disponer de una cuenta ficticia apta para probarlo.
