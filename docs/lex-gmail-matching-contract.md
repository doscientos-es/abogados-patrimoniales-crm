# Contrato del motor de coincidencias de Gmail

El motor puro `supabase/functions/_shared/lex-gmail-matching.ts` únicamente devuelve revisión, una sugerencia permitida o un candidato automático cuando el despacho lo ha habilitado. No lee Gmail, ejecuta consultas, escribe historial ni copia adjuntos. Queda sin efecto hasta que lo conecte un adaptador privado del servidor.

El adaptador tiene que:

1. Verificar identidad, buzón personal conectado, pertenencia activa y despacho. Leer el mensaje con el token de esa conexión, sin confiar en participantes, destino, recencia o preferencias que envíe el navegador.
2. Parsear por completo From y To/Cc con una biblioteca de correo RFC; no usar Reply-To para identificar contactos, ni asumir que el dominio equivale a un participante interno. Marcar los casos incompletos, reenviados/mezclados no clasificables o de hilo mixto. En esta fase los alias de envío, los recibidos sin el buzón conectado en To/Cc y los formatos fuera del subconjunto conservador quedan para revisión.
3. Obtener una visión completa y limitada al despacho de las identidades CRM verificadas y sus asociaciones (incluidas las no autorizadas para el titular). Proyectar como bloqueado todo lo confidencial, archivado, sin permiso o inaccesible por ACL real. Si la consulta falla, es incompleta, está truncada o no garantiza consistencia, no pedir un autovínculo. No devolver al navegador contactos ni candidatos de esta consulta ni facilitar nombres, recuentos, motivos o estados bloqueados. Un selector manual se alimenta únicamente de las consultas ya autorizadas por ficha.
4. Capturar recencia de actuaciones y comunicaciones, no de `updated_at` de la ficha. Antes de persistir, comprobar de nuevo pertenencia, ACL vigente, destino, política del despacho y unicidad en el mismo paso protegido de escritura; la decisión del motor no es una autorización. El historial guarda solo el extracto aprobado; el correo y el acceso al buzón siguen siendo privados. Los adjuntos requieren una confirmación aparte y sus propias comprobaciones.

Por defecto no hay autovínculo. Una única oportunidad abierta solo puede ganar si no existe ninguna asociación a expediente; un contacto suelto nunca se comparte automáticamente. Los primeros pilotos pueden limitarse a sugerencias privadas hasta acordar cobertura y política.
