# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, su direccionamiento IPv4/VLAN, sus esquemas de comunicaciones y el apoyo al diagnóstico técnico local.

## Principios arquitectónicos

- **Cero instalaciones en tu equipo:** No necesitas instalar Node.js, npm, Git, bases de datos ni ningún programa en tu PC, ni para usar la aplicación ni para compilarla o probar cada fase.
- **100 % local en el navegador:** Toda tu información de trabajo se almacena únicamente en **IndexedDB** (`PSPnetManagerDB`) de tu navegador Chrome o Edge.
- **Sin servidor ni nube de datos:** GitHub aloja únicamente el código fuente estático y compila el frontal mediante GitHub Actions. Tus datos de instalaciones, IPs y esquemas **jamás** se suben a GitHub ni a ningún servidor externo.

## Estado actual: Fase 2 completada (v0.2.0)

Incluye todo lo validado en la Fase 1 más:
- **Instalaciones completas:** Alta, edición completa en ficha modal, baja en cascada con confirmación, búsqueda/filtros por tipo y estado documental, **campos ampliables personalizados**, vista rápida de dispositivos/ubicaciones/IPs y degradación automática segura de `Validado` a `Pendiente de revisión` conservando snapshot previo.
- **Ubicaciones, armarios y agrupaciones (`groups`):** Gestión jerárquica (`Subestación SET ▸ Armario SCADA`, `CT`, `PB`, `Power Station`, `Nube`), prevención de ciclos, ocultación y borrado seguro sin eliminar los dispositivos contenidos.
- **Inventario completo de dispositivos (`devices`):** CRUD manual prioritario con **UUIDs internos estables**, **nombres repetidos permitidos** (con indicador de homónimos y acción rápida de **Duplicar**), jerarquía de chasis/virtualización (`parentDeviceId` sin ciclos), campos ampliables personalizados, **ocultar/mostrar sin borrar** y filtrado multicriterio instantáneo.
- **Conservación total de datos de Fase 1:** Mantiene `CURRENT_SCHEMA_VERSION = 1`, por lo que al actualizar en GitHub Pages conservarás todas las instalaciones y preferencias que ya hubieras creado en tu navegador.

## Cómo actualizar a la Fase 2 desde tu navegador (1 minuto)

1. Descomprime `pspnet-manager-fase2-web.zip` en una carpeta temporal de Windows.
2. En tu repositorio de GitHub (`github.com`), pulsa **Add file → Upload files** (o usa `github.dev` si lo prefieres).
3. Entra en la carpeta descomprimida `pspnet-manager`, selecciona su contenido interior y **arrástralo** al recuadro de subida de GitHub.
4. Pulsa el botón verde **Commit changes**.
5. Espera ~1 minuto a que termine en verde la pestaña **Actions** y recarga tu enlace de GitHub Pages (`Ctrl + F5`).
