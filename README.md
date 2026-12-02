# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, su direccionamiento IPv4/VLAN, sus esquemas de comunicaciones y el apoyo al diagnóstico técnico local.

## Estado actual: Fase 4 FIX completada (v0.4.1)

Incluye todas las mejoras solicitadas sobre las Fases 1–4:
- **Esquemas sin solapamientos, Switch Barra y Nodos Unificados:** Unificación visual de equipos alojados (`Hyper-V` + `Core` + `iRMC` en una sola tarjeta), Switches principales representados como barra horizontal de conmutación, puntos de unión distribuidos en los 4 lados (20 ranuras perimetrales), botón **Unir red auto** (vía Switch en misma red y vía Firewall con etiqueta `NAT` entre redes distintas), **arrastre solidario de armarios** con todos sus equipos interiores y modo **Recuadro** de selección múltiple.
- **Tabla de direccionamiento redimensionable + Excel:** Orden por defecto `Equipo | IP CORP / NAT | Gateway | IP LOCAL`, agrandar/arrastrar esquina para cambiar tamaño y botón **Excel** para descargar `.xlsx`.
- **Leyendas, Gateway asistido, IPs duplicadas clicables y Puertos ETH con avisos:** Botón **Leyenda de campos**, `IP corporativa / NAT` en primer lugar, selector de Gateway desde Routers/Firewalls existentes, botones directos a equipos que comparten IP duplicada, conexión directa de bocas ETH desde la ficha del dispositivo y estados coloreados (*Confirmado / Sugerido / Pendiente*) también en cada puerto ETH.
- **Iconos personalizables y Columnas de Inventario:** Rol **Tecnólogo**, iconos editables por equipo y por defecto en Administración (incluyendo **subir imagen propia**), iconos en Inventario con check mostrar/ocultar, reordenación manual de columnas e IDs técnicos ocultos por defecto.
- **Seguridad en borrados, Deshacer global, Espacio IndexedDB y Reset Total:** Confirmación en todo borrado, **código numérico aleatorio de 4 cifras** al borrar instalaciones/dispositivos o ejecutar **Resetear todo a cero**, barra inferior **Deshacer borrado** y herramientas de limpieza de espacio en Administración.
