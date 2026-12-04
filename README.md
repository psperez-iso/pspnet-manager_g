# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, aerogeneradores, direccionamiento IPv4/VLAN, esquemas de comunicaciones e importación/exportación Excel y PDF.

## Estado actual: Fase 5 Fix completada (v0.5.2 · Esquema IndexedDB v2)

Incluye todas las mejoras y correcciones de **Fase 5 Fix (`v0.5.2`)**:
- **Sincronización en 3 estados (Verde / Naranja / Rojo) + Deshacer y Revertir con confirmación:** Botón naranja con aviso lateral cuando modificas partiendo de un sistema sincronizado en la sesión actual (volviendo a rojo si cierras la app sin sincronizar), informe emergente **«Ver más»**, y botones globales **Deshacer cambio** y **Revertir cambio** con ventana de confirmación.
- **Dashboard con Drag & Drop y nuevas tarjetas:** Nuevas tarjetas superiores de **Parques Eólicos**, **Parques Fotovoltaicos** y **SET (Subestaciones)**, reordenación arrastrando tarjetas con el ratón, botón rápido **Restaurar**, botón circular flotante para subir arriba y cambio de tema accesible en la cabecera lateral sin hacer scroll.
- **Instalaciones, SET bidireccional, Aeros únicos y Plantillas Excel con Manual:** Detección de instalaciones duplicadas y estado por defecto *En preparación*, 2ª pestaña **`Leyenda_y_Manual`** en todas las plantillas Excel (ignorada al importar), parques que evacúan en una **SET** sincronizados en ambos sentidos, reparto de aeros por tecnólogo, tecnólogos independientes de Avifauna Auto y Quirópteros, unicidad estricta y cálculo automático del primer nº de aero libre (`AE05` antes de `AE11`).
- **Esquemas v5.2 y PDF Claro sin fondo negro:** **Esquema Simple con Iconos Realistas 3D sin recuadro exterior** (editables desde Administración), **Switch Multi-VLAN con 8 puntos sin caer en la divisoria del 50 %** y nombre *Switch* sin repetir, rutas que jamás cruzan por detrás del Switch, botón **«Ceñir y centrar»** al seleccionar un armario, bloqueo por validación permanente e independiente en los 3 modos y **PDF Claro neutro (`#e2e8f0`) sin fondo negro ni parpadeo**.
