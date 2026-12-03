# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, su direccionamiento IPv4/VLAN, sus esquemas de comunicaciones y el apoyo al diagnóstico técnico local.

## Estado actual: Fase 4 Fix v5 completada (v0.4.5)

Incluye todas las mejoras acumuladas hasta **Fase 4 Fix v5**:
- **Sincronización automática en barra superior (Verde / Rojo) y Hora oficial de España:** Botón superior **Sincronización** en todas las pantallas (verde al día, rojo pendiente con importación directa del JSON más actual), revisión automática al abrir la app y cada X minutos configurables en *Administración*, y sellos `Europe/Madrid` (CET/CEST).
- **Armarios ceñidos y respeto al tamaño manual + Cero puntos de unión solapados:** Recuadros de armarios ajustados sin espacio sobrante gigante, respeto estricto al tamaño redimensionado manualmente (`manualSize`), reserva única de puntos de unión (7 ranuras por cara, bloqueando reutilización al arrastrar extremos), ajuste fino al píxel en enlaces laterales (`NPort`), auto-ordenación automática al crear equipos nuevos, minimapa compacto expandible al pasar el ratón o pinchar, deshabilitado oscuro de *Con armarios* si no existen armarios y estado vacío claro si la planta aún no tiene dispositivos.
- **Inventario ordenable, desplegable de agrupaciones y selección bajo demanda:** Cuadros de selección ocultos por defecto (activables con *Seleccionar varios* para combinar o borrar en bloque), flechita desplegable `▸ / ▾` en dispositivos contenedores (`Trackers`), pregunta de alcance al borrar una agrupación y ordenación por columnas/desplegable.
- **44 iconos renovables/informáticos diferenciados + Cola acotada de Deshacer:** SVGs propios de Aerogenerador (mástil 3 palas), Placa solar inclinada, Muro Firewall, Switch industrial vs compacto, Router mini, Rack IT, Patch Panel, restauración individual de un solo icono, tarjetas compactas y aviso de *Deshacer* de 5 s con historial recuperable en *Administración* (máx. 15 acciones).
