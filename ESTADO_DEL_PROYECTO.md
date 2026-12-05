# Estado del proyecto

Resumen para retomar el trabajo (personas o agentes). Actualizado: **11 de noviembre de 2026**.

> **El repositorio es público.** Nunca escribir aquí claves, tokens, cadenas de conexión ni IDs de cuenta.
> Solo se nombran las variables y dónde están guardadas.

## Qué es

App web en Flet para un departamento legal:

- **Plantillas en Word/PDF:** informes, solicitudes y reportes de audiencia. **Solo las ven las cuentas que las tienen activadas** (hoy: Gregorio).
- **Historial de expedientes**, que va con las plantillas.
- **Inicio de sesión:** con Google para clientes (prueba gratis) y con usuario y contraseña para el administrador.
- **Sección Jurisprudencia:** un chat RAG que responde preguntas con sentencias reales de la Suprema Corte de Justicia (Boletín Judicial), con los artículos de la Ley 108-05 y sus reglamentos y con los documentos que sube cada usuario, con citas y un análisis.

El primer usuario real es un abogado del área **Inmobiliario (Tierras)**, que es el "cliente beta", pero el buscador cubre **todas las materias**.

**Regla del dueño:** todo gratis hasta tener clientes. No proponer servicios de pago ni pesados sin preguntar.

## Dónde corre cada cosa

| Pieza | Servicio | Detalle |
|---|---|---|
| Web | **Render**, plan gratis | **El despliegue es manual:** después de cada push a `master` hay que entrar a Render → **Manual Deploy → Deploy latest commit**. Después de cambiar variables, **Restart service**. Dominio propio: **papinianord.com** (comprado en Hostinger, vence 19 nov 2029; DNS: `A @ → 216.24.57.1`, `CNAME www → …onrender.com`), con `APP_URL=https://papinianord.com`; la dirección `…onrender.com` redirige al dominio. Se duerme sin uso: de 7 a. m. a 7 p. m. (RD) una tarea de cron-job.org visita `/` para que no se duerma |
| Usuarios, sesiones e historial | **Neon**, proyecto `solicitudes-legales` | Variable `DATABASE_URL`. No tocar |
| Jurisprudencia | **Neon**, 5 proyectos en AWS US East 2 (Ohio) | `jurisprudencia-rd` (principal: solo documentos de usuarios) y `jurisprudencia-archivo-1` a `-4` (Boletín) |
| Carga del Boletín | **GitHub Actions**, `.github/workflows/boletines.yml` | Todos los días a las 5:00 a. m. (RD); GitHub la atrasa a veces varias horas. También a mano: *Actions → Cargar boletines → Run workflow* |
| Carga de leyes | **GitHub Actions**, `.github/workflows/leyes.yml` | Solo a mano: *Actions → Cargar leyes → Run workflow*. Se puede repetir sin duplicar |
| Huellas atrasadas | **Kaggle**, GPU gratis | Una sola vez: `kaggle/huellas.ipynb` (ver abajo) |
| Respuestas de la IA | **Groq** | `openai/gpt-oss-120b` redacta y `openai/gpt-oss-20b` prepara las búsquedas |
| Huellas (vectores), y respaldo de la IA | **Cloudflare Workers AI** | `@cf/qwen/qwen3-embedding-0.6b` (1024 dimensiones). Si Groq llega a su límite, responde `@cf/openai/gpt-oss-120b`. Plan gratis: 10.000 neuronas por día |
| Entrar con Google | **Google Cloud**, pantalla de consentimiento | **En producción** desde el 19 nov 2026, con el nombre Papiniano. Pide solo `openid email profile`, así que no hace falta la revisión de Google; subir un logo sí la exigiría |

### Variables (solo los nombres)

| Dónde | Variables |
|---|---|
| Render → Environment | `DATABASE_URL`, `JURIS_DATABASE_URL` (todas las bases de jurisprudencia en una, la principal primero), `IA_API_KEY`, `CF_ACCOUNT_ID`, `CF_API_TOKEN`, `CODIGO_INSTALACION`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PRIETO_API_TOKEN` (opcional: la clave de la API de seguimiento), `CALENDARIO_GOOGLE` (opcional: `todos` cuando Google apruebe el permiso del calendario; sin ella, «Conectar con Google Calendar» lo ve solo el administrador) |
| GitHub → Settings → Secrets → Actions | `JURIS_DATABASE_URL` (principal), `JURIS_ARCHIVO_URLS` (los 4 archivos), `CF_ACCOUNT_ID`, `CF_API_TOKEN` |
| Kaggle → Add-ons → Secrets | `JURIS_URLS` (todas las bases, igual que en Render) |

- Las cadenas de Neon se pueden pegar con el nombre del proyecto delante: el código toma solo lo que empieza en `postgresql://`.
- Usar la conexión **directa**, no la `-pooler`.
- Un secreto de GitHub no se puede leer ni completar: para agregar una base hay que volver a pegar **todas** las cadenas.

## Cuentas y planes (`cuentas.py`)

- **Planes:** `activo` (cuentas creadas por el administrador), `beta` (ilimitado y gratis: el abogado), `prueba` (7 días desde el 13 nov, antes 5 y 14, y 20 preguntas por día, variables `PRUEBA_DIAS` y `PRUEBA_PREGUNTAS_DIA`), `basico` (20 preguntas por día y 3 escritos por mes, sin modelos ni documentos propios; `BASICO_PREGUNTAS_DIA` y `BASICO_ESCRITOS_MES`), `activo` también es el plan Abogado y el de las oficinas (50 preguntas por día y 30 escritos por mes; `ABOGADO_PREGUNTAS_DIA` y `ABOGADO_ESCRITOS_MES`; la prueba tiene los escritos del Abogado) y `vencido`. **Los administradores no tienen topes** (`servidor._plan_topes`). Los escritos que se cuentan son los nuevos (`uso.escritos`, por día; el tope suma el mes): cambiar el que ya está no cuenta.
- **Google:** quien entra por primera vez queda en `prueba`. Si el administrador le pone un correo a una cuenta existente (panel **Usuarios**), con ese Gmail entra a esa misma cuenta.
- **Plantillas:** casilla **"Ve las plantillas de solicitudes"** por cuenta, en el panel Usuarios. Sin ella, la cuenta entra directo a Jurisprudencia, sin pestañas ni historial. Las cuentas nuevas la traen apagada. Se aplica cuando la persona vuelve a entrar.
- Las preguntas se cuentan por día en la tabla `uso`.
- **Tema de colores:** cada cuenta guarda el suyo en `usuarios.tema` (lo elige en Apariencia).

## Expedientes y Agenda (`expedientes.py`, 18 nov)

- **Qué son:** un expediente es la carpeta de un caso (cliente, asunto, número, tribunal, contraparte, quién lo lleva, notas, activo o cerrado). La agenda son las fechas: audiencia, plazo, reunión u otro, de un expediente o sueltas (`fecha` AAAA-MM-DD; `hora` HH:MM o vacía si es todo el día). Pantallas: `web/src/pages/expedientes.tsx` (lista y `/expedientes/:id`), `agenda.tsx` (el mes y las próximas fechas por día) y `components/agenda.tsx` (lo que comparten).
- **Las tablas se llaman `casos`, `agenda` y `caso_documentos`.** Ojo: **`expedientes` ya es la tabla del historial de reportes de audiencia** (`historial.py`), en la misma base; por eso la de los expedientes nuevos se llama `casos`. `conversaciones.expediente_id` guarda en qué caso está cada conversación. Se crean con las de `cuentas.py` (`_MIGRACIONES`).
- **Quién ve qué:** en una oficina (plan Despacho) los expedientes y la agenda son de la oficina: todos sus abogados los ven y los cambian, y cada cosa dice quién la lleva. Sin oficina, cada abogado ve solo lo suyo. Si un abogado sale de la oficina, lo de la oficina se queda en ella; si se cierra la oficina, cada cosa vuelve a quien la creó (`cuentas.borrar_oficina`).
- **Las conversaciones y los documentos siguen siendo de cada abogado:** un expediente muestra solo los que guardó en él el abogado que lo mira. En el chat, el botón **Expediente** guarda la conversación (con su escrito) en un caso; «Consultar a Papiniano sobre este caso» (`/papiniano?expediente=ID`) abre una conversación nueva que queda guardada en él. Los documentos se eligen de la Biblioteca (están en la otra base: `caso_documentos` solo guarda el enlace, y se esconden los que se borraron allá).
- **Ley 172-13:** los datos del caso se guardan en la base de Papiniano y **no se le mandan a la IA**: al consultar desde un expediente, Papiniano recibe solo la pregunta. No hay campo de cédula. La página de Privacidad lo dice.
- **Planes:** todos menos el Básico (`servidor.con_expedientes`, 403 con aviso para pasar al plan Abogado). En la página pública el Básico dice que no los trae.
- **Escritorio:** la tarjeta **Esta semana** (las fechas de los próximos 7 días); las cuentas con plantillas siguen viendo además las audiencias del historial de reportes.
- **Topes:** 2.000 expedientes y 5.000 fechas por oficina o abogado (la base gratis es chica).
- **La agenda en el calendario del celular (`calendario.py`, 5 dic):** en la Agenda, «Pasarla a su calendario» (`components/conectar-calendario.tsx`) le da a cada abogado un enlace secreto suyo, `/api/calendario/<clave>.ics` (`usuarios.calendario`, 32 bytes al azar; `cuentas.clave_calendario`). Se suscribe una vez y su calendario lo vuelve a leer solo:
  - **Google Calendar:** el botón copia el enlace y abre «Agregar calendario → Desde URL» (`calendar.google.com/calendar/u/0/r/settings/addbyurl`); se hace desde una computadora (la app del celular no tiene esa opción) y después sale en el celular.
  - **iPhone o Mac:** `webcal://…` abre «Suscribirse».
  - **Outlook u otro:** copiar el enlace (no hay enlace directo documentado para Outlook).
  - Es de **una sola vía** y **tarda**: Google y Outlook lo leen cuando quieren (horas, hasta un día; el .ics pide cada hora, pero Google no hace caso). La ventana lo dice, y cada fecha dice «Se cambia en Papiniano».
  - Van las fechas desde 180 días atrás. Sin hora = todo el día; con hora, una hora (la agenda no guarda cuándo termina); hora de RD (UTC−4) pasada a UTC. En una oficina, `?mias=1` trae solo las que lleva él (la ventana lo elige; por defecto, las suyas).
  - **Se sigue leyendo aunque la prueba o el plan terminen** (solo una cuenta desactivada da 404): borrarle a un abogado sus audiencias del celular por no pagar a tiempo le puede costar una audiencia, y fechas nuevas no puede agregar sin plan.
  - **Sin el bloqueo por intentos fallidos:** los pedidos salen de las mismas direcciones de Google para miles de personas, y un enlace viejo pidiéndose a cada rato bloquearía a los demás. La clave larga es la protección.
  - **Ley 172-13:** allá se ve el título, la hora, el lugar, el cliente del expediente y las notas; la ventana lo dice. «Cambiar el enlace» hace uno nuevo y el anterior deja de servir.
- **Google Calendar al momento (`calendario_google.py`, 5 dic):** en la misma ventana, «Conectar con Google Calendar» reemplaza el pegar el enlace. Google le pide permiso y Papiniano crea en su Google un calendario aparte, **«Papiniano»**, donde cada cambio de la agenda llega en segundos (aviso un día y una hora antes; los de todo el día, a las 9:00 a. m. del día antes).
  - **Permiso:** solo `calendar.app.created` (crear calendarios propios y manejar sus eventos; no ve los otros). Es **sensible**: hay que pedirle a Google la verificación (gratis; los «restringidos» son los que piden auditoría pagada). **Mientras no la apruebe, solo lo ve el administrador** (`calendario_google.disponible`); al aprobarla, en Render `CALENDARIO_GOOGLE=todos`.
  - **En Google Cloud** (el mismo proyecto y cliente de «Entrar con Google»): activar **Google Calendar API**, y en la pantalla de consentimiento declarar el permiso `.../auth/calendar.app.created`. Usa la misma vuelta `/oauth_callback`: la cookie `google_para=calendario-mias|calendario-todas` la desvía a `_vuelta_calendario`, que vuelve a `/agenda?google=conectado|cancelado|error&motivo=<código>` (los mensajes están en `pages/agenda.tsx`, para que nadie arme un enlace que muestre otro texto).
  - **Tabla `calendario_google`:** el refresh token (sin cifrar: solo sirve con `GOOGLE_CLIENT_SECRET`, que está en Render y no en la base), el id del calendario, `mias`, `pasado` (cuándo se pasó todo) y `error` (lo que la ventana le muestra: API sin activar, permiso quitado…).
  - **Cada cambio** (crear, cambiar o borrar una fecha; cambiar o borrar un expediente) va de fondo (`BackgroundTasks` → `al_cambiar`): la pone o la quita en el calendario de cada abogado conectado que la ve (en una oficina, con «solo las mías», solo las que lleva él). Nunca demora ni rompe el guardar.
  - **Pasar todo** (`pasar_todo`): al conectar, con «Volver a pasar todo», al cambiar «solo las mías», y solo al abrir la Agenda si hace más de 6 horas (cubre entrar o salir de una oficina, lo que se cambió o borró allá, un cambio perdido por un reinicio). Va desde hace 30 días; cada evento lleva id `papiniano<id>` y una huella, así solo manda lo que cambió y no duplica. Lo que el abogado agregue a mano en ese calendario no se toca. Si borró el calendario allá, se crea otro.
  - **Desconectar:** borra el calendario «Papiniano» de su Google y le devuelve el permiso a Google (`/revoke`).
  - **Privacidad:** la política tiene la sección «Su agenda en su calendario», con la declaración de **Uso Limitado** que pide Google. Los registros solo llevan el número de la cuenta, nunca el contenido de las fechas.
- **Falta:** que Papiniano calcule los plazos (por ejemplo, un mes para apelar), con reglas en el código como las prestaciones; avisos por correo de lo que vence.

## Cómo funciona la jurisprudencia

Los archivos están en `jurisprudencia/`.

- **`buscador.py`: búsqueda híbrida en todas las bases a la vez**, con un hilo por base. Arma tres listas:
  - **Por número**, de sentencia o de expediente. Reconoce `SCJ-TS-25-1451` y también el formato viejo "núm. 10 del 27 de enero de 2021".
  - **Por palabras**, con el buscador de texto de PostgreSQL en español. Exige al menos 2 palabras importantes y quita las palabras comunes de la tabla `terminos_comunes`.
  - **Por significado**, con pgvector: índice HNSW binario y luego reordenado con el vector completo. **Solo encuentra los fragmentos que ya tienen huella.**

  Las tres se mezclan con RRF; el número pesa 3 veces. Salen como máximo 2 fragmentos por documento. Si una base falla, se busca en las demás.
- **`ia.py`, el chat:**
  - Un filtro sin IA (`parece_consulta`) contesta saludos y preguntas sobre el asistente ("¿ya funciona?") sin buscar.
  - `preparar_busqueda` mira la conversación y decide: **nueva** (reescribe la pregunta para que se entienda sola y arma 2–4 búsquedas), **seguimiento** ("explíquelo más simple": usa las mismas sentencias) o **no jurídica**.
  - `responder` recuerda los últimos 4 mensajes y responde así: respuesta directa, **Lo que dice la jurisprudencia** con citas [n] y **Análisis**. Usa solo las fuentes que sirven y borra las citas a fuentes que no existen. En la pantalla se muestran solo las sentencias citadas.
  - Si la IA no está, el mensaje dice qué claves ve el servidor (`estado()`); al arrancar también lo escribe en el log (`IA: Groq sí, Cloudflare sí`).
- **`basedatos.py`:**
  - Varias bases (`bases()`): primero la principal, después las de archivo.
  - Cada base se llena hasta `JURIS_LIMITE_MB` (850 MB por defecto); la principal hasta 650 MB, para dejar lugar a los documentos de los usuarios.
  - `tamano_final_mb` suma lo que van a ocupar las huellas que faltan (3,5 KB cada una) para decidir dónde cabe un mes.
- **`procesar.py`:**
  - Saca el texto: `pdftotext` si está instalado, si no `pypdf`, y `python-docx` para Word.
  - Detecta la ficha de la sentencia y la parte en fragmentos de ~400 palabras.
  - Calcula las huellas con prioridad: primero los documentos propios, después **Tierras e Inmobiliario**, después lo más nuevo.
- **`boletin.py`:** lee el Boletín. **El formato cambia según el año:**
  - Si el índice trae `|` (materia, recurso, decisión), corta con el índice (mayo 2025).
  - Si no, corta por la cabecera de cada sentencia en el cuerpo del PDF: "SENTENCIA DEL … NÚM. 10" (antes de 2022, la numeración vuelve a empezar en cada sala) o "NÚM. SCJ-PS-22-1765". En enero 2025 el número se repite arriba de cada página.
  - El nombre del archivo cambia de mayúsculas según el año (`MAYO.pdf`, `Mayo.pdf`, `junio.pdf`): `buscar_url()` prueba las tres.
- **`cargar_boletines.py`:**
  - Cuenta los meses **desde el último Boletín publicado** (la Suprema va atrasada más de un año; lo último publicado es agosto 2025). Carga los últimos 60 y **no borra nada**.
  - Cada mes va a la primera base donde cabe contando sus huellas futuras: primero las de archivo, la principal al final. Si todas están llenas, lo dice en el log.
  - Las huellas gastan como máximo 7.000 neuronas por día; después de calcularlas hace `VACUUM`, porque cada huella reescribe su fila.
- **Fuente:** `https://consultaglobal.blob.core.windows.net/boletines/Boletines/{AÑO}/{MES}.pdf`. Es público; la Ley 65-00, art. 41, permite reutilizar textos judiciales citando la fuente.

## Leyes y reglamentos (`jurisprudencia/leyes.py`, `cargar_leyes.py`)

- **Qué se carga:** la Ley 108-05 (texto de la recopilación de 2011, con los cambios de la Ley 51-07) y los 4 reglamentos de 2022: Tribunales (Res. 787-2022), Registro de Títulos (788), Mensuras Catastrales (789) y Regularización Parcelaria y Deslinde (790). **820 artículos, ~840 fragmentos**, unos 10–15 MB con vectores.
- **Fuentes oficiales:** ri.gob.do (la ley) y transparencia.poderjudicial.gob.do (los reglamentos). Las URL están en `NORMAS`.
- **Cómo se guarda:** cada artículo es un documento público (`origen = 'ley'`) en la **base principal**. `numero` = cómo se cita ("Ley 108-05, art. 81"), `titulo` = nombre del artículo, `sala` = nombre completo de la norma, `materia` = Inmobiliario (por eso sus vectores salen antes que el resto).
- **El lector:** cada norma dice dónde empieza y termina su articulado en el PDF (`desde` / `hasta`), porque los PDFs traen antes un índice y el de la ley trae además la Ley 51-07 y los reglamentos viejos de 2009. Un artículo empieza solo si su número sigue al anterior, así no se cuelan las referencias del texto. Probado con los 5 PDFs: no falta ningún artículo.
- **En la búsqueda:** "art. 81 de la Ley 108-05" o "artículo 12 del reglamento de mensuras" se buscan como número exacto (`leyes.citas`). Se guardan hasta 2 lugares para artículos de ley entre las fuentes, solo si vienen al caso. El chat agrega la sección **Lo que dice la ley**.
- **No se recalculan las palabras comunes de la principal** al cargar leyes: con solo leyes saldrían comunes "registro" o "inmueble".
- **Leyes comentadas (`OBRAS`, origen `doctrina`):** el dueño decidió cargar *La Ley 108-05 comentada por Registradores de Títulos* (Escuela Nacional de la Judicatura, 2022): 133 comentarios (principios + arts. 1–132), ~435 fragmentos, ~4 MB. Cada comentario tiene el mismo `numero` que su artículo ("Ley 108-05, art. 81"), así sale junto a la ley. **Licencia CC BY-NC-ND 4.0** (no comercial, sin derivadas): siempre se citan obra y autores, en pantalla solo salen extractos cortos y la IA lo resume sin copiar párrafos. Si la Escuela lo pide, se quita con `python cargar_leyes.py --quitar-comentarios`. Conviene pedirle permiso por escrito antes de cobrar. El dueño también decidió cargar el *Código Penal Comentado* (ENJ, 2026, misma licencia, `leyes/codigo-penal-comentado.pdf`): 393 artículos del nuevo Código Penal (Ley 74-25), cada uno con su texto y su comentario, se cita "Código Penal, art. N". El Código Penal anterior (1884) está como norma "Código Penal (derogado)" (481 artículos); "código penal anterior/derogado" en la pregunta apunta a ese. Falta el texto oficial consolidado de la Ley 74-25 con la Ley 44-26 (DGII bloquea la descarga automática).
- **Más leyes (8 nov), en la carpeta `leyes/` del repo** (PDFs que bajó el dueño; se abren en la app desde GitHub): Código Civil, Código de Procedimiento Civil, Código de Trabajo, Ley 189-11 (fideicomiso e hipotecas) y su modificación 338-21, Ley 82-25 (Bien de Familia), Ley 5038 (Condominios), Ley 675 (Urbanización y Ornato), Ley 176-07 (Municipios, PDF escaneado con errores de lectura), Ley 202-04 (Áreas Protegidas), Res. 517-2007 (Constancias Anotadas), Res. 82-2025 (modifica el Reglamento de Deslinde) y Res. 008-2020 del CPJ. ~5.000 fragmentos, ~35–40 MB. También la Ley 64-00 (Medio Ambiente): el dueño indicó que los artículos que faltan (79–115) fueron quitados; ese PDF tiene páginas repetidas y fuera de orden, por eso usa `orden_libre`. **No** se cargaron los libros comentados del Código Penal y de la Constitución.
- **Al volver a cargar**, lo que ya está con los mismos artículos no se toca (no se recalculan sus vectores).
- **Para cargar solo los libros:** *Actions → Cargar leyes* con la casilla "Solo los libros comentados" o `python cargar_leyes.py --solo-comentarios`.
- **Para agregar otra ley:** sumar una entrada en `NORMAS` (URL, `desde`, `hasta`, `alias`) y probar con `python cargar_leyes.py --probar`.

## Ver la página dentro de la app (`jurisprudencia/visor.py`)

- El botón **"Ver la página aquí"** de cada fuente abre una ventana con la página del PDF oficial tal como es (imagen), con flechas para pasar de página. Sirve para sentencias, leyes y comentarios; los documentos subidos por el usuario muestran su texto ("Leer aquí").
- Los PDFs del Boletín pesan cientos de MB y **no se descargan**: pikepdf (qpdf) lee a pedazos con HTTP Range solo el índice y los objetos de esa página, se arma un PDF de una página y pypdfium2 lo dibuja. Medido: ~2–3 s y ~3 MB la primera página de un mes, casi al instante las siguientes.
- Trampas medidas: pdfium solo, o qpdf con `inherit_page_attributes=True`, `pages.append` o `copy_foreign`, recorren todas las páginas y bajan el PDF entero (~100 s).

## Huellas con Kaggle (`kaggle/huellas.ipynb`)

- Calcula las huellas que faltan con el **mismo modelo abierto** que usa Cloudflare (Qwen/Qwen3-Embedding-0.6B) en la GPU gratis de Kaggle (30 horas por semana).
- **Comprobado:** las huellas salen iguales a las de Cloudflare (similitud 1,0000 en 40 de 40, y 12 de 12 recalculadas). Por eso se pueden mezclar, y las preguntas se siguen vectorizando con Cloudflare.
- Sin GPU no sirve: en un procesador tarda 8,6 s por fragmento (~860 horas para todo). Por eso no se hace en GitHub Actions.
- Antes de guardar, compara 64 huellas con las de Cloudflare y se detiene si no salen iguales. Solo toca el Boletín: los documentos de los usuarios no salen de Cloudflare.
- Guarda por tandas de 2.048 con `VACUUM` cada 5 tandas. **Si una base pasa de 990 MB, la deja ahí y sigue con la siguiente.** Si se corta, se vuelve a correr y sigue donde quedó.
- **Ya se corrió (8 nov 2026):** 352.178 huellas en 4 h 49 min con GPU T4 x2. Solo hace falta volver a correrlo si se carga mucho de golpe sin huellas.
- **Cómo correrlo:** crear un cuaderno en Kaggle → *File → Import Notebook* → `huellas.ipynb`. En *Session options*: **GPU T4 x2** e **Internet On** (la cuenta debe tener el teléfono verificado). En *Add-ons → Secrets*: `JURIS_URLS`. Después: **Save Version → Save & Run All (Commit)**.
- `kaggle/huellas.py` es el mismo código en forma de script; el `.ipynb` se genera desde ahí.
- **Si *Import Notebook* se queda en "Loading file…"** (pasó la primera vez): crear el cuaderno vacío, abrir `huellas.py` en el Bloc de notas y pegar todo en una sola celda de código. Funciona igual.

## Diseño y marca (decidido el 10 nov 2026)

El concepto: **la app es la oficina del abogado** (nombre de entonces; hoy es Papiniano). Cada parte es una sala: Escritorio (inicio), Asistente (el chat), Biblioteca (sentencias, leyes y documentos), Expedientes (una carpeta por cliente), Redacción (plantillas) y Agenda. Las pantallas, el recorrido del abogado y la marca están en un lienzo de diseño privado del dueño (pedírselo).

- **Paleta de la marca: «Vino y madera».** Es la de la página pública, la entrada, los correos y el pago, y el tema por defecto adentro. El vino son los libros y la madera el escritorio. Todos los contrastes pasan 4,5:1.

  | Color | Valor | Uso |
  |---|---|---|
  | Vino | `#7A1F2B` | Principal: logo, botones, enlaces importantes, color en Polar |
  | Nogal | `#3E2C20` | Menú lateral, encabezados, pie |
  | Marfil | `#F8F4EC` | Fondo |
  | Roble | `#8A5A36` | Citas, etiquetas de materia, líneas |
  | Tinta | `#241C17` | Texto |

- **Letras:** **Literata** para títulos y textos largos (hecha para leer en pantalla) y **Atkinson Hyperlegible** para botones, menús y números (no confunde I/l/1 ni O/0: importa en números de sentencia, expediente y montos). Tamaños: lectura 18 px con interlineado 1,7; botones 16 px; nada por debajo de 13 px; renglones de ~70 letras como máximo.
- **Temas por dentro:** el abogado elige en **Mi cuenta → Apariencia** entre 4 temas cerrados (no un selector libre de colores, para que siempre se lea bien): *Vino y madera* (por defecto), *Papel y tinta* (lo más legible), *Cuero vino y azul oscuro* y *Biblioteca de noche* (oscuro). También **tamaño de letra: Normal, Grande, Muy grande**. Se guarda en su cuenta.
- **Ya en la app (10 nov):**
  - **Temas:** los 4 están en `temas.py`, con todos los contrastes en 5,9:1 o más. La entrada siempre usa la marca.
  - **Dónde se elige:** en el menú de la cuenta → **Apariencia**. Se guarda en la columna `usuarios.tema`; vacío quiere decir la marca.
  - **Cómo lo usa `main.py`:**
    - `app_principal` toma los colores del tema de la persona.
    - Las ayudas de afuera (`campo`, `tarjeta`, `boton_generar`…) reciben el tema con `t=`.
    - Un color nuevo se agrega en los 4 temas y en `temas.NOMBRES`.
  - **Letras:** Literata y Atkinson Hyperlegible se cargan desde jsDelivr (Fontsource). Flet admite un solo archivo por letra, así que la negrita la dibuja el navegador.
- **La oficina por dentro (11 nov):**
  - **Menú de salas** a la izquierda; en el celular, con el botón ☰ arriba. Las salas son Escritorio, Asistente, Biblioteca, Expedientes, Redacción y Agenda.
  - **Redacción dice «Pronto»** en las cuentas sin plantillas. Expedientes y Agenda ya existen (18 nov; ver arriba).
  - **Escritorio (el inicio):**
    - Saludo con la fecha y una caja para preguntarle al asistente (abre una conversación nueva).
    - Conversaciones recientes, cosas a la mano y su biblioteca.
    - Para las cuentas con plantillas, también las audiencias de la semana (salen del historial de reportes).
  - **Asistente:** el chat de siempre. **Biblioteca:** qué hay y «Mis documentos», que antes estaba debajo del chat.
  - **Redacción:** las 7 plantillas y el historial, como pestañas.
  - **No hay sala de Calculadoras** (se quitó el 11 nov): los cálculos los pide el abogado al asistente.
    - Los montos de prestaciones no los saca la IA: salen de las reglas fijas de `jurisprudencia/prestaciones.py` y la IA solo los explica.
    - En el Asistente, uno de los ejemplos de la bienvenida es un cálculo de prestaciones.
    - Cuando se agreguen plazos e intereses, hacerlos igual: reglas en el código y la IA explicando.
  - **Abajo del menú:**
    - La cuenta, con **Apariencia** y **Cerrar sesión**.
    - En plan `prueba`, los días que quedan y las consultas del día.
  - **Entrada nueva («recepción»):** a la izquierda qué es el despacho; a la derecha, Google y usuario/contraseña, los dos a la vista. En el celular la entrada va primero.
  - **El nombre:** era «Despacho», provisional; el 11 nov pasó a ser **Papiniano** (ver abajo).
- **Falta:**
  - El tamaño de letra en la app de Flet (en la app nueva ya está).
  - El botón «Elegir plan» con Polar.
  - **Páginas legales (13 nov):** ya no dicen «borrador» ni llevan empresa: el responsable es «Papiniano» y Polar es el vendedor de registro (cobra, factura, aplica los impuestos de venta y reembolsa; decidido el 19 nov, en vez de Lemon Squeezy). Reembolso: 7 días. El correo de contacto (`CORREO` en `web/src/pages/legal.tsx`) es soportepapiniano@gmail.com (19 nov). Que un abogado las lea antes de cobrar.
  - **Precios (decididos el 13 nov):** tres planes, como Clerk: uno barato, el del medio que compra casi todos y uno caro. Todos empiezan con 7 días gratis, con todo y sin tarjeta (20 consultas por día).
    - **La página no dice números de uso ni «sin límite»** (lo decidió el dueño el 16 nov): los planes se describen con palabras («con un límite por día», «pocos escritos al mes», «muchas más consultas y escritos»), una pregunta frecuente explica que cada plan tiene un máximo pensado para el trabajo normal, y la app avisa al llegar. Además, con el plan gratis de Groq la IA no aguanta uso sin límite: alcanza para pocas decenas de consultas al día entre todos. Con los primeros clientes que pagan habrá que pasar a su plan de pago (decidirlo con el dueño).
    - **Básico US$29 al mes o US$290 al año** (19 nov, lo decidió el dueño; antes US$25 y US$250 del 17 nov, y US$19 y US$190 antes): 20 consultas por día y 3 escritos nuevos por mes con los modelos de todos; sentencias, leyes y prestaciones. Sin modelos ni documentos propios. En la app es el plan `basico`: la cajita del menú muestra sus consultas del día; `cuentas.con_propios` y la dependencia `con_propios` de `servidor.py` le cierran subir modelos (`/api/modelos/leer` y `propios`) y documentos (403 con un aviso para pasar al plan Abogado), y las pantallas esconden esos botones (`perfil.propios`). Al cuarto escrito del mes, Papiniano le avisa sin gastar la IA (`cuentas.revisar_escritos`).
    - **Abogado US$59 al mes o US$590 al año** («Recomendado»; 19 nov, lo decidió el dueño; antes US$50 y US$500 del 16 nov, y US$29 y US$290 antes): 50 consultas por día y 30 escritos por mes, con sus modelos y documentos. El tope no se muestra en el menú: solo el aviso al llegar.
    - **Despacho US$219 al mes o US$2,190 al año para hasta 10 abogados** (los precios del 19 nov, lo decidió el dueño; antes US$200 al mes del 16 nov, y US$89 con 4 y US$25 cada uno más antes todavía). Cada abogado tiene los topes del Abogado. Con 10 sale a US$21,90 por abogado, contra US$590 en 10 planes Abogado. Con 4 abogados cuesta casi lo mismo que 4 planes Abogado; con 3 o menos, los planes sueltos salen más baratos.
    - Los precios los decidió el dueño (13 nov; el Abogado y el Despacho, el 16 nov). El anual es dos meses gratis. Contra Clerk (13 nov): Clerk US$16, Plus US$29, Corporativo US$145 por 5 asientos y US$26,10 cada uno más, anual 15 % menos. El «precio de fundador» (conservar el precio aunque suba) no se promete todavía: antes hay que confirmar en Polar que subir el precio no cambia las suscripciones que ya existen.
- **App nueva: pantallas en React, Python detrás (empezó el 11 nov).** El dueño decidió pasar todas las pantallas a React porque el diseño se hace mucho más fácil que en Flet. Lo de fondo se queda en Python.
  - **Stack:** React + TypeScript + Vite + Tailwind + shadcn/ui en `web/`; Python con FastAPI en `servidor.py`. Se descartó Next.js: con Vite, el mismo servicio de Render da la API y las pantallas, sin un segundo servidor que se duerma.
  - **`servidor.py`** usa lo mismo que la app de Flet: `cuentas`, `historial`, `temas`, `jurisprudencia/*` y `generators/*`. La sesión es la de la tabla `sesiones`, guardada en una cookie que JavaScript no puede leer.
    - **Google:** el flujo se hace a mano con `httpx`. La redirección sigue siendo `/oauth_callback`, así que no hay que tocar Google Cloud.
    - **Asistente:** contesta por partes (`/api/asistente`, una línea JSON por evento) para mostrar «Buscando…». La conversación se lee de la base, no de la pantalla.
    - **Si la biblioteca o la IA fallan,** la tabla de prestaciones sale igual (es cálculo fijo) y el abogado ve un aviso en palabras normales; el error técnico solo queda en el registro del servidor.
    - **Visor de páginas:** solo abre PDFs de las fuentes oficiales (`FUENTES_PERMITIDAS`), no cualquier dirección.
  - **Ya hechas:** entrada (Google, usuario y crear administrador), menú de salas con panel en el celular, Escritorio, Asistente (lista de conversaciones, fuentes, visor de la página, copiar), Biblioteca (subir y quitar documentos), Apariencia (los 4 temas, cambian al instante), Redacción (las 7 plantillas en Word y PDF, y el historial: buscar, editar, usar como base, borrar y descargar todo en Word) y Usuarios (solo administradores, en el menú de la cuenta).
  - **Redacción:** `redaccion.py` tiene lo de cada plantilla (valores iniciales, campos obligatorios, generadores, nombre del archivo) y las listas de tribunales, salas y asuntos, que antes estaban en `main.py`. Los campos de cada formulario en pantalla están en `web/src/lib/plantillas.ts`. Lo escrito se guarda en el navegador de ese equipo, por cuenta (`papiniano.redaccion.<id>` en localStorage): no se pierde al recargar ni al cambiar de sala, y no sale del equipo. «Empezar esta plantilla en blanco» lo borra. Si faltan campos obligatorios, se marcan en rojo con «Falta: …» y la pantalla va al primero.
  - **Página pública (antes de entrar), al estilo de clerk.do pero con la marca:** en `/` (`web/src/pages/inicio.tsx`): lo principal con un ejemplo de respuesta, qué lee (solo lo que de verdad está cargado), qué hay adentro, cómo funciona, planes, preguntas frecuentes, un último botón y el pie con columnas. **La entrada es otra página**, `/entrar` (`web/src/pages/entrada.tsx`); «Entrar» y «Empiece gratis» llevan allí, y Google vuelve allí si hay error. Los precios dicen [PRECIO] en `PLANES` hasta que el dueño los decida. No se nombran las obras comentadas de la Escuela Nacional de la Judicatura (licencia no comercial) hasta tener su permiso.
  - **Páginas legales:** `/terminos`, `/privacidad`, `/reembolso` y `/contacto` (`web/src/pages/legal.tsx`). Son **borradores**: falta el titular, el correo, el WhatsApp, la fecha y los días de reembolso (entre corchetes), y que los revise un abogado antes de cobrar.
  - **Escritorio sin caja de preguntas** (lo pidió el dueño el 11 nov): para preguntar se va directo al Asistente, por el menú o por el mosaico «Preguntar al asistente». La app de Flet todavía la tiene.
  - **El producto se llama Papiniano** (decidido el 11 nov, tras un análisis de competencia): igual que su asistente, una sola figura y un solo nombre. «Despacho» quedó atrás. En `NOMBRE_APP` (`web/src/lib/tema.ts` y `main.py`). El logo es el camafeo con el nombre (`web/src/components/logo.tsx`); el ícono de la pestaña es `web/public/favicon.svg`. Se descartaron Digesto y Toga (ya son software legal en Brasil, Bélgica e Italia) y Estrado («Estrados» existe). **Pendiente del dueño:** buscar «Papiniano» en ONAPI y registrarlo (clases 9 y 42), y reservar papiniano.do y .com.
  - **El asistente se llama Papiniano** (lo decidió el dueño el 11 nov), por Emilio Papiniano, el jurista más respetado de Roma. En la app nueva reemplaza a «Asistente» en el menú, en los títulos y en la página pública; la sala está en `/papiniano`. Su ícono (`web/src/components/papiniano.tsx`) es un camafeo: su perfil sin barba en marfil sobre vino, con corona de laurel, toga y borde de perlas doradas (lo eligió el dueño entre varios estilos), igual en todos los temas. La IA también se presenta como Papiniano (`jurisprudencia/ia.py`, también en la app de Flet).
  - **Revisión de diseño (11 nov):** borrar es rojo de verdad (`--destructive` #B42318, variante `peligro` del botón; el vino de la marca se confundía con el rojo); todo lo que se toca mide 44 px o más y los íconos tienen nombre para lectores de pantalla; tamaño de letra Normal / Grande / Muy grande (columna `usuarios.letra`, `/api/letra`; la página entera está en rem, así que basta cambiar la letra de `html`); renglones grises mientras carga (`cargando.tsx`); las respuestas de Papiniano en Literata; menos «Pronto» (la página pública muestra solo lo que funciona y una línea de lo que viene). Vista previa al compartir el enlace: `web/public/og.png` (1200×630) y `apple-touch-icon.png`; las etiquetas `og:` de `web/index.html` usan la dirección de Render: si cambia el dominio, cambiarlas.
  - **El escrito al lado de la conversación (12 nov):** si el abogado le pide un escrito a Papiniano («redácteme una instancia de…»), lo escribe en una hoja blanca tipo Word al lado del chat (desde 1200 px de ancho; más angosto, pestañas Conversación / Escrito) y lo cambia según lo que le pidan por el chat («quítele el segundo atendido»). Las consultas en esa misma conversación se contestan normal y no tocan el escrito; «agréguele eso al escrito» usa las sentencias de la consulta anterior.
    - **Cómo decide:** `preparar_busqueda` tiene el tipo `escrito` (redactar o cambiar el escrito abierto); `ia.escribir` devuelve JSON con el mensaje del chat y el escrito completo o cambios puntuales (buscar / poner). Si un «buscar» no está tal cual, se le pide el escrito completo.
    - **Dónde se guarda:** columna `conversaciones.escrito` (JSON con el texto y hasta 20 versiones para «Deshacer»). Rutas: `PUT /api/conversaciones/{id}/escrito` (corrección a mano), `POST …/escrito/deshacer` y `POST /api/escrito/{docx|pdf}`.
    - **Formato:** el escrito es texto simple; las mismas reglas lo dibujan en la hoja (`web/src/lib/escrito.ts`) y en el Word y el PDF (`generators/escrito.py`): título centrado, ATENDIDO: y PRIMERO: en negrita, firma centrada y junto a la fecha, número de página.
  - **Modelos de escritos (12 nov):** 26 modelos en `modelos/` (un `.txt` por modelo y su ficha en `catalogo.json`: grupo, materia, tribunal, cuándo se usa y palabras clave). Salen de escritos reales del departamento legal de Bienes Nacionales que dio el dueño, **sin ningún dato del caso** (nombres, cédulas, expedientes, parcelas, montos y sentencias citadas pasaron a datos por llenar) y escritos desde «su cliente», no desde el Estado. Las reglas para hacer más están en el informe de la sesión; la clave: mismo texto entre corchetes = mismo dato, y los del abogado son solo [NOMBRE/CÉDULA/MATRÍCULA/DOMICILIO PROFESIONAL/CIUDAD DEL ESTUDIO DEL ABOGADO].
    - **Papiniano los sugiere:** si le piden un escrito nuevo y hay modelos que sirven (`modelos.sugerir`: si el pedido dice el tipo —conclusiones, defensa, acto, carta…— el modelo tiene que ser de ese tipo), contesta con los modelos y los botones Ver / Usar este / Redactarlo sin modelo (`modelo: "ninguno"`). Si no hay ninguno, redacta como antes. También se eligen en el botón «Modelos» de la sala.
    - **Al usar uno** (`POST /api/asistente` con `modelo`): va a la hoja tal cual, sin la IA y sin contar como consulta, y se abren solos los «Datos por llenar», agrupados (tribunal, partes, inmueble, actos y fechas, otros, y los suyos). [FECHA DE HOY] la pone la app. Antes de descargar, si falta algo, avisa qué falta (antes avisaba después).
    - **Mis modelos:** el abogado sube su Word (.docx); `POST /api/modelos/leer` lo convierte sin guardarlo ni pasarlo por la IA y cambia solo cédulas, RNC, correos, teléfonos, montos y fechas; los nombres los marca él con «Convertir en dato». Se guarda en `modelos_propios` (solo lo ve él, hasta 100), clave `propio-<id>`, y Papiniano también lo sugiere.
    - **Que lo revise un abogado antes de anunciarlo:** citas de la Ley 3726 que ya reemplazó la Ley 2-23 (`recurso-casacion-civil`, `memorial-casacion-justiprecio`, y si este último sigue «libre de costas» por la Ley 1494); el art. 1676 del Código Civil (lesión) en `defensa-litis-nulidad-contrato` y `recurso-casacion-civil`; la Ley 317 (¿derogada por la 150-14?) en `conclusiones-justiprecio`; los «intereses legales» (Ley 183-02) en `demanda-rescision-contrato-desalojo`; los arts. 38 y 131 de la Ley 108-05 en `demanda-intervencion-voluntaria`; los arts. 28 a 30 en `conclusiones-intervencion-en-apelacion`; el art. 339 del Código de Procedimiento Civil en `acto-intervencion-forzosa-justiprecio`; el TERCERO de `conclusiones-apelacion-tierras` (antes se adhería al Abogado del Estado); y si proceden costas en `conclusiones-contencioso-administrativo`.
  - **Plan Despacho: las oficinas (13 nov):** varios abogados, un dueño y un solo plan (`oficinas.plan`: activo o vencido) que manda sobre el de cada cuenta mientras esté en la oficina (`cuentas._plan`).
    - **El administrador** crea la oficina en Usuarios → Oficinas eligiendo el dueño (una cuenta que ya existe) y los asientos (`oficinas.asientos`: 10 por defecto, el Despacho; hasta 30 solo por acuerdo aparte; las oficinas de antes subieron a 10); le cambia el plan o los asientos, la borra, o mete y saca cuentas con el selector de cada usuario. El cobro de la oficina es a mano hasta conectar Polar.
    - **Asientos:** uno por abogado, el dueño incluido; los correos agregados que todavía no aceptan ya ocupan el suyo (`cuentas._ocupados`). Con todos ocupados, el dueño no puede agregar más y «Mi oficina» le dice que escriba si necesita más lugares. No se pueden bajar los asientos por debajo de los ocupados.
    - **El dueño**, en «Mi oficina» (menú de la cuenta), ve «Asientos: N de M ocupados» y agrega abogados por su correo de Google (`oficina_invitaciones`). Ve de cada uno el correo, el último día que consultó y las consultas del mes (de la tabla `uso`), **nunca lo que pregunta**; puede quitarlos.
    - **El abogado invitado** ve la invitación en su escritorio y acepta o no: no se mete a nadie sin que acepte (salvo el administrador). Si sale o lo quitan, sigue con todo lo suyo y vuelve al plan de su cuenta; sus modelos dejan de estar compartidos. El dueño no puede salir: se borra la oficina. Una cuenta con la prueba vencida no puede entrar a aceptar: la mete el administrador.
    - **Modelos de la oficina:** en «Mis modelos», la casilla «Compartirlo con la oficina» (`modelos_propios.compartido`). Los colegas lo ven en «De la oficina» con quién lo subió, lo usan y Papiniano se lo sugiere, pero no lo pueden cambiar (`cuentas.leer_modelo` y `modelos.propio(fila, usuario_id)`).
    - La política de privacidad ya dice lo que ve el dueño.
  - **La entrada nueva (12 nov):** foto real sin cara (Unsplash, de ergonofis, libre de uso: `web/public/entrada.webp`) con el tono de la marca, Papiniano en una burbuja de chat y campos blancos con borde marcado. Como el plan gratis de Render se duerme, a los 4 s dice «Despertando el servidor…» y reintenta solo (10 veces, cada 3 s) antes de dar error.
  - **Página pública (12 nov):** debajo de lo principal, las fuentes oficiales que lee (`FUENTES` en `inicio.tsx`: Boletín Judicial, Código de Trabajo, Código Civil, Ley 108-05 y nuevo Código Penal; el 14 nov reemplazó a la franja de cifras, que al dueño no le gustaba y que invitaba a comparar cantidades con Clerk), «Cómo funciona» con una demostración animada (se ve una vez al llegar; sin movimiento si el sistema lo pide), qué lee por materia (Tierras, Laboral, Civil, Penal), «¿Por qué no ChatGPT?», «Su información» y el cierre con la foto de la entrada. El ejemplo laboral de la demostración (preaviso, cesantía, art. 80) conviene que lo lea un abogado.
    - **Datos por llenar (Ley 172-13):** Papiniano deja [NOMBRE DEL SOLICITANTE], [CÉDULA…] sin inventarlos; el abogado los llena en «Datos por llenar» y solo se ponen al descargar: no pasan por la IA y se guardan solo en el equipo (los del abogado, para todos sus escritos). Lo que queda vacío sale en amarillo en el Word.
    - En Redacción hay un acceso «Escrito libre con Papiniano». **Falta probarlo con la IA de verdad** (en local se probó con una IA de mentira).
  - **Colores:** salen de `temas.py`. `/api/sesion` manda los del tema de la persona y `web/src/lib/tema.ts` los pone en las variables `--t-*` de `web/src/index.css`.
  - **Letras:** Literata y Atkinson Hyperlegible desde npm (Fontsource), con negrita y cursiva de verdad.
  - **Render ya corre la app nueva desde el 11 nov** (deploy en vivo, conectada a la base real y con Google). Auto-Deploy está en «On Commit»: cada push a master despliega solo. Antes: Build `pip install -r requirements.txt` y Start `python main.py`.
  - **Cómo se hizo el cambio** (en el panel de Render, Settings del servicio):
    1. **Build Command:** `bash render-build.sh` (instala Python y arma las pantallas en `web/dist`; Render trae Node).
    2. **Start Command:** `uvicorn servidor:app --host 0.0.0.0 --port $PORT`.
    3. `NODE_VERSION` no hizo falta: el Node que trae Render armó las pantallas bien.
    4. Las demás variables quedan igual. Google Cloud no se toca: la vuelta sigue siendo `/oauth_callback`.
    5. **Para volver a Flet:** poner los comandos de antes, que están anotados arriba en `render.yaml`.
    6. Después, probar con la base real: Papiniano, la biblioteca, Redacción y la entrada con Google. Las sesiones de Flet no pasan a la app nueva: cada quien entra otra vez.
  - **La app de Flet (`main.py`) queda en el repo solo para volver atrás**; se puede borrar cuando la nueva esté probada.
  - **En local:** ver `web/README.md`. Vite va en el puerto 5180, porque el 5173 lo usa otro proyecto del dueño.
- **Lo que se descartó:** azul marino con dorado (es el estándar del sector y fue lo que no le gustó al dueño), el verde y la pizarra azul.

## Para vender con Polar (merchant of record)

Decidido el 19 nov: **Polar** (polar.sh) en vez de Lemon Squeezy. Revisado en su documentación (nov 2026):

- **República Dominicana está en su lista de países de pago:** Polar paga por Stripe Connect Express a banco en el país del negocio, en su moneda local (DOP). Stripe pide que el banco sea del mismo país y en moneda local (no sirven Wise/Payoneer/Revolut).
- **Es merchant of record:** Polar cobra, factura, aplica los impuestos de venta de cada país y procesa reembolsos y disputas. Lo que sigue siendo del dueño: declarar en la DGII lo que le llega, y describir el producto como **software (SaaS) para abogados**, no como asesoría legal.
- **Comisiones:** plan gratis 5 % + US$0,50 por cobro, +1,5 % por tarjetas fuera de EE. UU. (las dominicanas caen ahí). Plan Pro de US$20/mes baja a 3,8 % + US$0,40 (vale la pena ya vendiendo). El dinero queda disponible a los 7 días y se retira a mano (mínimo US$10; Stripe cobra US$2 por mes con retiro + 0,25 % + US$0,25 por retiro y hasta 1 % de conversión).
- **Requisito para cobrar:** conectar la cuenta de payout (Finance → Account) antes de activar los pagos. Cuenta **Individual** (persona física), organización «Papiniano», moneda de cobro USD.
- Aprobación de la cuenta/payout: 1–3 días.

Falta, en orden:
1. **Decidir precios y nombre:** hecho (13 nov): Papiniano; los precios actuales los decidió el dueño el 19 nov: Aspirante US$29, Abogado US$59 y Despacho US$219 al mes, y US$290, US$590 y US$2,190 al año (el anual sale a precio de diez meses, y la página dice en dólares lo que se ahorra). En Polar: los tres planes con dos precios cada uno (mensual y anual).
2. **El dueño:** cuenta en Polar (empezó el 19 nov), detalles del negocio como Individual, cuenta de payout con su banco dominicano, y los 3 productos con sus precios.
3. **Conectar los pagos (código):** botón "Elegir plan" → checkout de Polar con el correo del abogado; un *webhook* que reciba pagos, renovaciones y cancelaciones y cambie el plan de la cuenta (`prueba` → `activo` → `vencido`); enlace "Gestionar mi suscripción" (portal de cliente de Polar). Probar todo en modo de prueba (sandbox).
4. **Página pública:** ya dice Polar en las páginas legales y en los planes (19 nov). Las páginas legales siguen pendientes de que las lea un abogado.
5. **Publicar la pantalla de consentimiento de Google** (hoy solo entran los *test users*).
6. Cuando pague el primer cliente: Render de pago (~US$7/mes) para que no se duerma.

## Candados contra bots y correos temporales (19 nov)

- **Correos temporales:** lista de servicios conocidos (`_DESECHABLES` en `cuentas.py`, con `email_desechable`, incluye subdominios). Se rechazan al entrar con Google con un mensaje claro y al invitar a una oficina. Cuando aparezca un servicio nuevo, se suma a la lista.
- **Fuerza bruta:** 6 intentos fallidos de entrada (usuario/contraseña) en 15 minutos bloquean esa IP + usuario 15 minutos (`/api/entrar` y `/api/crear-admin`, en memoria del servidor).
- **Fábricas de cuentas de prueba:** máximo 20 cuentas nuevas de Google por hora desde la misma IP (`/oauth_callback`).
- El resto ya estaba: las cuentas por contraseña solo las crea el administrador, la prueba tiene tope por día, y el Google OAuth valida el `state` a la vuelta.

## Cloudflare, contador de visitas y avisos de errores (28 nov)

Todo con la cuenta **soportepapiniano@gmail.com** (entra con Google), en planes gratis.

- **Cloudflare delante del dominio.** El DNS de papinianord.com pasó de Hostinger a Cloudflare (`isaac.ns.cloudflare.com` y `perla.ns.cloudflare.com`). El dominio sigue comprado y se renueva en Hostinger (cuenta de yeisonrojas03). Los registros en Cloudflare:
  - `CNAME @` y `CNAME www` → `sistema-de-solicitudes-legales.onrender.com`, los dos con la nube naranja («Proxied»). Con la nube naranja, un `A` hacia la IP de Render daría el error 1000.
  - El `TXT` de Google Search Console, que no se debe borrar.
  - SSL/TLS en **Full**, como pide Render. «Always Use HTTPS» encendido y TLS 1.2 como mínimo.
  - Para volver atrás: en Hostinger, poner otra vez `nova.dns-parking.com` y `cosmos.dns-parking.com`. La copia de los registros viejos está en el respaldo del dueño (`dns-hostinger-2026-11-28.txt`).
  - Si Render vuelve a pedir verificar un dominio («Waiting for DNS»): en Cloudflare poner ese registro en «DNS only», pulsar Verify en Render (Settings → Custom Domains) y volver a la nube naranja.
- **Reglas de Cloudflare** (Security → Security rules):
  - **Bloqueo** de los robots que buscan fallas: rutas con `/wp-`, `.php`, `/.env`, `/.git`, `phpmyadmin` o `xmlrpc`.
  - **Límite de intentos:** más de 5 pedidos en 10 s desde la misma IP a `/api/entrar` o `/api/crear-admin` se bloquean 10 s. Se suma al candado del servidor.
  - La protección administrada de Cloudflare y la protección contra DDoS vienen encendidas.
  - **«Bot Fight Mode» apagado a propósito:** en el plan gratis no admite excepciones, y bloquearía a cron-job.org y los avisos de pago de Polar (`/api/pagos/aviso`).
  - Los robots de IA y de buscadores tienen permiso, y el `robots.txt` es el nuestro («Bot Preference Sync» apagado).
  - El tablero con lo que se bloqueó está en Security → Analytics.
- **Cache:** todo lo de `/api/` sale con `Cache-Control: no-store` (middleware `_cabeceras_de_seguridad`). Así Cloudflare no guarda copias de datos de una cuenta: guardaría por su cuenta, por ejemplo, el `.csv` de promociones.
- **Contador de visitas** (Cloudflare Web Analytics, sin cookies):
  - El servidor (`CONTADOR_VISITAS` en `_pagina`) lo pone solo en las páginas públicas que van a Google, y solo en Render. Las pantallas de la app no lo llevan.
  - Con `"spa": false` cuenta la página por la que llega cada visita y nada de lo que hace después.
  - Se ve en Cloudflare → Analytics → Web analytics.
- **Avisos de errores** (Sentry, organización `papiniano`, proyectos `papiniano-servidor` y `papiniano-web`):
  - Manda un correo a soportepapiniano cuando aparece un error nuevo, vuelve uno viejo o uno va en aumento.
  - **Servidor:** solo si existe la variable `SENTRY_DSN` en Render. Se manda desde `_error_inesperado`, con el número de la cuenta y nada más. El filtro `_sin_datos_del_abogado` quita el cuerpo, la parte `?…`, las cookies y los encabezados, y no van variables locales.
  - **Pantallas:** `web/src/lib/avisos.ts`, que se carga aparte y solo en papinianord.com. No graba la pantalla, no mide velocidad y no manda la consola, lo tecleado ni la parte `?…`.
  - El panel «Errores del sistema» sigue igual; Sentry además avisa y ve los fallos del navegador.
- **Qué hacen los visitantes antes de tener cuenta** (Microsoft Clarity, proyecto «Papiniano (páginas públicas)», id `zkr6rcow9t`, gratis y sin límite):
  - Muestra grabaciones y mapas de calor.
  - Solo carga para visitantes **sin sesión** y solo si aceptan el aviso de cookies (`components/aviso-cookies.tsx`, `lib/medicion.ts`).
  - Si la persona entra a su cuenta, se detiene; a quien tiene sesión nunca se le graba.
  - Tapa lo que se escribe: modo «Balanced» en Settings → Masking.
  - «Preferencias de cookies», al pie, vuelve a abrir el aviso.
  - Se ve en clarity.microsoft.com (entra con Google con soportepapiniano).
- La política de privacidad nombra a Cloudflare, a Sentry y a Clarity, y explica las cookies.
- **Canal de llegada de cada cuenta nueva:**
  - `web/src/lib/canal.ts` anota, al llegar, la etiqueta `?utm_source=…&utm_campaign=…` o la página de origen (instagram, google, chatgpt…), en sessionStorage.
  - El botón «Continuar con Google» la manda a `/api/google?canal=…`, y la cookie `google_canal` la lleva a `entrar_con_google`.
  - Se guarda en `usuarios.origen` **solo al crear la cuenta** y se ve en «Usuarios» como «llegó por …».
  - Para medir una campaña, compartir enlaces como `https://papinianord.com/calculadora-regalia-pascual?utm_source=instagram&utm_campaign=regalia`.

## Google y las IA (28 nov)

- **robots.txt:** `Allow: /api/blog` antes de `Disallow: /api/`. Sin eso, Google armaba los artículos sin texto y los tomaba por soft 404. Todo `/api/` sale con `X-Robots-Tag: noindex`.
- Los archivos sueltos (robots.txt, llms.txt…) salen con `max-age=300`. Antes Cloudflare los guardaba 4 horas; si hace falta ya, se borra la copia en Cloudflare → Caching → Configuration → Purge Everything.
- **Preguntas frecuentes de las calculadoras:** van en `web/src/lib/preguntas.json`, el único lugar donde se escriben. Las usan la página, el texto que leen los robots y la ficha FAQPage.
- **Artículos nuevos:** «Regalía pascual 2026» y «Nuevo Código Penal (Ley 74-25) y Ley 44-26». El segundo trae los 27 artículos que modificó la 44-26 y las fechas de vigencia (personas jurídicas desde el 5 nov 2026, art. 31 de la 44-26).
- Si un artículo lleva `revisado:` en el encabezado, sale «Revisado por …» en la página, en el texto para robots y en la ficha `reviewedBy`.
- `llms.txt` tiene «Respuestas rápidas de derecho laboral» con su artículo y su enlace.
- Search Console: se pidió la indexación de la portada, las 2 calculadoras, el blog y los 7 artículos, y se reenvió el sitemap. IndexNow avisado.
- **Qué buscan los abogados** (autocompletado de Google en RD, 28 nov), para los próximos artículos:
  - leyes nuevas: Código Penal 74-25, Código Procesal Penal 97-25 y Ley 2-23 de casación;
  - plazos para apelar por materia y casación;
  - desalojo por falta de pago (y modelo);
  - litis sobre derechos registrados;
  - embargo inmobiliario abreviado (Ley 189-11);
  - divorcio por mutuo consentimiento;
  - pensión alimentaria;
  - acto de alguacil, referimiento y astreinte;
  - sentencias de la SCJ buscadas por número.

## Google, Bing y las IA (30 nov)

- **Portada para los robots:** los robots de ChatGPT, Claude y Perplexity no ejecutan JavaScript. De la portada solo
  leían unas 200 palabras. Ahora el servidor pone el texto completo (`_resumen_portada` en servidor.py), con unas 1,400
  palabras. Trae qué es Papiniano, qué hace, las fuentes por materia, los planes, la privacidad, las calculadoras, la
  lista de guías del blog y las preguntas frecuentes, además de una ficha FAQPage.
- **Preguntas de la portada:** se escriben solo en `web/src/lib/preguntas.json` (`inicio`). `{dias}` se cambia por los
  días de la prueba.
- **HEAD:** las páginas públicas y el sitemap responden a `HEAD`. Antes daban 405, por ejemplo a los vigilantes de
  disponibilidad.
- **Nuevo artículo:** «Litis sobre derechos registrados (Ley 108-05)», verificado con la ley y con el Reglamento de los
  Tribunales (Res. 787-2022).
- **Cómo estábamos el 30 nov:**
  - Google: 3 páginas indexadas, 4 clics y 736 apariciones en 28 días, casi todo por la calculadora de prestaciones.
  - Bing: 0 páginas; la portada estaba «descubierta, no leída» y se pidió indexarla. Brave: 0 páginas.
  - Robots de IA en 7 días (Cloudflare → AI Crawl Control): Google 32, OpenAI 14 y Bing 6. Ninguno está bloqueado.
- **Revisión mensual en las IA:** las preguntas y los resultados están en `Documents\papiniano-respaldo\revision-ia\`.
  El 30 nov, ChatGPT no nombró a Papiniano en ninguna de 3 preguntas.
- **Competencia que nombran las IA:** GPTLEGAL, Clerk, IusRD, JurisAI y Dr. Víctor Legal.
- **Calculadora de prestaciones = método del Ministerio de Trabajo (30 nov):** `web/src/lib/prestaciones.ts` y
  `jurisprudencia/prestaciones.py` copian el método de calculo.mt.gob.do. Se verificaron 10 casos contra esa página y
  todos dieron igual al centavo. Lo que trae:
  - 12 meses de salario con comisiones, y períodos mensual, quincenal, semanal o diario;
  - jornada ordinaria (÷ 23.83) o intermitente (÷ 26);
  - el día de salida cuenta como trabajado;
  - «¿le dieron el preaviso?», y cesantía a 15 días por año antes del 17 jun 1992;
  - vacaciones: si no tomó las del último año, 14 o 18 días; si ya las tomó, las del año en curso, con el último
    salario;
  - regalía con el promedio por meses y días.
  Además, nuestros motivos de salida. La calculadora de regalía no cambió.
- **Arreglo:** `useEffect(() => window.scrollTo(0, 0))` devolvía la promesa que ahora da `scrollTo` en los navegadores
  nuevos, y React dejaba la pantalla en blanco al salir de la calculadora, la de regalía o las páginas legales. Ahora
  van con llaves.
- **Lo que más falta:** enlaces y menciones desde otros sitios, es decir:
  - el Lic. Raymond Rojas y yeison compartiendo cada artículo en LinkedIn y Facebook;
  - fichas en directorios de software legal;
  - respuestas en grupos de abogados.

## Por dónde vamos (8 nov 2026)

- **En GitHub:** `master` tiene el chat, las plantillas por cuenta y el cuaderno de Kaggle. **En Render puede seguir la versión anterior** hasta que se haga *Deploy latest commit*.
- **Boletín cargado:** los 5 años, **58 meses (noviembre 2020 a agosto 2025), 28.493 sentencias y 360.595 fragmentos.** Ya se buscan por palabras y por significado.

  | Base | Meses | Sentencias | Fragmentos | Con huella | Tamaño (8 nov) |
  |---|---|---|---|---|---|
  | principal | — (documentos de usuarios) | — | 0 | — | 8 MB |
  | archivo 1 | 2024-05 → 2025-08 | 8.564 | 97.131 | todos | 825 MB |
  | archivo 2 | 2023-02 → 2024-04 | 8.131 | 93.582 | todos | 789 MB |
  | archivo 3 | 2022-01 → 2023-01 | 5.732 | 90.536 | todos | 773 MB |
  | archivo 4 | 2020-11 → 2021-12 | 6.066 | 79.346 | todos | 681 MB |

- **Huellas: todas hechas.** El cuaderno de Kaggle terminó bien el 8 nov: 352.178 huellas nuevas (más las 8.417 de antes), todas iguales a las de Cloudflare (similitud 1,0000 en 64 de 64). Ninguna base llegó a 990 MB.
- **Espacio:** quedaron en ~3,4 KB por huella, como se había calculado. El archivo 1 (825 MB) está casi en su tope de 850 MB; los meses nuevos irán a las bases con más lugar (el archivo 4 tiene ~170 MB libres). Cuando ya no quepan, toca el pendiente de crear otra base.
- **Faltan dos meses:** septiembre y octubre de 2020 no se encontraron con ninguna de las tres formas del nombre. Julio 2025 trae solo 6 sentencias porque el PDF publicado tiene 31 páginas.

## Pendientes

1. **Kaggle: hecho** (8 nov). Ninguna base se detuvo; no hace falta `jurisprudencia-archivo-5` por ahora.
2. **Probar la búsqueda por significado** con preguntas de materias fuera de Tierras, que antes no tenían huella.
3. **Render:** hacer *Deploy latest commit* y, en el panel Usuarios, dejar la casilla de plantillas **solo en la cuenta de Gregorio**.
4. **Probar el chat en producción:** `¿ya funciona?` no debe buscar; `deslinde aprobado sin citar a los colindantes` debe responder con citas y análisis; `explíquelo más simple` debe usar las mismas sentencias.
5. **El abogado (cliente beta):** ponerle su Gmail a su cuenta y el plan `beta`.
6. **Google:** para clientes nuevos, agregar sus correos como *test users* o publicar la pantalla de consentimiento.
7. **Seguridad:** cambiar la contraseña de `jurisprudencia-rd` (Neon → Roles → Reset password) antes de guardar documentos de clientes, y el secreto de Google. Actualizarlos en Render, GitHub y Kaggle.
8. **Opcional:** que la carga diaria termine en rojo (y GitHub mande correo) cuando todas las bases estén llenas.
9. **Revisar** las direcciones de septiembre y octubre de 2020 en el sitio del Poder Judicial.
10. **Detalles del lector:**
    - `detectar_ficha` no reconoce el número viejo ("NÚM. 10") en documentos subidos.
    - En enero 2025 algunos anexos traen otro número arriba y salen como sentencia aparte (pocos casos).
11. **Leyes: cargadas** (8 nov, *Actions → Cargar leyes*): 820 artículos, 858 fragmentos, todos con vector; la base principal quedó en 14 MB. Falta: *Deploy latest commit* en Render y probar «¿qué dice el art. 81 de la Ley 108-05?». Preguntarle al abogado si la Ley 108-05 tuvo cambios después de 2007 (el texto cargado es de 2011). Después, los códigos: Civil, Procedimiento Civil, Trabajo, Penal, Procesal Penal, Comercio, Sociedades (479-08), Constitución y Ley 137-11.
12. **Fuentes futuras, públicas:**
    - Tribunal Constitucional: revisar sus condiciones de uso.
    - Decretos y normas de la DGII o la Junta Monetaria.
    - **No** usar el depósito del Poder Judicial (`sjdeposito`), que tiene el acceso bloqueado.
13. **Cuando las bases se llenen:** crear otro proyecto en Neon y agregarlo al final de las variables. El plan gratis permite 100 proyectos y 20 GB por cuenta.
14. **Cuando haya clientes:** pasar a Neon Launch (se paga por GB) y juntar todo en una sola base. El código funciona igual con una base.

## Reglas para trabajar en este repo

- Los commits van **solo a nombre del dueño**, sin "Co-Authored-By" ni menciones a asistentes de IA.
- **No subir a `master` sin el visto bueno del dueño** ("súbelo").
- **Nunca** poner claves en archivos del repo (es público). Van en Render, GitHub Secrets y Kaggle Secrets.
- No mandar datos personales de clientes a IAs externas (Ley 172-13): en la app se avisa que no se escriban en la pregunta, y los documentos de los usuarios no van a Kaggle.
- Explicar al dueño en español sencillo, paso a paso, y recomendar una opción en vez de dar muchas.

## Probar en local

- **Requisitos:** Python 3.11+, un PostgreSQL con `pgvector` y `pdftotext` (poppler) para leer el Boletín rápido.
- **Variables:** `JURIS_DATABASE_URL` y, si se quiere varias bases, `JURIS_ARCHIVO_URLS`. Sin `DATABASE_URL`, los usuarios y el historial van a SQLite local.
- **Sin `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`** la entrada no muestra el botón de Google (solo usuario y contraseña). Es normal en local; en Render sí aparece.

```bash
python cargar_boletines.py --mes 2025-05 --sin-vectores   # cargar un mes
python crear_usuario.py --admin                           # crear un usuario
python main.py                                            # abrir la app (puerto 8080)
```

## Cálculo de prestaciones laborales (`jurisprudencia/prestaciones.py`)
La IA calculaba mal las prestaciones (dividía entre 30, inventaba escalas, sumaba los 6 meses del art. 95 sin juicio).
Si la pregunta habla de despido/desahucio/prestaciones y trae salario y tiempo, la app calcula con las reglas fijas
del Código de Trabajo (arts. 76, 80, 177-182, 219-220; salario diario = mensual / 23.83) y le pasa el cálculo a la
IA, que solo lo explica. El art. 95 se menciona aparte, nunca se suma. Además, `ia.cifras_sin_respaldo` revisa que
cada "N días / meses / años" de una respuesta salga de las fuentes (si no, pide corregir una vez y si no, avisa).

**Calculadora pública** (`/calculadora-prestaciones-laborales`, 19 nov): gratis y sin cuenta, para traer visitas desde
Google. Calcula en el navegador (`web/src/lib/prestaciones.ts`), sin servidor ni base de datos, con **las mismas reglas**
que `prestaciones.py`: si cambia una, cambiar la otra. Se comprobó con 8 casos que dan lo mismo, peso por peso.

## Blog (`/blog`, 20 nov)
Cada artículo es un archivo Markdown en `blog/` (los datos arriba entre `---`: título, `titulo_seo`, descripción,
fechas, `publicado`, `revisado`; ver `blog.py`). El nombre del archivo es la dirección. El servidor manda el
artículo completo en el HTML (Google y las IA lo leen sin JavaScript), con su ficha JSON-LD de «Article», y el
`sitemap.xml` ahora lo arma el servidor con los artículos publicados (ya no hay sitemap fijo en `web/public/`).
**Un artículo nuevo nace como borrador** (`publicado: false`): no sale en la lista, ni en el sitemap, ni en Google,
pero se abre con su dirección para leerlo antes. Para publicarlo: `publicado: true`, subir y avisar a Google
(Search Console → pedir indexación) y a Bing (IndexNow), y agregarlo a la lista de guías de `llms.txt`.
**Decidido el 20 nov:** los artículos son **análisis informativos** de lo que dicen la ley y la jurisprudencia, no
opiniones jurídicas, y se publican sin esperar la revisión de un abogado. Cada uno lleva al final el aviso
«Análisis informativo, no opinión jurídica» (`blog.AVISO`, lo ponen el servidor y la app) y sus fuentes; los
términos (sección 1) dicen lo mismo. Regla: cada afirmación sale del texto de la ley o de una sentencia, con su
artículo; nada de opiniones. `revisado` queda opcional, por si algún día un abogado lo firma.
- Publicados el 20 nov (5): prestaciones laborales, plazos de apelación y casación, legítima defensa (ladrón en la
  casa), plazo para demandar por despido y despido de la embarazada. El de prestaciones: Los ejemplos salen de las mismas
  fórmulas de `prestaciones.py` y de la calculadora (comprobado que dan igual).
- Siguientes (de la auditoría SEO): plazos para apelar y casación (Ley 2-23); nuevo Código Penal y Ley 44-26.

## Promociones por correo (20 nov)
Solo a quien lo acepta (Ley 172-13): casilla **sin marcar** al entrar («Quiero recibir novedades y promociones»; se
recuerda en `sessionStorage` hasta que entra y `App.tsx` la guarda con `POST /api/promociones`) y «Recibir
promociones» en Mi cuenta. La cuenta guarda `promociones` y `promociones_fecha` (prueba de cuándo aceptó o quitó).
El administrador baja la lista en Usuarios → «Correos para promociones» (`/api/usuarios/promociones.csv`) y la sube
a Brevo o Mailchimp, que ponen el enlace de baja en cada correo; quien se da de baja allá queda bloqueado allá. Antes
de la primera promoción, que un abogado lea la cláusula de Privacidad. Las cuentas de antes no aceptaron: no se les
mandan promociones.

## API de seguimiento de clientes (`seguimiento.py`, 5 dic)
`GET /api/interno/usuarios`, **solo lectura**, para Prieto, el asistente del dueño que da seguimiento a los clientes:
quién se registró y cuándo, su correo, plan y estado, cuántos días de prueba le quedan, si paga y cuánto usa la app.

- **Clave:** cabecera `Authorization: Bearer <clave>`. La clave vive **solo** en la variable `PRIETO_API_TOKEN` de
  Render; la genera el dueño y nunca va en el código ni en el chat. Sin la variable, la dirección da 404, como si no
  existiera. Con una clave mala o sin clave, da 401 sin más detalle.
- **Límites:** 30 consultas buenas por hora, después 429 (el contador está en memoria y se reinicia con Render). Las
  fallidas no gastan esas 30; 6 fallos seguidos desde la misma conexión la frenan 15 minutos.
- **`?desde=AAAA-MM-DD`:** filtra la lista por fecha de registro; el resumen siempre es de todos. Fechas en ISO 8601 con
  la hora de Santo Domingo. Los administradores no salen.
- **Privacidad (Ley 172-13):** solo conteos y marcas. Nunca el texto de las consultas o escritos, ni los clientes,
  casos o fechas de la agenda. `uso_calculadora_prestaciones` sale vacío: la calculadora corre en el navegador y no se
  anota por cuenta.
- **Columnas nuevas de `usuarios`:**
  - `vino_de_anuncio`: se marca al crear la cuenta si el enlace traía `utm_medium=anuncio` (`web/src/lib/canal.ts`).
    Las cuentas de antes quedan vacías, porque no se sabe. El fbclid no se usa: Meta lo pone en todos los enlaces.
  - `no_contactar`: casilla en el panel Usuarios.
  - `ultimo_pago` y `pago_mensual_usd`: los anota el aviso de Polar en cada `order.paid` con monto, renovaciones
    incluidas (`pagos.cobro`). El anual se divide entre 12.
- **Estados:** `prueba`, `activo`, `vencido` (se le acabó la prueba o el plan sin haber pagado nunca) y `cancelado`
  (pagó y ya venció, o el administrador desactivó la cuenta). `pago` es verdad solo con un cobro de Polar y la cuenta
  activa: una cuenta Beta o una que el administrador pasó a Abogado a mano no cuenta como que paga.
- **El enlace de los anuncios** en el Administrador de anuncios de Meta tiene que llevar `utm_medium=anuncio`, por
  ejemplo `https://papinianord.com/prueba-gratis?utm_source={{site_source_name}}&utm_medium=anuncio&utm_campaign={{ad.name}}`.

## Google y los asistentes de IA (SEO, 19 nov)
- `web/public/robots.txt` deja entrar a todos (también a los robots de IA); solo `/api/` queda fuera. `sitemap.xml`
  lista las páginas públicas y `llms.txt` resume Papiniano para las IA.
- La app se arma con JavaScript y varios robots de IA no lo corren: por eso `index.html` trae un resumen en
  `<noscript>` y los datos de Papiniano en JSON-LD. El servidor (`servidor.PAGINAS_PUBLICAS`) pone el título, la
  descripción, la dirección canónica y, en la calculadora, su propio resumen, antes de mandar la página. Si cambian
  los planes o los precios, cambiar también esos textos y `llms.txt`.
- **Qué responde cada dirección** (`servidor.pantallas`, 20 nov): las páginas públicas (`PAGINAS_PUBLICAS`), 200 con su
  título y dirección canónica (sacada de `APP_URL`); `/entrar`, 200 con `noindex`; las pantallas de la app
  (`RUTAS_APP`), 200 con `X-Robots-Tag: noindex`; **cualquier otra, 404** con la página «No encontramos esta
  página» (`web/src/pages/no-encontrada.tsx`) y `noindex`. `RUTAS_APP` está repetida en `web/src/App.tsx`: si se
  agrega una pantalla, agregarla en los dos lados o responderá 404. Los archivos de `assets/` se guardan un año en
  el navegador (llevan su huella en el nombre).
- **Google Search Console:** verificado el 19 nov con un registro TXT en Hostinger (cuenta de Google de yeison; no
  borrar ese registro). Ahí se manda el `sitemap.xml` y se pide indexar cada página nueva.
- **Bing Webmaster Tools (28 nov):** cuenta con soportepapiniano@gmail.com (entra con Google), sitio verificado con el
  registro `CNAME 9fa83be7f52ec6a7fe5f40fb3fbd2e88 → verify.bing.com` en Cloudflare, sin proxy (no borrarlo). Ahí se
  ve el sitemap y se mandan páginas en «URL Submission» (100 al día; Google, unas 10). El 28 nov se mandaron las 16.
- **Bing (y ChatGPT, que busca con Bing):** además, por IndexNow, sin cuenta. La clave es el archivo
  `web/public/582303ee1c04c4cb02a788c1a7354e34.txt`; para avisar de páginas nuevas o cambiadas:
  `curl -X POST https://api.indexnow.org/indexnow -H "Content-Type: application/json" -d '{"host":"papinianord.com","key":"582303ee1c04c4cb02a788c1a7354e34","urlList":["https://papinianord.com/"]}'`

