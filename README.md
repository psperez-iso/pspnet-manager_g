# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, aerogeneradores, direccionamiento IPv4/VLAN, esquemas de comunicaciones, control multi-dispositivo, validación oficial versionada y exportación documental en Excel, PDF y ZIP.

## Estado actual: Fase 6 Fix completada (v0.6.2 · Esquema IndexedDB v2)

Incluye todas las mejoras de **Fase 6 (`v0.6.2`)**:
- **Submenú lateral desplegable de Administración y paso automático a visualización al validar Esquemas.**
- **4 modos en Logos de Tecnólogos** (*Logo 3D*, *Placa 3D*, *Logo Oficial* 2D plano de cada compañía y *Personalizado* persistente) + corrección de márgenes en `3D Observer`.
- **Eliminación/restauración selectiva de todos los iconos** (con pregunta obligatoria de si incluir o no los iconos eliminados) y **botones circulares individuales de restauración** en cada tarjeta de colores, reglas CIDR, tecnólogos y editores de iconos.
- **Validación inteligente con seguimiento de cambios y aprobación individual en Checklist:** transición automática a *Pendiente de revisión* al modificar cualquier dato maestro de una instalación validada, resumen `antes → ahora` respecto a la versión validada previa para aprobar y emitir nueva versión, y botón `Validar / Es normal` en cada punto del Checklist.
- **Libro Maestro Consolidado en el Paquete Completo `.zip`:** incluye `00_Libro_Maestro_Consolidado_PSPnet.xlsx` con pestaña inicial **`Portada` (Cover)** navegable, pestaña **`Dashboard`** con 4 gráficos de distintos tipos y todas las pestañas del resto de Excels unificadas.
