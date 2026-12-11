# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, aerogeneradores, direccionamiento IPv4/VLAN, esquemas de comunicaciones, validación oficial versionada e importación/exportación Excel y PDF.

## Estado actual: Fase 6 completada (v0.6.0 · Esquema IndexedDB v2)

Incluye el módulo completo de **Fase 6 (`v0.6.0`)** y las últimas mejoras solicitadas:
- **Validación Oficial, Versiones Inmutables (`v1`, `v2`…) y Dossier Técnico Consolidado (`/validacion`):**
  - Checklist automático pre-validación sobre IndexedDB (datos maestros/evacuación, inventario/armarios, coherencia IPv4/gateways/VLANs, enlaces pendientes o sugeridos y sincronización de aerogeneradores/fauna).
  - Emisión de versiones validadas oficiales inmutables (`v1`, `v2`…) con bloqueo opcional de los 3 modos del esquema, comparador frente al estado actual en vivo y restauración atómica a cualquier versión anterior.
  - Exportación del **Dossier Técnico Consolidado** en **Excel multipestaña (`.xlsx`)** y **PDF A4 apaisado** tanto del estado actual como de cualquier versión histórica `vN`.
- **Colores y Estilos de Recuadros de Armarios (Global, Individual y Replicable al esquema):**
  - Configuración global de color y borde predeterminado de armarios en Administración, y botón **`Estilo`** en cada armario de *Esquemas → Con armarios* para editar color, tipo de borde, grosor y relleno de forma individual o replicarlo a todos los recuadros de armarios de esa misma instalación.
- **Tecnólogo `Omterra`, Logos 3D sin caja (+ opción Placa 3D / Imagen propia / Borrado), Renombrado Global en Cascada y Subsecciones en Administración:**
  - Incorporado **`Omterra`** en todos los catálogos y selectores junto con su icono oficial.
  - Nuevo diseño de **Logos de Tecnólogos en 3D libre sin recuadro** por defecto, conservando el formato **Placa 3D** como segunda opción (conmutables individualmente o todos a la vez), subida de imagen propia y borrado de iconos.
  - Edición de nombre de cualquier tecnólogo existente (`✎`) propagando el cambio en cascada a todos los parques y aerogeneradores donde se utilice.
  - Barra fija de navegación por subsecciones en Administración e *Iconos de Logos de Tecnólogos* situados justo debajo de *Iconos Realistas*.
