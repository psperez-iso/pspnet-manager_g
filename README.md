# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, aerogeneradores, direccionamiento IPv4/VLAN, esquemas de comunicaciones e importación/exportación Excel y PDF.

## Estado actual: Fase 5 completada (v0.5.0 · Esquema IndexedDB v2)

Incluye todas las funcionalidades acumuladas hasta **Fase 5**:
- **Pestaña dedicada «Aerogeneradores» y Ficha Eólica Avanzada:** Inventario propio de máquinas (parque, nº máquina, tecnólogo, modelo, PLC, versión SW y versión Alarmas con duplicado masivo y exportación Excel/PDF), además de Potencia Nominal/Liberada (MW), múltiples tecnólogos, **Avifauna** (Automática/Manual por aeros o todos) y **Quirópteros** (Automático) en Instalaciones.
- **Esquemas v5.0 (Switch Multi-VLAN, Vista Simple y PDF Claro/Oscuro):** Switch bicolor/multicolor por VLAN conectando cada equipo al tramo del color de su subred, nueva vista **Simple** (solo iconos y líneas) con checks auto-ordenables (*Armarios, Nombres, IPs, ETH/Texto en líneas, VLANs, NAT*), coexistencia de `NAT` + `eth` en ambos extremos, líneas limpias en combinados, pregunta en **Ajustar** para ceñir armarios, márgenes holgados en armarios, eliminación de equipos desde el esquema y descarga **PDF Claro profesional / PDF Oscuro**.
- **Sincronización con desglose de discrepancias y desplegable de carpeta:** Detección estructural exacta del motivo y número de diferencias (dispositivos, IPs, esquemas, aerogeneradores…), selector de todos los JSON disponibles en la carpeta vinculada con el más reciente marcado por defecto y búsqueda manual en otro directorio.
- **Resúmenes interactivos e Importador Excel/CSV con plantillas:** Ventanas emergentes interactivas al pulsar sobre el nombre de un parque o sobre los recuadros de Inventario (*Dispositivos, Armarios, IPs, Redes*), creación manual de nuevos iconos/tipos de dispositivo (incluyendo *CC Centro de Control* y *Red de Aeros*), color editable para cuadros combinados e **Importador asistido Excel/CSV** en `/importaciones`.
