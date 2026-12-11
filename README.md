# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, aerogeneradores, direccionamiento IPv4/VLAN, esquemas de comunicaciones, control multi-dispositivo, validación oficial versionada y exportación documental en Excel, PDF y ZIP.

## Estado actual: Fase 6 completada (v0.6.1 · Esquema IndexedDB v2)

Incluye íntegramente todos los bloques de **Fase 6 (`v0.6.1`)**:
- **Control Multi-dispositivo sin colisiones (`_pspnet_sync_control/`):**
  - Subcarpeta aislada automática con archivo ligero por navegador (`device_<id>.json`), Alias editable en cualquier momento tanto en *Sincronización* como en *Administración*, aviso compacto no bloqueante en cabecera, alerta de seguridad al sincronizar si otro equipo tiene cambios pendientes y doble limpieza (papelera manual + auto-ocultación tras X días de inactividad con 0 pendientes).
- **Ventana Emergente de Bienvenida y Auto-sincronización en «App limpia»:**
  - Detección automática al arrancar sobre base limpia sin carpeta, registro de Alias del equipo y vinculación con auto-hidratación inmediata desde el JSON más reciente en verde.
- **Nueva sección independiente «Exportación Documental» (`/exportaciones`):**
  - Alcance flexible (*Todas*, *Una instalación* o *Varias a la carta* con filtros rápidos por tipología y SET de evacuación), conmutador de formato Excel (**Ejecutivo / Reunión** con tablas nativas `ListObjects` de `ExcelJS`, autofiltros, paneles inmovilizados y semáforos vs **Bruto / Datos Planos** para BI/scripts) y botón maestro **«Descargar Paquete Completo (.zip)»** organizado por carpetas.
  - 9 tarjetas de entregables en 3 secciones: *Inventarios Base* (4 libros `.xlsx` separados), *Ingeniería de Campo, Ciberseguridad y Medioambiente* (*Mapa de Cableado y Parcheo*, *Matriz NAT/Firewalls* y *Vigilancia Ambiental* en `.xlsx` y `.pdf`), y *Entregables Ejecutivos y Control de Calidad* (*Dossier Técnico Integral As-Built en `.pdf`* con planos de red en apaisado y *Auditoría de Salud y Conflictos IP*).
- **Validación Oficial y Versiones (`v1`, `v2`…), Tecnólogo `Omterra`, Logos 3D sin caja (+ Placa 3D), Renombrado Global en Cascada y Estilos de Armarios.**
