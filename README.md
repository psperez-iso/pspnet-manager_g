# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, aerogeneradores, direccionamiento IPv4/VLAN, esquemas de comunicaciones e importación/exportación Excel y PDF.

## Estado actual: Fase 5 Fix completada (v0.5.5 · Esquema IndexedDB v2)

Incluye todas las mejoras y correcciones de **Fase 5 Fix (`v0.5.5`)**:
- **Sincronización bidireccional Instalaciones ↔ Aerogeneradores con auto-conciliación al arranque:** Cualquier alta, modificación o baja (en número de aeros, tecnólogos, Avifauna o Quirópteros) se refleja en ambos apartados, limpiando tecnólogos si un parque queda con 0 aeros y mostrando una ventana emergente si al abrir la app o cargar datos se detecta alguna discrepancia.
- **Iconos Realistas 3D individuales por equipo, por instalación e Iconos Libres (WAN) en los 3 esquemas:** Check *«Icono 3D por defecto»* en la ficha de dispositivo (exclusivo para Esquema Simple), botón *«Iconos 3D / Libres»* en edición de esquemas para cambiar iconos 3D de la instalación activa en modo Simple e insertar iconos realistas libres sin dispositivo asignado (ej. *Nube WAN / Operador*) unibles manualmente en los 3 modos de esquema.
- **Sincronización de nuevos Tipos Manuales y confirmación de borrado:** Al crear un tipo/icono manual en Administración se sincroniza con todos los desplegables y con *Iconos Realistas*, pidiendo confirmación antes de eliminar cualquier tipo o icono manual.
- **Plantilla numérica de Aerogeneradores (`1 → AE01`) y botón explícito «Aplicar / Editar nombre»:** `Nº Máquina*` numérico con formato automático `AE + número`, resumen con ejemplos en el análisis previo y edición controlada mediante botón *Aplicar* (y *Editar nombre* posterior).
