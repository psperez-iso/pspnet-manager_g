# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, aerogeneradores, direccionamiento IPv4/VLAN, esquemas de comunicaciones e importación/exportación Excel y PDF.

## Estado actual: Fase 5 Fix completada (v0.5.6 · Esquema IndexedDB v2)

Incluye todas las mejoras y correcciones de **Fase 5 Fix (`v0.5.6`)**:
- **Inspector Comparativo de Discrepancias Campo a Campo (`SyncDiscrepanciesInspectorModal`):** Comparativa detallada entre la App Web y cualquier copia JSON con columnas de instalación, resumen de propiedades modificadas, fecha/hora, filtros combinables, vista desplegable *«Valor en App ↔ Valor en JSON»* al pinchar cualquier discrepancia y acción puntual por elemento.
- **Verificación de Sincronización sin conflicto al arrancar + auto-guardado JSON:** Arranque sin escrituras silenciosas sobre IndexedDB y nuevo check en la ventana de discrepancias *Instalaciones ↔ Aerogeneradores* para guardar automáticamente la copia JSON tras aplicar los cambios seleccionados.
- **Edición individual de Líneas de Unión, Etiquetas deslizables sobre la línea e Iconos 3D por Conjunto:**
  - Color predeterminado editable en Administración para las líneas de iconos libres (*Nube WAN*).
  - Edición de color, tipo de trazo (continuo, discontinuo, punteado), grosor y animación pulsando sobre cualquier línea, afectando exclusivamente a esa línea y a ese modo de esquema.
  - Todas las etiquetas de las líneas (`eth`, `NAT`, `WAN`…) se pueden pinchar y arrastrar deslizándose a lo largo del recorrido de su línea sin deformarla.
  - En *Esquema Simple → Iconos 3D / Libres*, opción para personalizar por separado el icono realista de cada conjunto de agrupaciones (*Trackers*, *Inversores*…) afectando únicamente a ese parque.
- **Ordenación alfabética global:** Todos los apartados de iconos en Administración y todos los desplegables de la aplicación ordenados alfabéticamente (`A → Z`), eliminando el sufijo `(Personalizado)` en los tipos creados manualmente.
