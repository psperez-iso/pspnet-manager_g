# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, aerogeneradores, direccionamiento IPv4/VLAN, esquemas de comunicaciones e importación/exportación Excel y PDF.

## Estado actual: Fase 5 Fix completada (v0.5.7 · Esquema IndexedDB v2)

Incluye todas las mejoras y correcciones de **Fase 5 Fix (`v0.5.7`)**:
- **Avisos emergentes flotantes superiores no bloqueantes (`FloatingTopNotice`):** Visibles siempre independientemente del scroll en Administración, Esquemas, Aerogeneradores e Importaciones, permitiendo seguir utilizando la aplicación mientras se desvanecen solos (con aviso rápido **`«Restaurado»`** de 3 segundos al restaurar estilo/etiquetas de líneas).
- **61 Iconos Realistas 3D + 32 Logos Oficiales de Tecnólogos + Gestión de Tecnólogos en Administración:**
  - Nuevos iconos realistas: *Conjunto de Placas Solares (Planta Solar)*, *Conjunto de Trackers*, *Conjunto de CTs*, *Conjunto de Inversores*, *Torre de Alta Tensión*, *SET Completa*, *SCADA Central*, *CC (Centro de Control)* y *NM (Network Manager ABB)*.
  - Sección dedicada en Administración para gestionar tecnólogos (*Aerogeneradores*, *Avifauna* y *Quirópteros*) y sección independiente con los **Logos Oficiales de Tecnólogos reales** (editables en nombre e imagen, y seleccionables en su propia galería separada como iconos libres en los 3 modos de esquema, con autocompletado de etiqueta y renombrado directo de los ya insertados).
- **Autocompletado local de Ubicación / Provincia sobre España, Rol vacío al crear dispositivo e Iconos estándar únicos:** Catálogo local con más de 300 ubicaciones y provincias de España, selector de *Tipo / Rol técnico* vacío obligatorio en altas nuevas, e iconos estándar únicos para *Centro de Control*, *iRMC*, *Inversor*, *BESS*, *PLC* y *NAS*.
- **Informe Comparativo de Discrepancias en lenguaje claro para el usuario:** Explica de forma natural qué equipo o icono libre se movió en un esquema, qué armario cambió de tamaño o qué línea cambió de color, trazo, grosor o posición de etiqueta.
