# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, aerogeneradores, direccionamiento IPv4/VLAN, esquemas de comunicaciones e importación/exportación Excel y PDF.

## Estado actual: Fase 5 Fix completada (v0.5.1 · Esquema IndexedDB v2)

Incluye todas las mejoras y correcciones de **Fase 5 Fix (`v0.5.1`)**:
- **Dashboard diseñable visualmente y tarjetas interactivas:** Diseñador con miniaturas visuales (KPIs numéricos arriba, gráficas y descriptivas en medio, sistema abajo), tarjetas clicables de **Avifauna** (ave) y **Quirópteros** (murciélago) con exportación Excel/PDF contextual y fecha de última copia junto a *Sincronización*.
- **Sincronización avanzada y Deshacer global acotado:** Informe emergente **«Ver más»** con auditoría comparativa elemento a elemento, etiqueta `SINCRONIZADO · fichero.json` auto-evanescente a los 5 s y botón superior **«Deshacer cambio»** en toda la app con límite de memoria.
- **Sincronización bidireccional Instalaciones ↔ Aerogeneradores, SET y Fotovoltaica:** Selector emergente por checks de aeros para Avifauna (con bloqueo cruzado Auto/Manual) y Quirópteros, tecnólogos manuales y de fauna con papelera, SET de cabecera/evacuación, campos FV (*CTs, Inversores, StringBox, Trackers, Paneles*), Drag & Drop de equipos entre armarios y colores editables por tipología de planta.
- **Esquemas v5.1:** **3 modos 100 % independientes** (*Con armarios*, *Sin armarios* y *Simple*), **validación y bloqueo independiente por modo** (equipos nuevos colocados abajo con aviso cerrable), **Switch Multi-VLAN** de 8 ranuras sin caer en la divisoria, restricción estricta de puntos por VLAN, redimensionado libre a lo ancho, centrado proporcional de armarios y **PDF en fondo gris claro neutro profesional sin parpadeo en la web**.
