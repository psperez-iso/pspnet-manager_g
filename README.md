# PSPnet Manager

Aplicación web **local-first**, individual y estática en español para gestionar el inventario de instalaciones renovables, su direccionamiento IPv4/VLAN, sus esquemas de comunicaciones y el apoyo al diagnóstico técnico local.

## Principios arquitectónicos

- **Cero instalaciones en tu equipo:** No necesitas instalar Node.js, npm, Git, bases de datos ni ningún programa en tu PC, ni para usar la aplicación ni para compilarla o probar cada fase.
- **100 % local en el navegador:** Toda tu información de trabajo se almacena únicamente en **IndexedDB** (`PSPnetManagerDB`) de tu navegador Chrome o Edge.
- **Sin servidor ni nube de datos:** GitHub aloja únicamente el código fuente estático y compila el frontal mediante GitHub Actions. Tus datos de instalaciones, IPs y esquemas **jamás** se suben a GitHub ni a ningún servidor externo.

## Cómo publicar y probar desde el navegador (0 instalaciones en tu PC)

1. Entra en [github.com](https://github.com) desde tu navegador y crea un repositorio nuevo (por ejemplo `pspnet-manager`, sin archivos reales de datos).
2. En el repositorio recién creado, ve a **Settings → Pages** y en **Build and deployment → Source** selecciona **GitHub Actions**.
3. Abre la página principal de tu repositorio en el navegador y pulsa la tecla punto (`.`) de tu teclado: se abrirá el editor web **`github.dev`** directamente en el navegador sin instalar nada.
4. Descomprime el archivo ZIP de la fase en una carpeta temporal de tu PC y **arrastra el contenido interior de `pspnet-manager/`** (incluyendo `.github`, `src`, `public`, `tests`, `package.json`, `index.html`, etc.) al panel izquierdo de archivos de `github.dev`.
5. En el icono lateral de **Source Control** (ramificación) de `github.dev`, escribe un mensaje (ej. `Fase 1`) y pulsa **Commit & Push**.
6. Vuelve a tu repositorio en `github.com`, entra en la pestaña **Actions** y verás cómo en ~1 minuto se ejecutan solos:
   - Verificación estricta de TypeScript (`typecheck`).
   - Batería de pruebas automatizadas (`Vitest` + `fake-indexeddb`).
   - Compilación y publicación automática en `https://<tu-usuario>.github.io/<tu-repositorio>/`.
7. Abre esa URL de GitHub Pages en tu navegador habitual: ya puedes probar la persistencia creando instalaciones, cambiando el tema y cerrando/abriendo el navegador.
