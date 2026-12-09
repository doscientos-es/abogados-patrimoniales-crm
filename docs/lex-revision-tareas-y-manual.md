# LEX: comprobación de Tareas y manual del cliente

Para validar con un expediente ficticio en un entorno aislado, no con los expedientes de prueba del despacho.

1. Vincula una tarea a un expediente y márcala como siguiente acción. Añade una dependencia pendiente: pasa a En espera y pierde la marca. Al cerrar la predecesora, vuelve a Pendiente sin volver a marcarse. La cabecera distingue la acción general; las marcas por línea siguen siendo independientes.
2. Administración registra un plazo. Completa la tarea sin validar su fecha: el plazo sigue pendiente en Inicio y Tareas. Con un perfil habilitado, corrige o valida la fecha y comprueba que desaparece el aviso.
3. Completa una tarea Normal sin resultado y otra como Hito con resultado. Solo la segunda va al diario. Si alguna era la siguiente acción, prueba crear la continuación con título, responsable y fecha, y después cerrar sin continuidad.
4. En Configuración → Manual del cliente, elige PDF del despacho y comprueba el borrador sin publicarlo. En un despacho de prueba publica una versión, descarga el PDF desde Onboarding y registra una entrega ficticia. Comprueba también el historial de versiones y que un usuario de otro despacho no puede descargarlo.

Publicar la primera versión activa el paso de entrega para incorporaciones ordinarias con provisión aún sin expediente. No publicar el manual real hasta acordar su alcance y confirmar el contacto del despacho. Descargar no equivale a enviar ni a registrar una entrega. El PDF del despacho no se guarda en Git.
