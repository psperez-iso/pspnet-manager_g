# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, su direccionamiento IPv4/VLAN, sus esquemas de comunicaciones y el apoyo al diagnóstico técnico local.

## Estado actual: Fase 4 Fix v3 completada (v0.4.3)

Incluye todas las mejoras de las Fases 1–4 y las ampliaciones de **Fase 4 Fix v3**:
- **Doble vista de esquema independiente (`Con armarios` / `Sin armarios`):** Dos disposiciones independientes sobre el mismo inventario para ordenar cada vista de la forma más limpia sin alterar la otra.
- **Trazado ortogonal de mínimas curvas y centrado del Armario / Switch predominante:** Evita pisar cajas intermedias, centra el armario y el dispositivo con más conexiones y permite activar/desactivar el **Autoajuste de líneas al mover elementos**.
- **Redimensionado manual y reconexión de extremos:** Los cuadros de **Armarios** y la **Barra Switch** se pueden agrandar, estrechar o hacer más cuadrados/rectangulares arrastrando sus bordes; los extremos de las líneas se pueden pinchar y arrastrar a cualquier otro punto, y **Auto-ordenar** pregunta si deseas respetar tus puntos manuales o recalcularlos.
- **Bocas en línea (`eth 1`, `com 1`), `iRMC` con cable propio y Conversores (`NPort`):** Cápsulas de puerto pegadas a cada equipo sobre la propia línea, cable independiente para tarjetas `iRMC` integradas en `Hyper-V`, desplegable de tipo (`ETH 1–48`, `Fibra` en **rosa**, `COM RS-485/232 1–10` y elementos no-red en **gris**, más escritura manual libre) y botón **Quitar sugerencias**.
- **Exportación PDF del Esquema en 1 página horizontal A4 + Exportación Excel/PDF en Inventario:** Botón **PDF 1 pág.** en Esquemas y exportador multicriterio en Inventario (Excel bruto ordenado `.xlsx` e Informe PDF profesional con selección de alcance y columnas).
