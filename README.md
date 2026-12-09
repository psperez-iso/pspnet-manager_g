# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, aerogeneradores, direccionamiento IPv4/VLAN, esquemas de comunicaciones e importación/exportación Excel y PDF.

## Estado actual: Fase 5 Fix completada (v0.5.3 · Esquema IndexedDB v2)

Incluye todas las mejoras y correcciones de **Fase 5 Fix (`v0.5.3`)**:
- **Esquemas v5.3 (Simple, Sin Armarios y Con Armarios):**
  - **Modo Simple:** **52 Iconos Realistas 3D** (incluyendo *SAI / UPS* horizontal, *Tracker* monoeje, *RTU* como PC industrial, *Servidor SCADA / Plant SCADA*, servidores rack *Fujitsu, IBM, HP y DELL*, portátil, parabólica, CCTV, ODF de fibras y colores diferenciados), **4 puntos de unión** en equipos no-Switch, Switch sin restricciones VLAN, **todas las IPs visibles** al marcar *IPs*, y módulos alojados con conexión (**`iRMC` junto a `Hyper-V`**) unidos como un solo bloque inseparable cada uno con su línea.
  - **Descruce dinámico al mover equipos y Auto-ordenar manteniendo posiciones:** Permutación automática de ranuras de izquierda a derecha y escalonado planar para que las líneas nunca se crucen ni se pisen al desplazar equipos, márgenes interiores homogéneos en armarios evitando cabeceras, y nueva opción en *Auto-ordenar* para optimizar uniones respetando las posiciones actuales.
- **Nuevas Plantillas Inteligentes Excel (`ExcelJS`) con sincronización diferencial:**
  - **Plantilla de Red** con desplegable nativo en `Tipo*`, descargable **vacía** o **rellena con los datos de un parque existente**, y detección diferencial de **altas, modificaciones y bajas** (con código aleatorio manual de confirmación para eliminaciones).
  - **3 Plantillas de Instalaciones (*Eólica*, *Solar FV* y *SET*)** con desplegables nativos, campos numéricos (`Nominal Mw`, `Liberada Mw`, `Nº Aeros*`, `Nº CTs`, `Nº Trackers`), soporte `ALL` o lista en *Avifauna / Quirópteros* y desplegable `SI / NO` en *Cabecera*.
- **Administración, Instalaciones y Aerogeneradores:** Orden exacto de secciones con *Migraciones* fijo al final, restauración exclusiva de colores CIDR sin borrar reglas manuales, selector desplegable de parques en SET, botones emergentes de resumen de *Avifauna* y *Quirópteros*, avisos con botón *Cerrar* y desvanecimiento a los 30 s en Aerogeneradores, y protección anti-duplicado al deshacer borrados de aeros recreados manualmente.
