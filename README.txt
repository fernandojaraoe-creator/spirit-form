SPIRIT – BY RAMA  |  0.7.0
Guía de instalación y uso local

Esta versión parte del ZIP Spirit International Solutions 0.6.1. El servidor
usa TypeScript, Node.js 24, Fastify y SQLite. La interfaz usa módulos de
JavaScript y CSS sin compilación previa. No necesitás instalar Python.

ANTES DE EMPEZAR

1. Cerrá la versión anterior y guardá una copia privada de su carpeta completa.
2. Extraé el ZIP nuevo en otra carpeta con permisos de escritura. No reemplaces
   archivos de la instalación anterior.
3. Para conservar candidatos, documentos, historial y auditoría, creá la carpeta
   data dentro de la nueva instalación y COPIÁ ahí data/spirit.sqlite3 de la
   versión cerrada. Para conservar la misma contraseña, copiá también
   data/admin_auth.json. No copies admin_password.txt. Hacé esto antes del
   primer inicio. Si empezás de cero, omití este paso.
4. Las bases son independientes. Los cambios posteriores no se sincronizan.
   La copia abre el esquema existente y agrega un índice de búsqueda. También
   conserva la recuperación de archivos de la versión 0.4. Los mensajes .eml
   y las exportaciones antiguas quedan en la carpeta anterior.
5. Instalá Node.js 24 LTS (24.11 o posterior) con npm desde https://nodejs.org/.
   La primera instalación necesita conexión a Internet para las dependencias.

INICIO EN WINDOWS

• En la PC, abrí Iniciar_Windows.bat y dejá la consola abierta.
• Para probar el registro desde un celular, usá Iniciar_Red_Local.bat en su
  lugar. Ingresá la IPv4 privada de la PC que muestra ipconfig. Permití el
  acceso solo en redes privadas de confianza y conectá ambos equipos a la
  misma red. No abras los dos iniciadores a la vez.
• Para detener la aplicación, presioná Ctrl+C en la consola.
• Si falta admin_auth.json, la consola genera una contraseña y la muestra una
  sola vez. Guardala en privado. Para cambiarla, cerrá el servidor, ejecutá
  Restablecer_Contrasena.bat y volvé a iniciar.

DIRECCIONES

Registro en la PC       http://127.0.0.1:8000/registro
Panel en la PC          http://127.0.0.1:8000/admin
Registro por Wi-Fi      http://IP_PRIVADA:8000/registro

Reemplazá IP_PRIVADA por la dirección de la PC. El acceso administrativo y
los documentos siguen limitados a la PC principal, incluso en modo de red.
Para revisar las tarjetas del panel, reducí el ancho de la ventana en esa PC.

CONFIGURACIÓN

• Para activar «Ir a la web de Spirit», editá config.json, escribí la URL
  completa entre las comillas de webUrl y reiniciá. En blanco, el botón
  queda inactivo. SPIRIT_WEB_URL tiene prioridad sobre config.json.
• Los iniciadores de Windows desactivan SMTP. Los correos de bienvenida y
  de candidatos quedan como archivos .eml en data/outbox. Se genera uno por
  candidato y se pueden indicar varias direcciones separadas por comas.
• Desde la terminal se conservan SPIRIT_RECIPIENTS o SPIRIT_RECIPIENT y
  el destinatario predeterminado de la versión anterior. Verificá siempre
  los destinos antes del envío. La configuración SMTP requiere
  SPIRIT_ENABLE_SMTP=1 y SMTP_HOST. Se admiten SMTP_PORT (465 con TLS, otros
  con STARTTLS), SMTP_USER, SMTP_PASSWORD y SMTP_FROM. Usá variables de
  entorno privadas. No guardes credenciales en el ZIP ni en el repositorio.
• SPIRIT_PORT modifica el puerto en la terminal. Para la red local usá
  SPIRIT_HOST=0.0.0.0 y SPIRIT_PUBLIC_URL con la URL privada completa de
  la PC, incluido el mismo puerto. El valor predeterminado de SPIRIT_HOST
  es 127.0.0.1. No publiques este servidor en Internet.

USO DEL PANEL

• El contador muestra el total activo y se actualiza cada cinco segundos.
  La lista se consulta en páginas de 20. Para actualizar la lista, usá Buscar.
• Elegí una o más profesiones, niveles de alemán o países de residencia.
  Las opciones del mismo campo se suman. Entre campos se exige que se cumplan
  todos los filtros. El nombre admite varios términos y omite los acentos.
• La casilla general marca la página actual. Podés sumar candidatos de otras
  páginas. Buscar, Limpiar y completar el envío reinician la selección.
• El nombre o el menú de tres puntos abre la ficha. Desde ahí podés descargar
  documentos o enviar solo ese registro. La tabla también ofrece descarga
  directa. La cancelación requiere confirmación y elimina los datos y archivos
  del registro activo. Los envíos previos quedan desvinculados.
• El historial permite descargar todos los envíos en Excel y vaciar solo el
  historial previa confirmación. Enviar conserva activos a los candidatos.
• El registro exige un CV y consentimiento. El nombre del título y el archivo
  de título son opcionales. Cada adjunto admite hasta 8 MB en PDF, DOC, DOCX,
  JPG, JPEG o PNG. Se mantiene el enlace personal de autocancelación.

TERMINAL Y DESARROLLO

Desde la carpeta que contiene package.json, para instalar e iniciar ejecutá

    npm ci --omit=dev --ignore-scripts
    npm start

Para restablecer la contraseña con el servidor detenido, usá npm run reset-password.
Para las pruebas, instalá también las dependencias de desarrollo con npm ci.
Ejecutá npm run check, npm test y npm run test:ui. Para la última prueba usá
npx playwright install chromium o configurá CHROMIUM_PATH con el navegador.
Los tests crean y eliminan su propia base temporal y usan correo local.

La rama spirit-by-rama deriva de original-v0.6.1. Si descargaste el archivo
Git opcional, podés recuperar las dos referencias con el siguiente comando

    git clone -b spirit-by-rama Spirit-by-rama.bundle Spirit

SEGURIDAD Y ALCANCE

La aplicación sigue siendo una demostración local. Usá datos de prueba.
Mantiene una sesión de 30 minutos, contraseña con PBKDF2-HMAC-SHA256,
límite de cinco intentos en cinco minutos, cookies HttpOnly y SameSite Strict,
controles de origen, CSRF y auditoría. HTTP no cifra el tráfico local. La base,
los correos y las copias no se cifran automáticamente. Las comprobaciones de
formato de los adjuntos no sustituyen un antivirus. Cancelar un registro no
elimina correos, descargas o copias previas. Mantené data fuera de carpetas
compartidas y no expongas el puerto a Internet.
