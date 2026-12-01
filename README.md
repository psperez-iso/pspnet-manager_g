# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, su direccionamiento IPv4/VLAN, sus esquemas de comunicaciones y el apoyo al diagnóstico técnico local.

## Principios arquitectónicos

- **Cero instalaciones en tu equipo:** No necesitas instalar Node.js, npm, Git, bases de datos ni ningún programa en tu PC, ni para usar la aplicación ni para compilarla o probar cada fase.
- **100 % local en el navegador:** Toda tu información de trabajo se almacena únicamente en **IndexedDB** (`PSPnetManagerDB`) de tu navegador Chrome o Edge.
- **Sin servidor ni nube de datos:** GitHub aloja únicamente el código fuente estático y compila el frontal mediante GitHub Actions. Tus datos de instalaciones, IPs y esquemas **jamás** se suben a GitHub ni a ningún servidor externo.

## Estado actual: Fase 4 completada (v0.4.0)

Incluye las Fases 1, 2 y 3 completas más el **Editor Visual de Esquemas de Red (`@xyflow/react`)**:
- **Sincronización 100 % única fuente de verdad:** Inventario y esquema leen y editan exactamente los mismos registros en IndexedDB (doble clic o acciones en el nodo abren la misma ficha y direccionamiento del equipo).
- **Nodos multipuerto, barras VLAN y enlaces con etiquetas en ambos extremos:** Bocas `ETH1..n` conectables arrastrando con el ratón, etiquetas de interfaz en ambos extremos (`Eth 1` ↔ `Eth 3`), barras horizontales de segmento VLAN coloreadas (estilo Saso Plano) y distinción visual clara entre enlaces **Confirmados**, **Sugeridos** (con botón de confirmación explícita) y **Pendientes de validar**, sin inventar jamás conexiones por pertenencia a subred.
- **Agrupaciones plegables y capas no destructivas:** Contenedores visuales de armarios/subestaciones/CT plegables y ocultables, más selectores rápidos para mostrar/ocultar VLANs, interfaces, IPs NAT y enlaces sugeridos sin borrar información.
- **Operaciones avanzadas de edición:** Selección múltiple (`Shift + clic`) y movimiento conjunto, **Deshacer / Rehacer** (`Ctrl+Z` / `Ctrl+Y`), **Copiar / Pegar** (`Ctrl+C` / `Ctrl+V`), buscador con centrado automático en el nodo, hover contextual con retardo configurable, **Auto-ordenar** jerárquico bajo confirmación, **Tabla auxiliar** sincronizada con columnas configurables y persistencia automática de coordenadas y viewport (`pan`/`zoom`).

## Cómo actualizar a la Fase 4 desde tu navegador (1 minuto)

1. Descomprime `pspnet-manager-fase4-web.zip` en una carpeta temporal de Windows.
2. En la raíz de tu repositorio de GitHub (`github.com`), pulsa **Add file → Upload files**.
3. Entra en la carpeta descomprimida `pspnet-manager`, selecciona todo su contenido interior y **arrástralo** al recuadro de subida de GitHub.
4. Pulsa el botón verde **Commit changes**, espera ~1 minuto a que la pestaña **Actions** marque todo en verde y recarga tu enlace de GitHub Pages (`Ctrl + F5`).
