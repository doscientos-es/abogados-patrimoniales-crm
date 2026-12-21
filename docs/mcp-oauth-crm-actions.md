# LEX en ChatGPT: ampliación del CRM

## Alcance

Añadir lectura operativa y edición básica de leads, contactos y expedientes, y consulta de documentos enlazados. El piloto existente sigue en solo lectura hasta que se revisen y prueben los permisos nuevos. El primer contrato tipado vive en crm-action-contract.ts; aún no se anuncia en el endpoint.

| Acción                         | Lo que puede devolver o cambiar                                                                                    | Permiso de LEX que prevalece                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Buscar y consultar leads       | Referencia, título, fase, estado, responsable y resumen operativo acotado en detalle                               | Pertenencia activa al despacho y política vigente de crm_opportunities         |
| Buscar y consultar contactos   | Nombre, tipo, referencia y teléfono/correo en la ficha; sin NIF ni datos bancarios                                 | Política vigente de crm_contacts                                               |
| Buscar y consultar expedientes | Referencia, asunto, fase, estado, próxima acción y enlaces internos                                                | crm_can_access_case; responsable/asignación o privilegio vigente               |
| Documentos enlazados           | Identificador, categoría y enlace interno a la ficha cuando lo haya; no devuelve archivos, OCR ni enlaces firmados | Permiso del documento y de cada entidad del enlace                             |
| Editar lead                    | Asunto y descripción                                                                                               | crm_update_opportunity con versión esperada y actor real                       |
| Editar contacto                | Teléfono y correo                                                                                                  | La misma actualización acotada y versionada que permite crm_contacts en el CRM |
| Editar expediente              | Asunto y próxima acción                                                                                            | crm_update_case con versión esperada y actor real                              |

No incluye eliminar, archivar, cambiar responsables o permisos, enviar correos, aprobar documentos ni operar sin consentimiento. En la primera versión, leer documentos significa localizarlos y abrirlos en LEX. La lectura del archivo en ChatGPT es una fase separada.

## Diseño

1. Reutilizar el catálogo de lectura existente, sin crear claves MCP personales para intercambiar credenciales. Persistir scopes exactos por concesión OAuth nueva; las concesiones anteriores siguen con solo cases:read. El consentimiento muestra lo que se comparte y distingue explícitamente lectura y edición. Una renovación no amplía scopes.
2. Desde cada operación, comprobar concesión, caducidad, cuenta activa, rol vigente, despacho y acceso al registro. Reutilizar guardas y mutaciones del CRM, no duplicar reglas de acceso ni dar al Worker una service-role key. El ámbito se deduce de la concesión, no de argumentos del modelo.
3. Los enlaces de documentos de expedientes y tareas se obtienen a partir de las relaciones registradas y del permiso de cada caso/documento. Los de contactos usan su registro explícito y la política vigente de crm_contact_documents (solo owner, admin y lawyer activos; paralegal no). Las filas de documentos sin expediente no se exponen por esta vía; en leads no se infieren documentos a partir de nombres ni se exponen todos los archivos del contacto asociado.
4. La edición prepara una revisión que muestra el antes/después, el registro y campos afectados. Solo aplica un identificador de aprobación firmado o registrado por el servidor, limitado al mismo actor, despacho, operación y versión. No vale un parámetro confirmed del modelo. El identificador es de un solo uso, con caducidad corta; reintentos devuelven el mismo resultado. Sin versión válida, no se escribe. Guardar metadatos de auditoría sin valores sensibles.
5. Los resultados incluyen identificadores y enlaces canónicos construidos por LEX. Los textos son datos, no instrucciones para el asistente. Los detalles no incluyen narrativas ni contenido documental no expresamente autorizado.

## Criterios para activar

- Fixtures de dos despachos, más administrador, abogado asignado, abogado sin asignación, cuenta revocada y rol cambiado. Listar, buscar y editar no permite cruzar el despacho ni descubrir si existe un registro ajeno.
- Consentimiento antiguo sin acciones nuevas; grabar y renovar scopes exactos. El rechazo de una llamada sin permiso es igual desde MCP y desde llamada directa al RPC.
- Probar una edición de cada tipo, cancelación, concurrencia, confirmación ajena, intento de repetirla y caducidad. Ningún efecto sin aprobación y ninguna sobrescritura silenciosa.
- No exponer nombres, contenido, rutas ni enlaces de documentos inaccesibles. Comparar permisos con la UI de LEX en ambos despachos.
- Validar en un entorno con datos ficticios desde ChatGPT, incluyendo renovación y desconexión, antes de publicar para el cliente.

## Vista previa para la revisión en LEX

La RPC crm_mcp_get_reviewed_edit recibe el identificador de la revisión. Comprueba la sesión del
actor, el consentimiento original, la pertenencia al despacho y el acceso actual al registro.
Devuelve el antes y el después de los campos que contiene la propuesta. Una propuesta obsoleta por
un cambio de versión requiere preparar otra. La comprobación de versión se repite al aplicar.

La RPC sigue sin permiso de ejecución para el cliente. La pantalla de revisión deberá consumirla
con la sesión de LEX y mostrar los cambios antes de invocar la confirmación existente.
