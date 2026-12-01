# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, su direccionamiento IPv4/VLAN, sus esquemas de comunicaciones y el apoyo al diagnóstico técnico local.

## Principios arquitectónicos

- **Cero instalaciones en tu equipo:** No necesitas instalar Node.js, npm, Git, bases de datos ni ningún programa en tu PC, ni para usar la aplicación ni para compilarla o probar cada fase.
- **100 % local en el navegador:** Toda tu información de trabajo se almacena únicamente en **IndexedDB** (`PSPnetManagerDB`) de tu navegador Chrome o Edge.
- **Sin servidor ni nube de datos:** GitHub aloja únicamente el código fuente estático y compila el frontal mediante GitHub Actions. Tus datos de instalaciones, IPs y esquemas **jamás** se suben a GitHub ni a ningún servidor externo.

## Estado actual: Fase 3 completada (v0.3.0)

Incluye las Fases 1 y 2 completas más:
- **Motor matemático IPv4/CIDR (`ipv4Engine.ts`):** Conversión bidireccional máscara decimal ↔ prefijo (`/0..32`), rechazo de máscaras discontinuas, normalización CIDR canónica, validación de gateway/rango/broadcast y resolución de color por prefijo más específico (*longest-prefix match*).
- **Redes CIDR y VLANs (`NetworksManagerPanel`):** Gestión por instalación de subredes con vista previa instantánea de máscara, broadcast y hosts útiles, VLAN ID/tag, zona/VRF (`PLANT`, `EXP`, `TSO`) y color propio opcional.
- **Interfaces físicas, virtuales y serie (`DeviceAddressingModal`):** Soporte de bocas Ethernet/fibra, interfaces virtuales `SVI`, subinterfaces `802.1Q`, gestión dedicada (`iRMC`), serie (`DLMS`/Modbus) y VSAT, con generador rápido en lote (`ETH1…ETHn`), ocultación individual y borrado seguro sin eliminar IPs.
- **Direccionamiento IPv4 múltiple y NAT:** Distinción clara entre IP local, adicional, corporativa NAT (`EXP`), telecontrol (`TSO`) con vínculo explícito a la IP local traducida e IP de gestión, sin inventar interfaces físicas ni bloquear colisiones reales de Excel (marcadas con alerta visual en inventario y Dashboard).
- **Reglas globales de color editables en Administración:** Edición, adición y restauración de reglas CIDR iniciales (`192.168.0.0/16` amarillo, `10.205.0.0/16` verde, `10.61.0.0/16` azul) propagadas en vivo.

## Cómo actualizar a la Fase 3 desde tu navegador (1 minuto)

1. Descomprime `pspnet-manager-fase3-web.zip` en una carpeta temporal de Windows.
2. En la raíz de tu repositorio de GitHub (`github.com`), pulsa **Add file → Upload files**.
3. Entra en la carpeta descomprimida `pspnet-manager`, selecciona todo su contenido interior y **arrástralo** al recuadro de subida de GitHub.
4. Pulsa el botón verde **Commit changes**, espera ~1 minuto a que la pestaña **Actions** marque todo en verde y recarga tu enlace de GitHub Pages (`Ctrl + F5`).
