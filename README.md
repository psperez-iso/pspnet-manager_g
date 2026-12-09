# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, aerogeneradores, direccionamiento IPv4/VLAN, esquemas de comunicaciones e importación/exportación Excel y PDF.

## Estado actual: Fase 5 Fix completada (v0.5.4 · Esquema IndexedDB v2)

Incluye todas las mejoras y correcciones de **Fase 5 Fix (`v0.5.4`)**:
- **Catálogo completo y editable de los 52 Iconos Realistas + Administración pulida:** Biblioteca completa de los 52 iconos realistas visible directamente en Administración con edición de nombre e imagen, color global de agrupaciones unido a *Colores según Tipología*, aviso rojo con botón *Cerrar* y auto-desvanecimiento a los 30 s, y confirmación previa obligatoria antes de importar cualquier archivo JSON.
- **Filtros configurables en Aerogeneradores, Columnas IP reordenables y SET limpia:** Botón **«Seleccionar filtros…»** en Aerogeneradores (*Versión SW*, *Versión Alarmas*, *Modelo*, *Avifauna*, *Quirópteros*…), botón **«Columnas y orden»** en la pestaña *Direcciones IP* de cada instalación y eliminación del texto duplicado *SET de cabecera* en la columna *SET de Evacuación*.
- **5 Plantillas Excel Inteligentes (Vacías o Rellenas) con Validación, Anti-duplicados y Multi-tecnólogo:** Descarga vacía o rellena mediante desplegable para *Red*, *Instalaciones Eólica*, *Solar FV*, *SET* (sin campo *Liberada*) y *Aerogeneradores*; análisis previo que detecta campos erróneos y bloquea duplicados permitiendo corregirlos ahí mismo, actualizar existentes o rechazar la carga; reparto interactivo de aeros por tecnólogo cuando un parque eólico tiene varios tecnólogos; y creación completa de todos sus aerogeneradores en ficha e inventario.
