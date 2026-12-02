# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, su direccionamiento IPv4/VLAN, sus esquemas de comunicaciones y el apoyo al diagnóstico técnico local.

## Estado actual: Fase 4 Fix v4 completada (v0.4.4)

Incluye todas las funcionalidades acumuladas hasta **Fase 4 Fix v4**:
- **Comprobación en Inicio de copia JSON más actual en tu PC:** Vincula una carpeta local en Chrome/Edge o compara cualquier `.json` para saber si hay cambios más recientes y actualizar la web en un clic.
- **Modo Visualización limpio vs Modo Edición en Esquemas:** En Visualización desaparecen todos los puntos/círculos de unión y los botones que alteran el plano (igual que al exportar el PDF).
- **Disposición horizontal apaisada (`bien.pdf`), botón «Ajustar» e `iRMC` profundo:** Auto-ordenación horizontal con Switch Barra central, satélites próximos, equipos sin conexión abajo (con check mostrar/ocultar), botón **Ajustar** que endereza líneas respetando tu estructura, auto-expansión de armarios al mover equipos dentro y trazo directo hasta la sub-caja de `iRMC` sin cruzar por detrás de `Hyper-V`.
- **Duplicación masiva (`1–200`) y Cuadros contraídos para series (`Trackers`):** Al duplicar pregunta cuántas copias crear de una sola vez y permite combinar series (o agrupa automáticamente ≥4 hojas iguales) en un cuadro contraído con una sola línea y ventana emergente de detalle.
- **36 iconos renovables/redes, separación `UCS` / `RTU` / `PLC` y Colores en uso:** Galería visual clicable en Administración (Aerogenerador, Solar FV, Hidro, SET, BESS, UCS, RTU, PLC…), edición del nombre y color de texto del tipo y selector rápido de todos los colores en uso en la app.
