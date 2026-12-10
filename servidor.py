"""
Servidor de la app nueva: la API para las pantallas de React (carpeta web/)
==========================================================================
Python sigue haciendo el trabajo de fondo (cuentas, búsqueda, IA, prestaciones, Word y PDF);
este archivo solo lo ofrece por HTTP y entrega las pantallas ya armadas (web/dist).
La app de Flet (main.py) sigue funcionando aparte hasta que se cambie en Render.

En local, en dos terminales:
    uvicorn servidor:app --reload --port 8000
    cd web && npm run dev          → http://localhost:5173 (pasa /api al puerto 8000)

La sesión es la misma de siempre (tabla sesiones de cuentas.py), guardada en una cookie
que el navegador no deja leer a JavaScript.
"""

import json, logging, os, pathlib, queue, re, secrets, threading, time, uuid
from html import escape
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, unquote, urlencode

import httpx
from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, RedirectResponse, StreamingResponse
from pydantic import BaseModel

import audiencia
import blog
import calendario
import calendario_google
import cuentas
import expedientes
import historial
import modelos
import pagos
import redaccion
import redactar
import seguimiento
import temas
from generators import generar_expedientes, generar_escrito, pdf_escrito, nombre_escrito
from jurisprudencia import basedatos as juris_db, buscador as juris_buscar, ia as juris_ia, procesar as juris_proc
from jurisprudencia import visor as juris_visor, prestaciones as juris_prestaciones

ZONA_RD      = timezone(timedelta(hours=-4))   # República Dominicana no cambia la hora en verano
COOKIE       = "sesion"
DIR_SUBIDAS  = pathlib.Path("uploads")
MAX_MB_SUBIDA = 20
PANTALLAS    = pathlib.Path(__file__).parent / "web" / "dist"
# en Render (o con APP_URL en https) la cookie solo viaja por https
SEGURO       = bool(os.environ.get("RENDER")) or os.environ.get("APP_URL", "").startswith("https")
# el visor solo abre PDFs de estas fuentes oficiales (no cualquier dirección que llegue en la petición)
FUENTES_PERMITIDAS = (
    "https://consultaglobal.blob.core.windows.net/boletines/",            # Boletín Judicial
    "https://ri.gob.do/",                                                 # Registro Inmobiliario
    "https://transparencia.poderjudicial.gob.do/",                        # resoluciones del Poder Judicial
    "https://cdn.jsdelivr.net/gh/yeisondev001/sistema-de-solicitudes-legales@",   # leyes/ de este repo
)

def _sin_datos_del_abogado(evento, _pista):
    """Lo que sale hacia Sentry: el error y dónde ocurrió, nunca lo que el abogado escribió o subió (Ley 172-13).
    Fuera: el cuerpo del pedido, la parte «?…» de la dirección (puede llevar una búsqueda), cookies y encabezados."""
    pedido = evento.get("request")
    if pedido:
        for clave in ("data", "query_string", "cookies", "headers", "env"):
            pedido.pop(clave, None)
        if isinstance(pedido.get("url"), str):
            pedido["url"] = pedido["url"].split("?")[0]
    return evento


# Avisos de errores por correo (Sentry, cuenta de soportepapiniano@gmail.com). Solo con SENTRY_DSN puesta (en Render):
# en la computadora no se manda nada. Sin variables locales (podrían tener el texto de un caso), sin cuerpo del pedido,
# sin datos personales y sin medir velocidad: solo el error.
if os.environ.get("SENTRY_DSN"):
    import sentry_sdk
    sentry_sdk.init(dsn=os.environ["SENTRY_DSN"], environment="produccion", send_default_pii=False,
                    include_local_variables=False, max_request_body_size="never", traces_sample_rate=0,
                    before_send=_sin_datos_del_abogado)

app = FastAPI(title="Papiniano", docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware("http")
async def _cabeceras_de_seguridad(request: Request, call_next):
    """Cabeceras que cierran puertas comunes: que otra página no meta esta en un marco (clickjacking), que el
    navegador no adivine tipos de archivo, que no regale la dirección completa al salir y que solo se pueda usar
    el micrófono desde aquí (el dictado). En https, que el navegador no vuelva a pedir http."""
    r = await call_next(request)
    r.headers.setdefault("X-Content-Type-Options", "nosniff")
    r.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    r.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    r.headers.setdefault("Permissions-Policy", "microphone=(self), camera=(), geolocation=(), payment=()")
    if SEGURO:
        r.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
    if request.url.path.startswith("/api/"):
        # lo de /api/ es de cada cuenta: que ningún intermediario (Cloudflare, un proxy) guarde una copia y se la
        # entregue a otro. Sin esto, Cloudflare guardaría por su cuenta lo que termina en .csv, .pdf o .png
        r.headers.setdefault("Cache-Control", "no-store")
        # son datos, no páginas: Google puede leer /api/blog para armar un artículo, pero no lo muestra suelto
        r.headers.setdefault("X-Robots-Tag", "noindex")
    return r


@app.exception_handler(Exception)
async def _error_inesperado(request: Request, ex: Exception):
    """Un fallo que no previmos: queda en el registro y en el panel «Errores» del administrador, y el abogado ve un
    mensaje claro. Se guarda el tipo de error, dónde ocurrió y a qué cuenta le pasó (solo eso; nunca el contenido
    de lo que subió)."""
    import traceback
    logging.getLogger("papiniano").exception("Error en %s %s", request.method, request.url.path)
    uid = None
    try:
        uid = (cuentas.usuario_de_sesion(request.cookies.get(COOKIE, "")) or {}).get("id")
    except Exception:
        pass   # sin sesión no se sabe quién fue; el error se registra igual
    if os.environ.get("SENTRY_DSN"):
        import sentry_sdk
        if uid is not None:
            sentry_sdk.set_user({"id": str(uid)})   # solo el número de la cuenta, para contar a cuántos les pasó
        sentry_sdk.capture_exception(ex)
    try:
        cuentas.registrar_error(request.method, request.url.path, type(ex).__name__, str(ex),
                                "".join(traceback.format_exception(type(ex), ex, ex.__traceback__)), uid)
        if uid is not None:
            _abiertos().add((uid, request.url.path))
    except Exception:
        pass   # si ni el panel se puede escribir, el registro de Render igual lo tiene
    return JSONResponse({"detail": "Algo falló de nuestro lado y ya quedó registrado. Intente de nuevo; "
                                   "si sigue, escríbanos a soportepapiniano@gmail.com."}, status_code=500)


# ── SESIÓN ───────────────────────────────────────
def _poner_sesion(respuesta: Response, token: str):
    respuesta.set_cookie(COOKIE, token, max_age=cuentas.DURACION_SESION, httponly=True, samesite="lax",
                         secure=SEGURO, path="/")


# los errores que esperan que la cuenta vuelva a intentarlo: si entra bien a la misma ruta, quedan marcados como resueltos
_ABIERTOS: set | None = None


def _abiertos() -> set:
    global _ABIERTOS
    if _ABIERTOS is None:
        _ABIERTOS = {(x["usuario_id"], x["ruta"]) for x in cuentas.errores_abiertos()}
    return _ABIERTOS


def _si_resuelve(usuario_id: int, ruta: str):
    """Si esta cuenta tenía un error abierto en esta ruta y el pedido entró bien, ese error queda resuelto."""
    try:
        if (usuario_id, ruta) in _abiertos():
            cuentas.marcar_resuelto(usuario_id, ruta)
            _abiertos().discard((usuario_id, ruta))
    except Exception:
        pass   # marcar el resuelto no puede estorbar el pedido del abogado


def usuario_actual(request: Request) -> dict:
    try:
        u = cuentas.usuario_de_sesion(request.cookies.get(COOKIE, ""))
    except Exception:
        raise HTTPException(503, "No se pudo conectar con la base de datos. Intente en un momento.")
    if not u:
        raise HTTPException(401, "Su sesión terminó. Entre otra vez.")
    _si_resuelve(u["id"], request.url.path)
    return u


def usuario_para_pagar(request: Request) -> dict:
    """Como usuario_actual, pero también deja pasar a quien solo le falta pagar (prueba terminada o plan vencido)."""
    try:
        u = cuentas.usuario_de_sesion(request.cookies.get(COOKIE, ""), para_pagar=True)
    except Exception:
        raise HTTPException(503, "No se pudo conectar con la base de datos. Intente en un momento.")
    if not u:
        raise HTTPException(401, "Su sesión terminó. Entre otra vez.")
    return u


def _colores(clave) -> dict:
    t = temas.tema(clave)
    return {**{n: t[n] for n in temas.NOMBRES}, "oscuro": t["oscuro"]}


def _perfil(u: dict) -> dict:
    """Lo que las pantallas necesitan saber de la cuenta: datos, tema y, en prueba, lo que le queda."""
    perfil = {k: u[k] for k in ("id", "usuario", "nombre", "es_admin", "email", "plan", "plantillas", "oficina")}
    perfil["tema"] = u["tema"] or temas.MARCA
    perfil["colores"] = _colores(u["tema"])
    perfil["letra"] = u.get("letra") or "normal"
    perfil["propios"] = cuentas.con_propios(u["plan"])
    perfil["por_pagar"] = bool(u.get("por_pagar"))
    perfil["promociones"] = bool(u.get("promociones"))
    perfil["consentimiento_ads"] = u.get("consentimiento_ads")   # True, False o None (todavía no respondió)
    perfil["prueba"] = perfil["basico"] = None
    # la cajita de lo que le queda: solo en la prueba y en el Aspirante (el Abogado no ve su tope)
    tope = cuentas.tope_diario(u["plan"]) if u["plan"] in ("prueba", "basico") else None
    if tope:
        try:
            hoy = cuentas.preguntas_de_hoy(u["id"])
        except Exception:
            hoy = 0
        if u["plan"] == "prueba":
            perfil["prueba"] = {"dias": max(0, int(((u.get("prueba_hasta") or 0) - time.time() + 86399) // 86400)),
                                "preguntas_hoy": hoy, "tope": tope}
        else:
            perfil["basico"] = {"preguntas_hoy": hoy, "tope": tope}
    return perfil


# ── ENTRADA ──────────────────────────────────────
def _google() -> tuple:
    """(id de cliente, secreto) si Entrar con Google está configurado; si no, None.
    En Google Cloud, la URL de redirección autorizada es <dirección de la app>/oauth_callback."""
    cliente = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
    secreto = os.environ.get("GOOGLE_CLIENT_SECRET", "").strip()
    return (cliente, secreto) if cliente and secreto else None


def _vuelta_google(request: Request) -> str:
    # Render pone la dirección pública en RENDER_EXTERNAL_URL; en local, APP_URL o la del navegador
    base = os.environ.get("APP_URL") or os.environ.get("RENDER_EXTERNAL_URL") or str(request.base_url)
    return base.rstrip("/") + "/oauth_callback"


@app.get("/api/entrada")
def entrada():
    """Cómo se muestra la entrada: la primera vez se crea el administrador; si no, Google y usuario."""
    try:
        primera_vez = not cuentas.hay_usuarios()
    except Exception as ex:
        raise HTTPException(503, f"No se pudo conectar con la base de datos: {ex}")
    pide_codigo = primera_vez and bool(historial.DATABASE_URL)
    return {"primera_vez": primera_vez, "google": bool(_google()) and not primera_vez, "pide_codigo": pide_codigo,
            "falta_codigo": pide_codigo and not os.environ.get("CODIGO_INSTALACION", "").strip(),
            "dias_prueba": cuentas.DIAS_PRUEBA, "preguntas_prueba": cuentas.PREGUNTAS_PRUEBA,
            "preguntas_basico": cuentas.PREGUNTAS_BASICO, "colores": _colores(temas.MARCA)}


class Credenciales(BaseModel):
    usuario: str
    clave: str


class NuevoAdmin(BaseModel):
    nombre: str = ""
    usuario: str
    clave: str
    clave2: str
    codigo: str = ""


# ── Candados contra bots ─────────────────────────
# Van en la memoria del servidor: apenas pesan y se reinician cuando el servicio se reinicia.

def _ip(request: Request) -> str:
    # Render pone la IP real del visitante en este encabezado
    return request.headers.get("X-Forwarded-For", "").split(",")[0].strip() or (
        request.client.host if request.client else "?")

_INTENTOS: dict = {}   # (ip, clave) → (momento del último intento fallido, cuántos fallidos seguidos)
_NUEVAS: dict = {}     # ip → momentos de las cuentas nuevas creadas desde esa conexión


def _demasiados_intentos(request: Request, clave: str) -> bool:
    """Fuerza bruta: 6 intentos fallidos de entrada en 15 minutos bloquean esa IP y usuario 15 minutos."""
    ip, ahora = _ip(request), time.time()
    for k in [k for k in _INTENTOS if ahora - _INTENTOS[k][0] > 900]:
        _INTENTOS.pop(k)   # van venciendo solos, sin crecer de más
    ultimo, n = _INTENTOS.get((ip, clave), (0, 0))
    return ahora - ultimo <= 900 and n >= 6


def _fallo(request: Request, clave: str):
    k = (_ip(request), clave)
    ultimo, n = _INTENTOS.get(k, (0, 0))
    _INTENTOS[k] = (time.time(), n + 1 if time.time() - ultimo <= 900 else 1)


def _demasiados_registros(request: Request) -> bool:
    """Fábricas de cuentas de prueba: máximo 20 cuentas nuevas de Google por hora desde la misma IP."""
    ip, ahora = _ip(request), time.time()
    _NUEVAS[ip] = [t for t in _NUEVAS.get(ip, []) if ahora - t < 3600]
    return len(_NUEVAS[ip]) >= 20


def _cuenta_nueva(request: Request):
    _NUEVAS.setdefault(_ip(request), []).append(time.time())


def _entrar(respuesta: Response, usuario: str, clave: str, request: Request = None) -> dict:
    clave_entrada = "entrar:" + usuario.strip().lower()
    if request is not None and _demasiados_intentos(request, clave_entrada):
        raise HTTPException(429, "Demasiados intentos seguidos. Espere unos minutos y vuelva a intentar.")
    try:
        r = cuentas.iniciar_sesion(usuario, clave)
    except Exception as ex:
        raise HTTPException(503, f"No se pudo conectar: {ex}")
    if not r:
        if request is not None:
            _fallo(request, clave_entrada)
        raise HTTPException(401, "Usuario o contraseña incorrectos.")
    if request is not None:
        _INTENTOS.pop((_ip(request), clave_entrada), None)   # entró bien: se limpia su cuenta de fallos
    _poner_sesion(respuesta, r[1])
    return _perfil(r[0])


@app.post("/api/entrar")
def entrar(datos: Credenciales, respuesta: Response, request: Request):
    return _entrar(respuesta, datos.usuario, datos.clave, request)


@app.post("/api/crear-admin")
def crear_admin(datos: NuevoAdmin, respuesta: Response, request: Request):
    """Solo la primera vez: crea la cuenta principal (en el servidor exige el código de instalación)."""
    if cuentas.hay_usuarios():
        raise HTTPException(409, "El administrador ya existe. Entre con su usuario.")
    codigo = os.environ.get("CODIGO_INSTALACION", "").strip()
    if historial.DATABASE_URL and (not codigo or datos.codigo.strip() != codigo):
        raise HTTPException(403, "Código de instalación incorrecto.")
    if datos.clave != datos.clave2:
        raise HTTPException(400, "Las contraseñas no coinciden.")
    try:
        cuentas.crear_usuario(datos.usuario, datos.clave, datos.nombre, es_admin=True, plantillas=True)
    except ValueError as ex:
        raise HTTPException(400, str(ex))
    return _entrar(respuesta, datos.usuario, datos.clave, request)


@app.get("/api/google")
def google_ir(request: Request, canal: str = "", anuncio: str = ""):
    g = _google()
    if not g:
        raise HTTPException(404, "Entrar con Google no está configurado.")
    # de dónde llegó (web/src/lib/canal.ts): solo letras, números, guiones y « · », y se guarda solo si la cuenta es nueva
    canal = re.sub(r"[^a-z0-9_· -]", "", canal.lower())[:60].strip()
    estado = secrets.token_urlsafe(24)
    url = "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode({
        "client_id": g[0], "redirect_uri": _vuelta_google(request), "response_type": "code",
        "scope": "openid email profile", "state": estado, "prompt": "select_account"})
    r = RedirectResponse(url, 302)
    # el estado se compara a la vuelta: así nadie puede meter a otra persona en su cuenta
    r.set_cookie("google_estado", estado, max_age=600, httponly=True, samesite="lax", secure=SEGURO, path="/")
    # si quedó a medias un «Conectar con Google Calendar», que esta vuelta no se confunda con la del calendario
    r.delete_cookie("google_para", path="/")
    if canal:
        r.set_cookie("google_canal", canal, max_age=600, httponly=True, samesite="lax", secure=SEGURO, path="/")
    # llegó por un anuncio (el enlace traía utm_medium=anuncio): solo el sí, para la cuenta nueva (vino_de_anuncio)
    if anuncio == "1":
        r.set_cookie("google_anuncio", "1", max_age=600, httponly=True, samesite="lax", secure=SEGURO, path="/")
    return r


@app.get("/oauth_callback")
def google_vuelta(request: Request, tareas: BackgroundTasks, code: str = "", state: str = "", error: str = ""):
    # la misma dirección de vuelta sirve para «Conectar con Google Calendar» (así no hay que agregar otra en Google Cloud)
    if request.cookies.get("google_para", "").startswith("calendario"):
        return _vuelta_calendario(request, tareas, code, state, error)

    def volver(motivo):
        r = RedirectResponse("/entrar?error=" + quote(motivo), 302)
        r.delete_cookie("google_estado", path="/")
        return r

    g = _google()
    if not g or error or not code or not state or state != request.cookies.get("google_estado"):
        return volver("No se completó la entrada con Google. Intente otra vez.")
    if _demasiados_registros(request):
        return volver("Se crearon demasiadas cuentas desde esta conexión. Intente más tarde.")
    try:
        tok = httpx.post("https://oauth2.googleapis.com/token", timeout=20, data={
            "code": code, "client_id": g[0], "client_secret": g[1],
            "redirect_uri": _vuelta_google(request), "grant_type": "authorization_code"})
        tok.raise_for_status()
        datos = httpx.get("https://openidconnect.googleapis.com/v1/userinfo", timeout=20,
                          headers={"Authorization": f"Bearer {tok.json()['access_token']}"}).json()
        u, token = cuentas.entrar_con_google(datos.get("email", ""), datos.get("name", ""),
                                             bool(datos.get("email_verified")),
                                             origen=request.cookies.get("google_canal", ""),
                                             anuncio=request.cookies.get("google_anuncio") == "1")
    except ValueError as ex:
        return volver(str(ex))
    except Exception:
        return volver("No se pudo entrar con Google. Intente otra vez en un momento.")
    _cuenta_nueva(request)
    r = RedirectResponse("/", 302)
    r.delete_cookie("google_estado", path="/")
    r.delete_cookie("google_canal", path="/")
    r.delete_cookie("google_anuncio", path="/")
    if u.get("es_nuevo"):
        # cuenta recién creada: la web (lib/pixel.ts) lo lee una vez para anotar el registro en el Meta Pixel y la borra.
        # Solo el número de la cuenta; por eso no es httponly.
        r.set_cookie("pixel_nuevo", str(u["id"]), max_age=600, httponly=False, samesite="lax", secure=SEGURO, path="/")
    _poner_sesion(r, token)
    return r


@app.post("/api/salir")
def salir(request: Request, respuesta: Response):
    try:
        cuentas.cerrar_sesion(request.cookies.get(COOKIE, ""))
    except Exception:
        pass
    respuesta.delete_cookie(COOKIE, path="/")
    return {"ok": True}


# ── CUENTA ───────────────────────────────────────
@app.get("/api/sesion")
def sesion(u=Depends(usuario_para_pagar)):
    return _perfil(u)


# ── PAGOS (Polar) ────────────────────────────────
def _direccion(request: Request) -> str:
    base = os.environ.get("APP_URL") or os.environ.get("RENDER_EXTERNAL_URL") or str(request.base_url)
    return base.rstrip("/")


@app.get("/api/pagos")
def pagos_estado(u=Depends(usuario_para_pagar)):
    return {"activo": pagos.configurado(), "oficina": bool(u.get("oficina"))}


class PedidoPago(BaseModel):
    plan: str
    ciclo: str


@app.post("/api/pagos/pagar")
def pagos_pagar(datos: PedidoPago, request: Request, u=Depends(usuario_para_pagar)):
    try:
        return {"url": pagos.crear_pago(u, datos.plan, datos.ciclo, _direccion(request) + "/plan?pago=ok")}
    except pagos.ErrorPago as ex:
        raise HTTPException(400, str(ex))


@app.post("/api/pagos/portal")
def pagos_portal(u=Depends(usuario_para_pagar)):
    try:
        return {"url": pagos.crear_portal(u)}
    except pagos.ErrorPago as ex:
        raise HTTPException(400, str(ex))


@app.post("/api/pagos/aviso")
async def pagos_aviso(request: Request, tareas: BackgroundTasks):
    """Polar avisa aquí cada pago, cambio o cancelación. Solo vale si trae la firma correcta."""
    cuerpo = await request.body()
    if not pagos.firma_valida(cuerpo, request.headers):
        raise HTTPException(401, "Firma no válida.")
    try:
        hecho = pagos.procesar(cuerpo)
    except ValueError:
        raise HTTPException(400, "Aviso mal formado.")
    logging.getLogger("papiniano").info("Aviso de Polar: %s", hecho)
    cobrado = pagos.cobro(cuerpo)
    if cobrado:
        cuentas.anotar_pago(*cobrado)   # para el seguimiento (seguimiento.py): quién paga de verdad y cuánto entra
    compra = pagos.compra_confirmada(cuerpo)
    # a Meta solo va si esa cuenta aceptó las cookies de publicidad (consentimiento_ads); sin cuenta o sin respuesta, no
    if compra and cuentas.acepta_ads(compra["usuario_id"]):
        tareas.add_task(pagos.meta_purchase, **compra)   # después de responderle a Polar, para que no reintente
    return {"ok": True, "hecho": hecho}


@app.get("/api/temas")
def lista_temas():
    return [{"clave": k, "nombre": t["nombre"], "descripcion": t["descripcion"], "colores": _colores(k)}
            for k, t in temas.TEMAS.items()]


LETRAS = ("normal", "grande", "muy_grande")


class Tema(BaseModel):
    tema: str


class Letra(BaseModel):
    letra: str


@app.post("/api/letra")
def cambiar_letra(datos: Letra, u=Depends(usuario_actual)):
    if datos.letra not in LETRAS:
        raise HTTPException(400, "Ese tamaño de letra no existe.")
    cuentas.cambiar_letra(u["id"], "" if datos.letra == "normal" else datos.letra)
    return _perfil({**u, "letra": datos.letra})


class Promociones(BaseModel):
    acepta: bool


class ConsentimientoAds(BaseModel):
    acepta: bool


@app.post("/api/consentimiento-ads")
def cambiar_consentimiento_ads(datos: ConsentimientoAds, u=Depends(usuario_actual)):
    """Aceptar o quitar las cookies de publicidad (Meta): el aviso de cookies al entrar o el menú de la cuenta."""
    cuentas.poner_consentimiento_ads(u["id"], datos.acepta)
    return _perfil({**u, "consentimiento_ads": datos.acepta})


@app.post("/api/promociones")
def cambiar_promociones(datos: Promociones, u=Depends(usuario_actual)):
    """Recibir o no novedades y promociones de Papiniano por correo (la casilla al entrar o Mi cuenta)."""
    cuentas.poner_promociones(u["id"], datos.acepta)
    return _perfil({**u, "promociones": datos.acepta})


@app.post("/api/tema")
def cambiar_tema(datos: Tema, u=Depends(usuario_actual)):
    if datos.tema not in temas.TEMAS:
        raise HTTPException(400, "Ese tema no existe.")
    cuentas.cambiar_tema(u["id"], "" if datos.tema == temas.MARCA else datos.tema)
    return _perfil({**u, "tema": datos.tema})


# ── ESCRITORIO ───────────────────────────────────
def _dias_para(fecha: str):
    """Días que faltan para una fecha DD/MM/AAAA (None si no se entiende)."""
    try:
        return (datetime.strptime(fecha.strip(), "%d/%m/%Y").date() - datetime.now(ZONA_RD).date()).days
    except ValueError:
        return None


@app.get("/api/audiencias")
def audiencias(u=Depends(usuario_actual)):
    """Las audiencias de los próximos 7 días, del historial de reportes (solo cuentas con plantillas)."""
    if not u["plantillas"]:
        return []
    proximas = []
    for ent in historial.listar():
        dias = _dias_para(ent["fecha_proxima"] or "")
        if dias is not None and 0 <= dias <= 7:
            proximas.append({"id": ent["id"], "dias": dias, "fecha": ent["fecha_proxima"].strip(),
                             **{k: ent[k] for k in ("recurrente", "expediente", "tribunal")}})
    return sorted(proximas, key=lambda a: a["dias"])


# ── ASISTENTE ────────────────────────────────────
# el plan Aspirante redacta escritos cada mes (menos que el Abogado) y solo con los modelos de todos: sus propios modelos y
# documentos son del plan Abogado
SIN_PROPIOS = ("Sus propios modelos y documentos vienen con el plan Abogado. Con el plan Aspirante puede usar "
               "nuestros modelos. Para pasar al plan Abogado, escríbanos.")


def _plan_topes(u: dict) -> str:
    """El plan que manda en los topes de preguntas y escritos: los administradores no tienen."""
    return "beta" if u.get("es_admin") else u["plan"]


def _sin_escritos(u: dict) -> str | None:
    """El aviso si ya hizo este mes los escritos nuevos de su plan; None si le quedan."""
    try:
        cuentas.revisar_escritos(u["id"], _plan_topes(u))
    except ValueError as ex:
        return str(ex)
    except Exception:
        pass   # si no se puede contar, no se le niega el escrito
    return None


def _con_referencia(mensajes: list) -> list:
    """Cada fuente lleva cómo se cita, así las pantallas no repiten esa regla."""
    for m in mensajes:
        for f in m.get("fuentes") or []:
            f["referencia"] = juris_buscar.referencia(f)
    return mensajes


@app.get("/api/conversaciones")
def conversaciones(u=Depends(usuario_actual)):
    return cuentas.listar_conversaciones(u["id"])


@app.get("/api/conversaciones/{conv_id}")
def conversacion(conv_id: int, u=Depends(usuario_actual)):
    mensajes = cuentas.abrir_conversacion(u["id"], conv_id)
    if not mensajes:
        raise HTTPException(404, "Esa conversación ya no existe.")
    try:
        expediente = expedientes.de_conversacion(u, conv_id) if cuentas.con_propios(u["plan"]) else None
    except Exception:
        expediente = None   # si no se puede leer, la conversación se abre igual
    return {"id": conv_id, "mensajes": _con_referencia(mensajes), "escrito": cuentas.leer_escrito(u["id"], conv_id),
            "expediente": expediente}


@app.delete("/api/conversaciones/{conv_id}")
def borrar_conversacion(conv_id: int, u=Depends(usuario_actual)):
    cuentas.borrar_conversacion(u["id"], conv_id)
    return {"ok": True}


class Pregunta(BaseModel):
    texto: str
    conv_id: int | None = None
    # el modelo que eligió el abogado para el escrito; "ninguno": lo quiere sin modelo
    modelo: str | None = None
    # una conversación nueva que empieza desde un expediente queda guardada en él
    expediente_id: int | None = None


def _modelo(clave: str, u: dict):
    """(ficha, texto) de un modelo de todos, de los del abogado o de los que comparte su oficina;
    (None, None) si no existe."""
    propio = modelos.id_propio(clave)
    if propio is None:
        return modelos.ficha(clave), modelos.texto(clave)
    fila = cuentas.leer_modelo(u["id"], propio)
    return (modelos.propio(fila, u["id"]), fila["texto"]) if fila else (None, None)


def _modelos_del_abogado(u: dict) -> list:
    """Los suyos y los que comparten sus colegas de oficina, con la misma forma que los de todos."""
    filas = cuentas.listar_modelos_propios(u["id"])
    if u.get("oficina"):
        filas += cuentas.listar_modelos_oficina(u["id"])
    return [modelos.propio(f, u["id"]) for f in filas]


def _usar_modelo(clave: str, hay_escrito: bool, u: dict) -> dict:
    """Pone el modelo en la hoja tal cual, sin la IA, y le pide al abogado los datos por llenar."""
    ficha, texto = _modelo(clave, u)
    if not texto:
        return {"rol": "asistente", "texto": "_Ese modelo ya no está. Elija otro en «Modelos»._"}
    return {"rol": "asistente", "escrito_nuevo": texto, "escrito": "cambiado" if hay_escrito else "nuevo",
            "pedir_datos": True,
            "texto": f"Listo, puse el modelo **«{ficha['nombre']}»** en la hoja. Ahora llene los datos del caso: "
                     "lo que no tenga a mano déjelo en blanco y le aviso antes de descargar. Si quiere cambiar "
                     "algo del modelo, dígamelo aquí."}


def _sugerir_modelos(q: str, plan: dict, u: dict) -> dict | None:
    """Antes de redactar un escrito nuevo, Papiniano ofrece los modelos que sirven para eso (también los suyos
    y los de su oficina)."""
    try:
        propios = _modelos_del_abogado(u)
    except Exception:
        propios = []   # si no se pueden leer los suyos, se ofrecen los de todos
    sugeridos = modelos.sugerir(f"{q} {plan['consulta']}", propios=propios)
    if not sugeridos:
        return None
    uno = len(sugeridos) == 1
    return {"rol": "asistente", "modelos": sugeridos, "pedido": q,
            "texto": ("Para eso tengo un modelo. ¿Lo usamos?" if uno else
                      f"Para eso tengo {len(sugeridos)} modelos. ¿Usamos uno?")
                     + " Le pido los datos del caso y no se me escapa ninguno. Si prefiere, lo redacto sin modelo."}


def _escribir(q: str, plan: dict, historial_chat: list, actual: str, u: dict, avance) -> dict:
    """Papiniano redacta el escrito o lo cambia. El texto nuevo va en turno["escrito_nuevo"]."""
    turno = {"rol": "asistente", "texto": "", "fuentes": [], "citadas": []}
    # «agréguele eso al escrito» justo después de una consulta: se usan las sentencias de esa respuesta
    previa = next((t for t in reversed(historial_chat) if t.get("rol") == "asistente"), {})
    fuentes = [] if previa.get("escrito") else (previa.get("fuentes") or [])
    if plan["busquedas"]:
        avance("Buscando las leyes y sentencias para el escrito…", True)
        try:
            fuentes = juris_buscar.buscar(plan["busquedas"], u["id"], limite=juris_ia.MAX_FUENTES,
                                          pregunta=plan["consulta"]) or []
        except Exception as ex:
            print(f"La búsqueda falló: {ex}", flush=True)   # el escrito se arma igual, sin fuentes
    avance("Cambiando el escrito…" if actual else "Escribiendo el escrito…", True)
    try:
        r = juris_ia.escribir(q, actual, fuentes, juris_buscar.referencia, historial_chat,
                              existen=juris_buscar.articulos_existentes)
    except juris_ia.LimiteAlcanzado:
        turno["texto"] = "_Se alcanzó el límite gratis de la IA por ahora; intente en un minuto._"
        return turno
    except (ValueError, KeyError) as ex:
        print(f"El escrito falló: {ex}", flush=True)
        turno["texto"] = "_No pude hacer eso en el escrito. Dígamelo con otras palabras o intente de nuevo._"
        return turno
    turno.update(texto=r["mensaje"], citadas=r["citadas"], fuentes=fuentes, ia=True)
    if r["escrito"]:
        turno["escrito_nuevo"] = r["escrito"]
        turno["escrito"] = "cambiado" if actual else "nuevo"
    return turno


def _responder(q: str, historial_chat: list, u: dict, avance, escrito: str = "", modelo: str | None = None) -> dict:
    """La respuesta del asistente a una pregunta (lo mismo que hacía la pantalla de Flet), o el escrito."""
    turno = {"rol": "asistente", "texto": "", "fuentes": [], "citadas": []}
    plan = (juris_ia.preparar_busqueda(q, historial_chat, hay_escrito=bool(escrito)) if juris_ia.disponible()
            else {"tipo": "nueva", "consulta": q, "busquedas": [q]})
    if plan["tipo"] == "escrito":
        # cambiar el escrito que ya está no cuenta; uno nuevo, sí
        aviso = None if escrito else _sin_escritos(u)
        if aviso:
            turno["texto"] = aviso
            return turno
        # un escrito nuevo: primero se ofrecen los modelos (salvo que ya dijo que lo quiere sin modelo)
        if not escrito and modelo != "ninguno":
            sugerencia = _sugerir_modelos(q, plan, u)
            if sugerencia:
                return sugerencia
        return _escribir(q, plan, historial_chat, escrito, u, avance)
    anteriores = next((t["fuentes"] for t in reversed(historial_chat) if t.get("fuentes")), [])
    if plan["tipo"] == "no_juridica":
        turno["texto"] = juris_ia.no_es_consulta(q)
        return turno
    if plan["tipo"] == "seguimiento" and anteriores:
        fuentes = anteriores   # "explíquelo más simple": las mismas sentencias
    else:
        avance("Buscando en las leyes y sentencias…")
        try:
            fuentes = juris_buscar.buscar(plan["busquedas"] or [plan["consulta"]], u["id"],
                                          limite=juris_ia.MAX_FUENTES, pregunta=plan["consulta"])
        except Exception as ex:
            print(f"La búsqueda falló: {ex}", flush=True)
            fuentes = None   # la biblioteca no respondió (la base gratis puede estar despertando)
    turno["fuentes"] = fuentes or []
    # prestaciones con salario y tiempo: los montos los calcula la app con las fórmulas fijas, la IA solo
    # los explica; así la tabla sale aunque no haya fuentes, la biblioteca no responda o la IA no esté
    calculo = juris_prestaciones.calcular(q) or juris_prestaciones.calcular(plan["consulta"])
    tabla = juris_prestaciones.para_mostrar(calculo) + "\n\n" if calculo else ""
    if fuentes is None:
        turno["texto"] = tabla + ("_No pude conectarme con la biblioteca de sentencias en este momento. "
                                  "Intente de nuevo en un minuto._")
    elif not fuentes:
        turno["texto"] = tabla + ("No encontré sentencias sobre eso. Pruebe a decirlo con otras palabras, "
                                  "o suba sus propios documentos en la Biblioteca.")
    elif juris_ia.disponible():
        avance("Analizando las leyes y sentencias…")
        try:
            r = juris_ia.responder(q, fuentes, juris_buscar.referencia, historial_chat, calculo)
            turno.update(texto=r["texto"], citadas=r["citadas"], ia=True)
        except juris_ia.LimiteAlcanzado:
            turno["texto"] = tabla + ("_Se alcanzó el límite gratis de la IA por ahora; intente en un minuto. "
                                      "Mientras tanto, abajo están las sentencias encontradas._")
    else:
        print(f"IA no disponible (claves: {juris_ia.estado()})", flush=True)
        turno["texto"] = tabla + ("_Papiniano no puede analizar en este momento. "
                                  "Abajo están las sentencias encontradas._")
    return turno


@app.post("/api/asistente")
def preguntar(datos: Pregunta, u=Depends(usuario_actual)):
    """Responde por partes (una línea JSON por evento): primero los avances («Buscando…»)
    y al final {"turno": …, "conv_id": …}. La conversación se guarda en la base."""
    q = datos.texto.strip()
    if len(q) < 2:
        raise HTTPException(400, "Escriba su consulta.")
    if not juris_db.configurada():
        raise HTTPException(503, "Falta configurar el buscador (variable JURIS_DATABASE_URL).")
    historial_chat = cuentas.abrir_conversacion(u["id"], datos.conv_id) if datos.conv_id else []
    try:
        escrito = (cuentas.leer_escrito(u["id"], datos.conv_id) or {}).get("texto", "") if datos.conv_id else ""
    except Exception:
        escrito = ""

    def linea(evento: dict) -> str:
        return json.dumps(evento, ensure_ascii=False, default=str) + "\n"

    def eventos():
        pregunta = {"rol": "usuario", "texto": q}
        guardar = True
        # eligió un modelo: va a la hoja sin pasar por la IA (no cuenta como consulta)
        if datos.modelo and datos.modelo != "ninguno":
            aviso = None if escrito else _sin_escritos(u)
            turno = {"rol": "asistente", "texto": aviso} if aviso else _usar_modelo(datos.modelo, bool(escrito), u)
        # un saludo o una prueba ("hola") no se busca: siempre saldría "lo más parecido"
        elif not juris_ia.parece_consulta(q):
            turno = {"rol": "asistente", "texto": juris_ia.no_es_consulta(q)}
        else:
            # cada plan tiene un máximo de preguntas por día
            try:
                cuentas.registrar_pregunta(u["id"], _plan_topes(u))
                limite = None
            except ValueError as ex:
                limite = str(ex)
            except Exception:
                limite = None   # si no se puede contar, no se le niega la pregunta
            if limite:
                turno, guardar = {"rol": "asistente", "texto": limite}, False
            else:
                yield linea({"avance": "Pensando…"})
                # la respuesta se arma en otro hilo para ir mandando los avances mientras tanto
                cola = queue.Queue()

                def trabajo():
                    try:
                        # avance(texto, True): está trabajando en el escrito (la pantalla abre la hoja)
                        cola.put(("turno", _responder(q, historial_chat, u,
                                                      lambda t, e=False: cola.put(("avance", (t, e))), escrito,
                                                      datos.modelo)))
                    except Exception as ex:
                        print(f"La consulta falló: {ex}", flush=True)
                        cola.put(("turno", {"rol": "asistente",
                                            "texto": "_No pude completar la consulta. Intente de nuevo en un momento._"}))

                threading.Thread(target=trabajo, daemon=True).start()
                while True:
                    tipo, valor = cola.get()
                    if tipo == "turno":
                        turno = valor
                        break
                    yield linea({"avance": valor[0], **({"escrito": True} if valor[1] else {})})
        conv_id = datos.conv_id
        # el escrito no va en los mensajes: se guarda aparte, con sus versiones para «Deshacer»
        nuevo_escrito = turno.pop("escrito_nuevo", None)
        if nuevo_escrito and turno.get("escrito") == "nuevo":
            try:
                cuentas.contar_escrito(u["id"])
            except Exception:
                pass   # si no se puede contar, el escrito igual se entrega
        escrito_listo = None
        if guardar:
            try:
                nueva = not conv_id
                conv_id = cuentas.guardar_conversacion(u["id"], conv_id, historial_chat + [pregunta, turno])
                if nueva and datos.expediente_id and cuentas.con_propios(u["plan"]):
                    try:
                        expedientes.poner_conversacion(u, conv_id, datos.expediente_id)
                    except (LookupError, ValueError):
                        pass   # el expediente ya no existe: la conversación queda suelta
                if nuevo_escrito:
                    escrito_listo = cuentas.guardar_escrito(u["id"], conv_id, nuevo_escrito)
            except Exception:
                pass   # si no se puede guardar, la respuesta igual se muestra
        if nuevo_escrito and not escrito_listo:
            escrito_listo = {"texto": nuevo_escrito, "deshacer": False}
        yield linea({"turno": _con_referencia([turno])[0], "conv_id": conv_id,
                     **({"escrito": escrito_listo} if escrito_listo else {})})

    return StreamingResponse(eventos(), media_type="application/x-ndjson")


# ── Sala «Redacción»: un escrito a partir del documento de la otra parte ─────
# Ley 172-13: el documento se lee y se le quitan los datos de las personas aquí, sin la IA (redactar.py).
# El abogado ve el texto ya sin datos antes de mandarlo; la lista de qué dato es cada uno vuelve solo a su
# navegador. A la IA y a la base de Papiniano solo llega el texto con [PERSONA 1], [CÉDULA 1]…
MAX_MB_REDACTAR = 20


@app.get("/api/redactar")
def redactar_tipos(u=Depends(usuario_actual)):
    """Los tipos de escrito, con lo que hay que subir, las preguntas de «Hacerlo yo mismo» y sus modelos."""
    return [{"clave": k, "nombre": t["nombre"], "documento": t["documento"], "preguntas": redactar.preguntas(k),
             "modelos": redactar.modelos_del_tipo(k)} for k, t in redactar.TIPOS.items()]


@app.post("/api/redactar/leer")
async def redactar_leer(request: Request, u=Depends(usuario_actual)):
    """Lee el PDF o Word y le quita los datos de las personas. No guarda nada ni usa la IA."""
    nombre = unquote(request.headers.get("X-Nombre", "")).strip() or "documento"
    contenido = await request.body()
    if len(contenido) > MAX_MB_REDACTAR * 1024 * 1024:
        raise HTTPException(413, f"«{nombre}» pesa más de {MAX_MB_REDACTAR} MB.")
    try:
        texto = redactar.leer(contenido, nombre)
    except ValueError as ex:
        raise HTTPException(422, str(ex))
    texto, mapa, cuenta = redactar.quitar_datos_caso(texto)
    return {"nombre": nombre, "texto": texto, "mapa": mapa, "cuenta": cuenta}


class PedidoRedactar(BaseModel):
    tipo: str
    # «documento»: a partir del documento de la otra parte; «propio»: con las respuestas del abogado
    modo: str = "documento"
    # el documento ya sin los datos de las personas (lo que devolvió /api/redactar/leer, quizá corregido)
    texto: str = ""
    nombre: str = "documento"
    indicaciones: str = ""
    # «Hacerlo yo mismo»: clave de la pregunta → respuesta, y el modelo que eligió (None: que elija Papiniano)
    respuestas: dict = {}
    modelo: str | None = None


def _guardar_redaccion(u: dict, pedido_usuario: str, texto: str, fuentes: list, r: dict) -> int:
    """La conversación nueva con el escrito en la hoja; cuenta como un escrito del mes."""
    mensajes = [{"rol": "usuario", "texto": pedido_usuario},
                {"rol": "asistente", "texto": texto, "fuentes": fuentes, "citadas": r["citadas"], "ia": True,
                 "escrito": "nuevo"}]
    conv_id = cuentas.guardar_conversacion(u["id"], None, mensajes)
    cuentas.guardar_escrito(u["id"], conv_id, r["escrito"])
    try:
        cuentas.contar_escrito(u["id"])
    except Exception:
        pass   # si no se puede contar, el escrito igual se entrega
    return conv_id


def _fuentes_para(busquedas: list, u: dict, avance) -> list:
    if not busquedas or not juris_db.configurada():
        return []
    avance("Buscando las leyes y sentencias…")
    try:
        return juris_buscar.buscar(busquedas, u["id"], limite=juris_ia.MAX_FUENTES, pregunta=busquedas[0]) or []
    except Exception as ex:
        print(f"La búsqueda falló: {ex}", flush=True)   # el escrito se arma igual, sin fuentes
        return []


def _redactar_propio(datos: PedidoRedactar, u: dict, avance) -> dict:
    """«Hacerlo yo mismo»: con las respuestas del abogado, el modelo y lo que se encuentre en la biblioteca."""
    t = redactar.TIPOS[datos.tipo]
    respuestas, mapa = redactar.respuestas_sin_datos(datos.tipo, datos.respuestas)

    avance("Eligiendo el modelo…")
    ficha = None
    if datos.modelo and datos.modelo != "ninguno":
        ficha, _ = _modelo(datos.modelo, u)
    if not ficha and datos.modelo != "ninguno":
        try:
            propios = _modelos_del_abogado(u) if cuentas.con_propios(u["plan"]) else []
        except Exception:
            propios = []
        ficha = redactar.elegir_modelo(datos.tipo, respuestas, propios)
    modelo_texto = (_modelo(ficha["clave"], u)[1] or "") if ficha else ""

    # las búsquedas salen de los hechos y los motivos: de ahí, los artículos de la biblioteca que encajan
    avance("Pensando qué buscar…")
    try:
        busquedas = juris_ia.generar_busquedas(f"{t['nombre']}. {respuestas[:1800]}")
    except juris_ia.LimiteAlcanzado:
        busquedas = []
    if not busquedas:
        busquedas = [" ".join(str(datos.respuestas.get(k) or "") for k in ("objeto", "motivos"))[:150]]
    fuentes = _fuentes_para([b for b in busquedas if b.strip()], u, avance)

    avance("Escribiendo el escrito…")
    r = juris_ia.escribir(redactar.pedido_propio(datos.tipo, respuestas, bool(modelo_texto)), modelo_texto, fuentes,
                          juris_buscar.referencia, None, existen=juris_buscar.articulos_existentes,
                          actual_es_del_abogado=False)
    if not r["escrito"]:
        raise ValueError("La IA no devolvió el escrito.")
    con_modelo = (f"con el modelo **«{ficha['nombre']}»**" if ficha else "sin modelo")
    texto = (f"Redacté {t['nombre'].lower()} {con_modelo}, con lo que me contó y las leyes y sentencias de la "
             f"biblioteca. Está en la hoja: revíselo y pídame los cambios que quiera.\n\n{r['mensaje']}\n\n"
             "_Los nombres, cédulas y domicilios van como datos por llenar y se ponen solo al descargar._")
    conv_id = _guardar_redaccion(u, f"{t['nombre']} con mis datos\n\n{respuestas}", texto, fuentes, r)
    return {"conv_id": conv_id, "mapa": mapa}


def _redactar(datos: PedidoRedactar, u: dict, avance) -> dict:
    """Analiza el documento, elige el modelo, busca las fuentes y redacta. Devuelve {"conv_id"}."""
    t = redactar.TIPOS[datos.tipo]
    avance("Leyendo el documento…")
    que_hacer = f"{t['nombre']}: {t['pedido']}" + (f". Indicaciones: {datos.indicaciones}" if datos.indicaciones else "")
    analisis = juris_ia.analizar_documento(redactar.para_ia(datos.texto), que_hacer)
    resumen = juris_ia.analisis_en_texto(analisis)

    avance("Eligiendo el modelo…")
    try:
        propios = _modelos_del_abogado(u) if cuentas.con_propios(u["plan"]) else []
    except Exception:
        propios = []
    caso = " ".join(str(analisis.get(k) or "") for k in ("materia", "documento", "pide_o_decide"))
    ficha = redactar.elegir_modelo(datos.tipo, caso, propios, str(analisis.get("materia") or ""))
    modelo_texto = (_modelo(ficha["clave"], u)[1] or "") if ficha else ""

    fuentes = _fuentes_para(analisis["busquedas"], u, avance)

    avance("Escribiendo el escrito…")
    pedido = redactar.pedido(datos.tipo, resumen, datos.indicaciones, bool(modelo_texto))
    r = juris_ia.escribir(pedido, modelo_texto, fuentes, juris_buscar.referencia, None,
                          existen=juris_buscar.articulos_existentes, actual_es_del_abogado=False)
    if not r["escrito"]:
        raise ValueError("La IA no devolvió el escrito.")

    con_modelo = (f"con el modelo **«{ficha['nombre']}»**" if ficha
                  else "sin modelo, porque todavía no tengo uno de este tipo")
    texto = (f"Leí «{datos.nombre}» y redacté {t['nombre'].lower()} {con_modelo}. Está en la hoja: revíselo "
             f"y pídame los cambios que quiera.\n\n{resumen}\n\n{r['mensaje']}\n\n"
             "_Los nombres, cédulas y domicilios del documento no se le mandaron a la IA: en el escrito van como "
             "[PERSONA 1], [CÉDULA 1]… y se llenan en «Datos por llenar» solo al descargar._")
    pedido_usuario = (f"{t['nombre']} a partir de «{datos.nombre}»"
                      + (f"\n\n{datos.indicaciones}" if datos.indicaciones else ""))
    conv_id = _guardar_redaccion(u, pedido_usuario, texto, fuentes, r)
    return {"conv_id": conv_id}


@app.post("/api/redactar")
def redactar_escrito(datos: PedidoRedactar, u=Depends(usuario_actual)):
    """Por partes (una línea JSON por evento): los avances y al final {"conv_id": …} o {"error": …}."""
    if datos.tipo not in redactar.TIPOS:
        raise HTTPException(400, "Elija qué quiere redactar.")
    if datos.modo == "propio":
        faltan = redactar.faltan(datos.tipo, datos.respuestas)
        if faltan:
            raise HTTPException(400, "Falta responder: " + "; ".join(faltan) + ".")
    elif len(datos.texto.strip()) < 200:
        raise HTTPException(400, "El documento casi no tiene texto.")
    datos.texto = datos.texto[:redactar.MAX_CARACTERES]
    datos.indicaciones = datos.indicaciones.strip()[:1500]
    hacer = _redactar_propio if datos.modo == "propio" else _redactar
    return _transmitir(lambda avance: hacer(datos, u, avance), u)


def _transmitir(hacer, u: dict) -> StreamingResponse:
    """Por partes (una línea JSON por evento): los avances que va dando `hacer(avance)` y al final lo que devuelve
    ({"conv_id": …}) o {"error": …}. Es lo mismo para redactar y para mejorar un escrito."""
    def linea(evento: dict) -> str:
        return json.dumps(evento, ensure_ascii=False, default=str) + "\n"

    def eventos():
        aviso = _sin_escritos(u)
        if aviso:
            yield linea({"error": aviso})
            return
        if not juris_ia.disponible():
            yield linea({"error": "Papiniano no puede redactar en este momento. Intente más tarde."})
            return
        yield linea({"avance": "Pensando…"})
        cola = queue.Queue()

        def trabajo():
            try:
                cola.put(("fin", hacer(lambda t: cola.put(("avance", t)))))
            except juris_ia.LimiteAlcanzado:
                cola.put(("error", "Se alcanzó el límite gratis de la IA por ahora; intente en un minuto."))
            except Exception as ex:
                print(f"La redacción falló: {ex}", flush=True)
                cola.put(("error", "No pude redactar el escrito. Intente de nuevo en un momento."))

        threading.Thread(target=trabajo, daemon=True).start()
        while True:
            tipo, valor = cola.get()
            if tipo == "avance":
                yield linea({"avance": valor})
            elif tipo == "error":
                yield linea({"error": valor})
                return
            else:
                yield linea(valor)
                return

    return StreamingResponse(eventos(), media_type="application/x-ndjson")


class PedidoMejorar(BaseModel):
    # el borrador ya sin los datos de las personas (lo que devolvió /api/redactar/leer, quizá corregido)
    texto: str
    nombre: str = "escrito"
    indicaciones: str = ""
    # el modelo con el que se acomoda el borrador; "ninguno" o vacío: conserva su propio formato
    modelo: str | None = None


def _mejorar(datos: PedidoMejorar, u: dict, avance) -> dict:
    """El abogado arrastró su borrador: se lee, se buscan leyes y sentencias que lo refuercen y se mejora. El borrador
    original queda como versión anterior del escrito («Deshacer»). Devuelve {"conv_id"}."""
    avance("Leyendo su escrito…")
    analisis = juris_ia.analizar_borrador(redactar.para_ia(datos.texto))
    fuentes = _fuentes_para(analisis["busquedas"], u, lambda _: avance("Buscando mejores leyes y sentencias para "
                                                                       "mejorar su escrito…"))
    avance("Mejorando su escrito…")
    ficha, modelo_texto = (None, None)
    exacto = bool(datos.modelo and datos.modelo.startswith("exacto:"))
    clave = (datos.modelo or "").removeprefix("exacto:")
    if clave and clave != "ninguno":
        ficha, modelo_texto = _modelo(clave, u)
    mejoras = "\n".join(f"- {m}" for m in analisis["mejoras"])
    pedido = ("Mejora este borrador del abogado. Corrige la redacción y el orden, fortalece los fundamentos de "
              "derecho con los artículos y sentencias de las fuentes y completa lo que falte, SIN cambiar ni inventar "
              "los hechos, los nombres, las cifras ni las fechas. Deja igual las marcas entre corchetes ([PERSONA 1], "
              "[CÉDULA 1]…). Devuelve el escrito completo y, en el mensaje, di en pocas líneas qué mejoraste y qué "
              "le falta al abogado por aportar (pruebas, datos). En el mensaje no menciones artículos ni sentencias que no estén "
              "en las fuentes, ni digas que el borrador citaba algo que no citaba, y no agregues pruebas ni hechos que el "
              "abogado no haya dicho (si hace falta una prueba, dilo en el mensaje como algo que debe aportar). "
              "Aplica un artículo solo si los hechos del borrador encajan con lo que ese artículo dice; no agregues "
              "circunstancias que el borrador no menciona (por ejemplo una relación de pareja o de convivencia). Si un "
              "artículo solo aplicaría si el abogado confirma un dato, no lo afirmes en el escrito: dilo en el mensaje. "
              "Si el borrador cita una ley o un artículo que no está en las fuentes (por ejemplo un número de ley que no "
              "reconozcas), no lo corrijas por tu cuenta: déjalo y avísalo en el mensaje para que el abogado lo verifique. "
              "Si ves un error evidente en el encabezado (autoridad, tribunal) dilo en el mensaje."
              + (f"\n\nPosibles mejoras que se vieron:\n{mejoras}" if mejoras else "")
              + (f"\n\nIndicaciones del abogado: {datos.indicaciones}" if datos.indicaciones else ""))
    if ficha and modelo_texto:
        if exacto:
            pedido += (f"\n\nAcomoda el borrador al formato del modelo «{ficha['nombre']}»: mismo orden y mismas "
                       "secciones. Los hechos, nombres, cifras y fechas son los del borrador, nunca los del modelo; "
                       "las marcas entre corchetes del modelo que el borrador no tenga se dejan como están.")
        else:
            pedido += (f"\n\nEl modelo «{ficha['nombre']}» es solo una GUÍA, no la norma. El borrador manda: conserva "
                       "lo que el abogado escribió (sus argumentos, su redacción y su estilo) y no borres nada suyo "
                       "salvo lo repetido. Del modelo toma lo que al borrador le falta (secciones, petitorio, fórmulas "
                       "de cierre) y el orden de las partes, y combínalo con coherencia, sin duplicar ni contradecir "
                       "al borrador. Los hechos, nombres, cifras y fechas son los del borrador, nunca los del modelo; "
                       "las marcas entre corchetes del modelo que el borrador no tenga se dejan para que el abogado "
                       "las llene. En el mensaje di brevemente «Conservé: …» y «Agregué del modelo: …».")
        pedido += "\n\nMODELO:\n" + modelo_texto[:14000]
    r = juris_ia.escribir(pedido, datos.texto, fuentes, juris_buscar.referencia, None,
                          existen=juris_buscar.articulos_existentes, actual_es_del_abogado=True)
    if not r["escrito"]:
        raise ValueError("La IA no devolvió el escrito.")
    # segunda pasada: los hechos que la IA dio por ciertos sin que el borrador los diga se marcan «CONFIRMAR»
    avance("Verificando que no se agregó nada que usted no dijo…")
    dudosos = [h for h in juris_ia.hechos_sin_respaldo(datos.texto, r["escrito"]) if h["frase"] in r["escrito"]]
    for h in dudosos:
        r["escrito"] = r["escrito"].replace(h["frase"], h["frase"] + " [CONFIRMAR CON EL CLIENTE]", 1)
    if dudosos:
        r["mensaje"] += ("\n\n> ⚠️ **Confirme estos datos, que no estaban en su borrador:** "
                         + "; ".join(f"«{h['frase']}» ({h['motivo']})" for h in dudosos)
                         + ". Quedaron marcados [CONFIRMAR CON EL CLIENTE] en el escrito: déjelos si son ciertos o bórrelos.")
    con_modelo = ((f", acomodado al modelo **«{ficha['nombre']}»**," if exacto
                   else f", combinado con el modelo **«{ficha['nombre']}»**,") if ficha else "")
    texto = (f"Leí «{datos.nombre}» y mejoré el escrito{con_modelo} con las leyes y sentencias de la biblioteca. Está en la hoja: "
             f"revíselo y pídame los cambios que quiera. Si no le gusta, use «Deshacer» para volver a su borrador."
             f"\n\n{r['mensaje']}\n\n"
             "_Los nombres, cédulas y domicilios no se le mandaron a la IA: en el escrito van como [PERSONA 1], "
             "[CÉDULA 1]… y se llenan en «Datos por llenar» solo al descargar._")
    pedido_usuario = f"Mejorar mi escrito «{datos.nombre}»" + (f"\n\n{datos.indicaciones}" if datos.indicaciones else "")
    mensajes = [{"rol": "usuario", "texto": pedido_usuario},
                {"rol": "asistente", "texto": texto, "fuentes": fuentes, "citadas": r["citadas"], "ia": True,
                 "escrito": "nuevo"}]
    conv_id = cuentas.guardar_conversacion(u["id"], None, mensajes)
    cuentas.guardar_escrito(u["id"], conv_id, datos.texto)    # su borrador queda como versión anterior
    cuentas.guardar_escrito(u["id"], conv_id, r["escrito"])
    try:
        cuentas.contar_escrito(u["id"])
    except Exception:
        pass   # si no se puede contar, el escrito igual se entrega
    return {"conv_id": conv_id}


@app.post("/api/redactar/mejorar")
def mejorar_escrito(datos: PedidoMejorar, u=Depends(usuario_actual)):
    """«Mejórame este escrito»: por partes, los avances y al final {"conv_id": …} o {"error": …}."""
    if len(datos.texto.strip()) < 200:
        raise HTTPException(400, "El escrito casi no tiene texto.")
    datos.texto = datos.texto[:redactar.MAX_CARACTERES]
    datos.nombre = datos.nombre.strip()[:150] or "escrito"
    datos.indicaciones = datos.indicaciones.strip()[:1500]
    return _transmitir(lambda avance: _mejorar(datos, u, avance), u)


class PedidoSugerirModelo(BaseModel):
    texto: str   # el borrador ya sin los datos de las personas
    nombre: str = ""
    indicaciones: str = ""


@app.post("/api/redactar/sugerir-modelo")
def sugerir_modelo_borrador(datos: PedidoSugerirModelo, u=Depends(usuario_actual)):
    """Los modelos que más se parecen al borrador del abogado (sus propios y los de su oficina primero). No usa la IA."""
    try:
        propios = _modelos_del_abogado(u)
    except Exception:
        propios = []
    pista = f"{datos.nombre} {datos.indicaciones} {datos.texto[:2500]}"
    return {"modelos": modelos.sugerir(pista, propios=propios)}


class TextoEscrito(BaseModel):
    texto: str


def con_propios(u=Depends(usuario_actual)) -> dict:
    """Sus propios modelos y documentos: todos los planes menos el Aspirante."""
    if not cuentas.con_propios(u["plan"]):
        raise HTTPException(403, SIN_PROPIOS)
    return u


MAX_ESCRITO = 60_000   # caracteres: una demanda larga cabe de sobra


def _texto_escrito(e: TextoEscrito) -> str:
    texto = e.texto.replace("\r\n", "\n").strip()
    if not texto:
        raise HTTPException(400, "El escrito está vacío.")
    if len(texto) > MAX_ESCRITO:
        raise HTTPException(413, "El escrito es demasiado largo.")
    return texto


@app.put("/api/conversaciones/{conv_id}/escrito")
def escrito_guardar(conv_id: int, e: TextoEscrito, u=Depends(usuario_actual)):
    """Lo que el abogado corrigió a mano en el escrito."""
    if not cuentas.abrir_conversacion(u["id"], conv_id):
        raise HTTPException(404, "Esa conversación ya no existe.")
    return cuentas.guardar_escrito(u["id"], conv_id, _texto_escrito(e))


@app.post("/api/conversaciones/{conv_id}/escrito/deshacer")
def escrito_deshacer(conv_id: int, u=Depends(usuario_actual)):
    escrito = cuentas.deshacer_escrito(u["id"], conv_id)
    if not escrito:
        raise HTTPException(404, "Esa conversación no tiene escrito.")
    return escrito


@app.get("/api/modelos")
def modelos_lista(u=Depends(usuario_actual)):
    """Los modelos de escritos, para elegir uno por grupo y materia, los que subió el abogado y los que
    comparten sus colegas de oficina."""
    try:
        suyos = _modelos_del_abogado(u)
    except Exception:
        suyos = []
    return {"modelos": modelos.lista(), "propios": [m for m in suyos if m["propio"]],
            "limite": cuentas.MAX_MODELOS_PROPIOS,
            "oficina": [m for m in suyos if m.get("oficina")], "grupos": modelos.GRUPOS, "materias": modelos.MATERIAS}


@app.get("/api/modelos/{clave}")
def modelo_ver(clave: str, u=Depends(usuario_actual)):
    ficha, texto = _modelo(clave, u)
    if not texto:
        raise HTTPException(404, "Ese modelo no existe.")
    return {**ficha, "texto": texto}


MAX_MB_MODELO = 5


@app.post("/api/modelos/leer")
async def modelo_leer(request: Request, u=Depends(con_propios)):
    """Convierte el Word que sube el abogado en el texto de un modelo, sin guardarlo todavía: primero lo
    revisa y marca los nombres. Los datos que se reconocen (cédulas, montos…) ya salen como datos por llenar.
    El Word no se guarda ni pasa por la IA."""
    nombre = unquote(request.headers.get("X-Nombre", "")).strip() or "modelo"
    if pathlib.Path(nombre).suffix.lower() != ".docx":
        raise HTTPException(400, f"«{nombre}»: suba el modelo en Word (.docx). Si es un .doc, ábralo en Word y "
                                 "guárdelo como .docx.")
    contenido = await request.body()
    if len(contenido) > MAX_MB_MODELO * 1024 * 1024:
        raise HTTPException(413, f"«{nombre}» pesa más de {MAX_MB_MODELO} MB.")
    try:
        texto = modelos.de_word(contenido)
    except Exception:
        raise HTTPException(422, f"«{nombre}» no se pudo leer. Verifique que sea un Word válido.")
    if not texto:
        raise HTTPException(422, f"«{nombre}» no tiene texto.")
    texto, cambios = modelos.quitar_datos(texto[:MAX_ESCRITO])
    return {"nombre": pathlib.Path(nombre).stem, "texto": texto, "cambios": cambios}


class ModeloPropio(BaseModel):
    nombre: str
    grupo: str = ""
    materia: str = ""
    texto: str
    # que lo vean y lo usen también los abogados de su oficina
    compartido: bool = False


def _modelo_propio(m: ModeloPropio, u: dict) -> tuple:
    nombre = m.nombre.strip()[:120]
    if not nombre:
        raise HTTPException(400, "Póngale un nombre al modelo.")
    grupo = m.grupo if m.grupo in modelos.GRUPOS else ""
    materia = m.materia if m.materia in modelos.MATERIAS else ""
    return nombre, grupo, materia, _texto_escrito(TextoEscrito(texto=m.texto)), m.compartido and bool(u["oficina"])


@app.post("/api/modelos/propios")
def modelo_propio_crear(m: ModeloPropio, u=Depends(con_propios)):
    try:
        modelo_id = cuentas.guardar_modelo_propio(u["id"], None, *_modelo_propio(m, u))
    except ValueError as ex:
        raise HTTPException(400, str(ex))
    return modelos.propio(cuentas.leer_modelo_propio(u["id"], modelo_id))


@app.put("/api/modelos/propios/{modelo_id}")
def modelo_propio_cambiar(modelo_id: int, m: ModeloPropio, u=Depends(con_propios)):
    try:
        cuentas.guardar_modelo_propio(u["id"], modelo_id, *_modelo_propio(m, u))
    except ValueError as ex:
        raise HTTPException(404, str(ex))
    return modelos.propio(cuentas.leer_modelo_propio(u["id"], modelo_id))


@app.delete("/api/modelos/propios/{modelo_id}")
def modelo_propio_borrar(modelo_id: int, u=Depends(usuario_actual)):
    cuentas.borrar_modelo_propio(u["id"], modelo_id)
    return {"ok": True}


@app.post("/api/escrito/{formato}")
def escrito_descargar(formato: str, e: TextoEscrito, u=Depends(usuario_actual)):
    """El escrito en Word o PDF, ya con los datos que llenó el abogado (esos datos no pasan por la IA)."""
    if formato not in ("docx", "pdf"):
        raise HTTPException(404, "Ese formato no existe.")
    texto = _texto_escrito(e)
    try:
        contenido = pdf_escrito(texto) if formato == "pdf" else generar_escrito(texto)
    except Exception as ex:
        raise HTTPException(500, f"No se pudo armar el documento: {ex}")
    return _archivo(contenido, nombre_escrito(texto, formato))


@app.get("/api/escritos")
def escritos(u=Depends(usuario_actual)):
    """El historial de escritos del abogado (sala Redacción): cada escrito que Papiniano le redactó, con su texto.
    Los datos por llenar no están aquí: quedan en el navegador del abogado y solo se ponen al descargar."""
    return cuentas.escritos_guardados(u["id"])


@app.post("/api/escritos/{conv_id}/copiar")
def escrito_copiar(conv_id: int, u=Depends(usuario_actual)):
    """«Hacer otra como esta»: una conversación nueva con el mismo escrito, lista para pedirle cambios a Papiniano."""
    nuevo = cuentas.copiar_con_escrito(u["id"], conv_id)
    if not nuevo:
        raise HTTPException(404, "Ese escrito ya no está (la conversación se borró).")
    return {"id": nuevo}


@app.get("/api/pagina")
def pagina(url: str, n: int, u=Depends(usuario_actual)):
    """La página citada del PDF oficial, como imagen (ver jurisprudencia/visor.py)."""
    if not url.startswith(FUENTES_PERMITIDAS):
        raise HTTPException(400, "Esa fuente no se puede abrir aquí.")
    try:
        png, total = juris_visor.pagina_png(url, n)
    except Exception:
        raise HTTPException(502, "No se pudo abrir la página. Use «Abrir el PDF oficial».")
    return Response(png, media_type="image/png",
                    headers={"X-Total-Paginas": str(total), "Cache-Control": "private, max-age=86400"})


# ── BIBLIOTECA ───────────────────────────────────
@app.get("/api/documentos")
def documentos(u=Depends(usuario_actual)):
    if not juris_db.configurada():
        return {"configurada": False, "documentos": []}
    try:
        return {"configurada": True, "documentos": juris_proc.mis_documentos(u["id"])}
    except Exception:
        raise HTTPException(503, "No se pudieron leer sus documentos. Intente de nuevo en un momento.")


@app.post("/api/documentos")
async def subir_documento(request: Request, u=Depends(con_propios)):
    """El archivo llega tal cual en el cuerpo; el nombre, en el encabezado X-Nombre (codificado)."""
    if not juris_db.configurada():
        raise HTTPException(503, "Falta configurar el buscador.")
    nombre = unquote(request.headers.get("X-Nombre", "")).strip() or "documento"
    ext = pathlib.Path(nombre).suffix.lower()
    if ext not in (".pdf", ".docx"):
        raise HTTPException(400, f"«{nombre}»: solo se aceptan PDF o Word (.docx).")
    if int(request.headers.get("content-length") or 0) > MAX_MB_SUBIDA * 1024 * 1024:
        raise HTTPException(413, f"«{nombre}» pesa más de {MAX_MB_SUBIDA} MB.")
    contenido = await request.body()
    if len(contenido) > MAX_MB_SUBIDA * 1024 * 1024:
        raise HTTPException(413, f"«{nombre}» pesa más de {MAX_MB_SUBIDA} MB.")
    DIR_SUBIDAS.mkdir(exist_ok=True)
    ruta = DIR_SUBIDAS / f"u{u['id']}_{uuid.uuid4().hex[:10]}{ext}"
    ruta.write_bytes(contenido)

    def procesar():
        try:
            return juris_proc.subir_documento(str(ruta), u["id"], nombre)
        finally:
            ruta.unlink(missing_ok=True)

    from starlette.concurrency import run_in_threadpool
    try:
        r = await run_in_threadpool(procesar)
    except juris_proc.DocumentoSinTexto as ex:
        raise HTTPException(422, f"«{nombre}»: {ex} Por ahora solo se leen PDF digitales y Word.")
    except Exception:
        raise HTTPException(422, f"«{nombre}» no se pudo leer. Verifique que sea un PDF o Word válido.")
    return {"titulo": nombre, "numero": r.get("numero") or "", "paginas": r["paginas"]}


@app.delete("/api/documentos/{doc_id}")
def borrar_documento(doc_id: int, u=Depends(usuario_actual)):
    juris_proc.borrar_documento(doc_id, u["id"])
    return {"ok": True}


# ── REDACCIÓN (solo cuentas con plantillas) ──────
def con_plantillas(u=Depends(usuario_actual)) -> dict:
    if not u["plantillas"]:
        raise HTTPException(403, "Su cuenta no tiene las plantillas de solicitudes.")
    return u


def _archivo(contenido: bytes, nombre: str, **cabeceras) -> Response:
    tipo = ("application/pdf" if nombre.endswith(".pdf")
            else "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    return Response(contenido, media_type=tipo, headers={
        "Content-Disposition": f"attachment; filename*=UTF-8''{quote(nombre)}", "X-Nombre": quote(nombre),
        **cabeceras})


@app.get("/api/redaccion")
def redaccion_datos(u=Depends(con_plantillas)):
    """Las plantillas con sus valores iniciales (fechas de hoy) y las listas de tribunales y salas."""
    return {"plantillas": [{"clave": k, "nombre": p["nombre"], "sub": p["sub"], "valores": p["valores"](),
                            "requeridos": p["requeridos"]}
                           for k, p in redaccion.PLANTILLAS.items()],
            "listas": redaccion.LISTAS}


class Documento(BaseModel):
    datos: dict
    editando_id: int | None = None   # Reporte de Audiencia abierto desde el historial con «Editar»


@app.post("/api/redaccion/{clave}/{formato}")
def redaccion_generar(clave: str, formato: str, doc: Documento, u=Depends(con_plantillas)):
    if clave not in redaccion.PLANTILLAS or formato not in ("docx", "pdf"):
        raise HTTPException(404, "Esa plantilla no existe.")
    try:
        contenido, nombre = redaccion.generar(clave, doc.datos, formato)
    except ValueError as ex:
        raise HTTPException(400, str(ex))
    except Exception as ex:
        raise HTTPException(500, f"No se pudo armar el documento: {ex}")
    guardado = ""
    if redaccion.PLANTILLAS[clave].get("historial"):
        try:
            historial.guardar(historial.desde_reporte(doc.datos), datos=doc.datos, id_=doc.editando_id)
            guardado = "si"
        except Exception:
            guardado = "no"   # el documento sale igual; la pantalla avisa que no quedó en el historial
    return _archivo(contenido, nombre, **({"X-Historial": guardado} if guardado else {}))


@app.get("/api/historial")
def historial_lista(u=Depends(con_plantillas)):
    """Los reportes generados, en orden de creación (numero 1 es el primero)."""
    try:
        return [{**e, "numero": n} for n, e in enumerate(historial.listar(), start=1)]
    except Exception as ex:
        raise HTTPException(503, f"No se pudo leer el historial: {ex}")


@app.delete("/api/historial/{id_}")
def historial_borrar(id_: int, u=Depends(con_plantillas)):
    historial.borrar(id_)
    return {"ok": True}


@app.get("/api/historial/word")
def historial_word(u=Depends(con_plantillas)):
    """Todo el historial en Word, con el formato de EXPEDIENTES."""
    return _archivo(generar_expedientes(historial.listar()), f"EXPEDIENTES {datetime.now(ZONA_RD).year}.docx")


# ── USUARIOS (solo administradores) ──────────────
def solo_admin(u=Depends(usuario_actual)) -> dict:
    if not u["es_admin"]:
        raise HTTPException(403, "Solo los administradores pueden ver esto.")
    return u


@app.get("/api/errores")
def errores(u=Depends(solo_admin)):
    return cuentas.listar_errores()


@app.delete("/api/errores")
def borrar_errores(u=Depends(solo_admin)):
    cuentas.borrar_errores()
    _abiertos().clear()
    return {"ok": True}


class AvisoCliente(BaseModel):
    ruta: str
    metodo: str = "GET"
    estado: int = 0


@app.post("/api/errores/cliente")
def aviso_cliente(datos: AvisoCliente, u=Depends(usuario_actual)):
    """El navegador avisa que uno de sus pedidos no recibió respuesta válida (el servidor estaba despertando,
    el proxy de Render lo cortó, se cayó el internet del abogado): queda en el mismo panel de errores, marcado
    como aviso del navegador. Si el servidor está caído del todo este aviso también se pierde; de eso ve Render."""
    ruta = datos.ruta.strip().split("?")[0]
    if not ruta.startswith("/api/") or len(ruta) > 200:
        raise HTTPException(400, "Aviso inválido.")
    metodo = datos.metodo.strip().upper()[:10] or "GET"
    cuentas.registrar_error(
        metodo, ruta, "Sin respuesta" if datos.estado == 0 else f"HTTP {datos.estado}",
        "Aviso del navegador: el pedido no recibió una respuesta válida.",
        f"El navegador de {u['nombre'] or u['usuario']} no recibió respuesta válida de {metodo} {ruta} "
        f"(estado {datos.estado or 'sin conexión'}). Suele pasar mientras el servidor de Render despierta o "
        "su proxy corta el pedido; si se repite seguido, revisar Render.", u["id"])
    _abiertos().add((u["id"], ruta))
    return {"ok": True}


@app.get("/api/usuarios/promociones.csv")
def correos_promociones(u=Depends(solo_admin)):
    """Para el administrador: los correos que aceptaron promociones, listos para subir a Brevo o Mailchimp."""
    import csv
    import io
    salida = io.StringIO()
    hoja = csv.writer(salida)
    hoja.writerow(["nombre", "correo", "acepto_el"])
    for x in cuentas.correos_para_promociones():
        fecha = time.strftime("%Y-%m-%d", time.localtime(x["promociones_fecha"])) if x.get("promociones_fecha") else ""
        hoja.writerow([x["nombre"] or x["usuario"], x["email"], fecha])
    # con BOM para que Excel lea bien las tildes
    return Response("\ufeff" + salida.getvalue(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="papiniano-promociones.csv"'})


@app.get("/api/usuarios")
def usuarios(u=Depends(solo_admin)):
    return [{**x, "es_admin": bool(x["es_admin"]), "activo": bool(x["activo"]), "plantillas": bool(x["plantillas"]),
             "email": x["email"] or "", "plan": x["plan"] or "activo", "oficina": x["oficina"] or ""}
            for x in cuentas.panel_usuarios()]


@app.get("/api/usuarios/resumen")
def usuarios_resumen(u=Depends(solo_admin)):
    """Los números de arriba del panel: cuántos hay, cuántos son nuevos, cuántos en prueba y quiénes entraron."""
    return cuentas.resumen_panel(cuentas.panel_usuarios())


# ── API INTERNA DE SEGUIMIENTO (solo lectura) ────
# Para Prieto, el asistente del dueño que da seguimiento a los clientes (seguimiento.py dice qué devuelve). Entra con
# «Authorization: Bearer <clave>»; la clave vive solo en la variable PRIETO_API_TOKEN de Render (el repositorio es
# público) y, sin ella, esta dirección no existe (404). Solo lee: no cambia nada en la base.
PRIETO_POR_HORA = 30
_PRIETO: list = []   # cuándo fueron las llamadas buenas de la última hora (en memoria: si Render reinicia, vuelve a cero)


@app.get("/api/interno/usuarios")
def interno_usuarios(request: Request, desde: str = ""):
    clave = os.environ.get("PRIETO_API_TOKEN", "").strip()
    if not clave:
        return JSONResponse({"detail": "No existe."}, 404)   # igual que cualquier dirección que no existe
    # quien prueba claves: 6 fallos seguidos desde la misma conexión la frenan 15 minutos. Los fallos no gastan las 30
    # llamadas de Prieto (si las gastaran, cualquiera podría dejarlo sin consultas)
    if _demasiados_intentos(request, "prieto"):
        return JSONResponse({"detail": "Demasiados intentos."}, 429, headers={"Retry-After": "900"})
    dada = request.headers.get("authorization", "")
    if not dada.startswith("Bearer ") or not secrets.compare_digest(dada[7:].strip().encode(), clave.encode()):
        _fallo(request, "prieto")
        return JSONResponse({"detail": "No autorizado."}, 401, headers={"WWW-Authenticate": "Bearer"})
    ahora = time.time()
    _PRIETO[:] = [t for t in _PRIETO if ahora - t < 3600]
    if len(_PRIETO) >= PRIETO_POR_HORA:
        espera = int(3600 - (ahora - _PRIETO[0])) + 1
        return JSONResponse({"detail": f"Máximo {PRIETO_POR_HORA} consultas por hora."}, 429,
                            headers={"Retry-After": str(espera)})
    try:
        inicio = seguimiento.inicio_del_dia(desde) if desde else None
    except ValueError:
        return JSONResponse({"detail": "«desde» va como AAAA-MM-DD."}, 400)
    _PRIETO.append(ahora)
    return JSONResponse(seguimiento.informe(int(ahora), inicio), headers={"Cache-Control": "no-store"})


class NuevoUsuario(BaseModel):
    usuario: str
    nombre: str = ""
    clave: str
    email: str = ""
    es_admin: bool = False
    plantillas: bool = False


@app.post("/api/usuarios")
def crear_usuario(datos: NuevoUsuario, u=Depends(solo_admin)):
    try:
        cuentas.crear_usuario(datos.usuario, datos.clave, datos.nombre, datos.es_admin, email=datos.email,
                              plantillas=datos.plantillas)
    except ValueError as ex:
        raise HTTPException(400, str(ex))
    return {"ok": True}


class CambioUsuario(BaseModel):
    plan: str | None = None
    email: str | None = None
    activo: bool | None = None
    plantillas: bool | None = None
    # pidió que no le escriban más (Ley 172-13); la API de seguimiento lo pasa tal cual
    no_contactar: bool | None = None
    # la oficina en la que queda (null: sin oficina); solo cuenta si viene en el pedido
    oficina_id: int | None = None


@app.patch("/api/usuarios/{uid}")
def cambiar_usuario(uid: int, c: CambioUsuario, u=Depends(solo_admin)):
    # su propia cuenta no se puede vencer ni desactivar (se quedaría afuera)
    if uid == u["id"] and (c.plan is not None or c.activo is not None):
        raise HTTPException(400, "No puede cambiar el plan ni desactivar su propia cuenta.")
    try:
        if c.plan is not None:
            cuentas.cambiar_plan(uid, c.plan)
        if c.email is not None:
            cuentas.asignar_email(uid, c.email.strip().lower())
        if c.activo is not None:
            cuentas.cambiar_activo(uid, c.activo)
        if c.plantillas is not None:
            cuentas.cambiar_plantillas(uid, c.plantillas)
        if c.no_contactar is not None:
            cuentas.poner_no_contactar(uid, c.no_contactar)
        if "oficina_id" in c.model_fields_set:
            cuentas.poner_en_oficina(uid, c.oficina_id)
    except ValueError as ex:
        raise HTTPException(400, str(ex))
    return {"ok": True}


@app.get("/api/oficinas")
def oficinas(u=Depends(solo_admin)):
    return cuentas.listar_oficinas()


class NuevaOficina(BaseModel):
    nombre: str
    dueno_id: int
    # los que paga: uno por abogado, el dueño incluido
    asientos: int = cuentas.ASIENTOS_MINIMOS


@app.post("/api/oficinas")
def oficina_crear(datos: NuevaOficina, u=Depends(solo_admin)):
    try:
        return {"id": cuentas.crear_oficina(datos.nombre, datos.dueno_id, datos.asientos)}
    except ValueError as ex:
        raise HTTPException(400, str(ex))


class CambioOficina(BaseModel):
    nombre: str | None = None
    plan: str | None = None
    asientos: int | None = None


@app.patch("/api/oficinas/{oid}")
def oficina_cambiar(oid: int, c: CambioOficina, u=Depends(solo_admin)):
    try:
        cuentas.cambiar_oficina(oid, c.nombre, c.plan, c.asientos)
    except ValueError as ex:
        raise HTTPException(400, str(ex))
    return {"ok": True}


@app.delete("/api/oficinas/{oid}")
def oficina_borrar(oid: int, u=Depends(solo_admin)):
    cuentas.borrar_oficina(oid)
    return {"ok": True}


# ── MI OFICINA (plan Buffet) ───────────────────
def _mi_oficina(u: dict) -> dict:
    """Su oficina (None si no tiene) y las oficinas que lo agregaron y esperan que acepte."""
    return {"oficina": cuentas.mi_oficina(u["id"]), "invitaciones": cuentas.invitaciones_de(u)}


def _en_oficina(accion):
    """Hace el cambio; si no se puede, el motivo le llega al abogado como mensaje."""
    try:
        accion()
    except PermissionError as ex:
        raise HTTPException(403, str(ex))
    except ValueError as ex:
        raise HTTPException(400, str(ex))


@app.get("/api/oficina")
def oficina(u=Depends(usuario_actual)):
    return _mi_oficina(u)


class Correo(BaseModel):
    email: str


@app.post("/api/oficina/invitaciones")
def oficina_invitar(datos: Correo, u=Depends(usuario_actual)):
    _en_oficina(lambda: cuentas.invitar(u["id"], datos.email))
    return _mi_oficina(u)


@app.post("/api/oficina/invitaciones/cancelar")
def oficina_cancelar(datos: Correo, u=Depends(usuario_actual)):
    _en_oficina(lambda: cuentas.cancelar_invitacion(u["id"], datos.email))
    return _mi_oficina(u)


@app.delete("/api/oficina/abogados/{uid}")
def oficina_quitar(uid: int, u=Depends(usuario_actual)):
    _en_oficina(lambda: cuentas.quitar_abogado(u["id"], uid))
    return _mi_oficina(u)


@app.post("/api/oficina/unirme/{oid}")
def oficina_unirme(oid: int, u=Depends(usuario_actual)):
    _en_oficina(lambda: cuentas.aceptar_invitacion(u, oid))
    return {"ok": True}


@app.post("/api/oficina/rechazar/{oid}")
def oficina_rechazar(oid: int, u=Depends(usuario_actual)):
    cuentas.rechazar_invitacion(u, oid)
    return {"ok": True}


@app.post("/api/oficina/salir")
def oficina_salir(u=Depends(usuario_actual)):
    _en_oficina(lambda: cuentas.salir_de_oficina(u))
    return {"ok": True}


# ── EXPEDIENTES Y AGENDA ─────────────────────────
# Del plan Abogado y del Buffet (en una oficina, compartidos por todos sus abogados): el Aspirante no los trae.
SIN_EXPEDIENTES = "Expedientes y Agenda vienen con el plan Abogado. Para pasar al plan Abogado, escríbanos."


def con_expedientes(u=Depends(usuario_actual)) -> dict:
    if not cuentas.con_propios(u["plan"]):
        raise HTTPException(403, SIN_EXPEDIENTES)
    return u


class DatosExpediente(BaseModel):
    cliente: str
    asunto: str = ""
    numero: str = ""
    tribunal: str = ""
    contraparte: str = ""
    notas: str = ""
    estado: str = "activo"
    responsable_id: int | None = None


class DatosFecha(BaseModel):
    titulo: str
    tipo: str = "audiencia"
    fecha: str
    hora: str = ""
    lugar: str = ""
    notas: str = ""
    expediente_id: int | None = None
    responsable_id: int | None = None


class EnExpediente(BaseModel):
    expediente_id: int | None = None


class DocumentoDeBiblioteca(BaseModel):
    doc_id: int


def _caso(accion):
    """Hace el cambio; si no se puede, el motivo le llega al abogado como mensaje."""
    try:
        return accion()
    except LookupError as ex:
        raise HTTPException(404, str(ex))
    except ValueError as ex:
        raise HTTPException(400, str(ex))


def _expediente_completo(u: dict, exp_id: int) -> dict:
    """El expediente con sus documentos de la Biblioteca que todavía existen (se pudieron borrar allá)."""
    x = _caso(lambda: expedientes.leer(u, exp_id))
    if x["documentos"] and juris_db.configurada():
        try:
            existen = {d["id"] for d in juris_proc.mis_documentos(u["id"])}
            x["documentos"] = [d for d in x["documentos"] if d["id"] in existen]
        except Exception:
            pass   # si la otra base no responde, se muestran como estaban
    return x


@app.get("/api/expedientes")
def expedientes_lista(u=Depends(con_expedientes)):
    return expedientes.listar(u)


@app.post("/api/expedientes")
def expediente_crear(datos: DatosExpediente, u=Depends(con_expedientes)):
    exp_id = _caso(lambda: expedientes.guardar(u, None, datos.model_dump()))
    return _expediente_completo(u, exp_id)


@app.get("/api/expedientes/{exp_id}")
def expediente_ver(exp_id: int, u=Depends(con_expedientes)):
    return _expediente_completo(u, exp_id)


@app.put("/api/expedientes/{exp_id}")
def expediente_cambiar(exp_id: int, datos: DatosExpediente, tareas: BackgroundTasks, u=Depends(con_expedientes)):
    _caso(lambda: expedientes.guardar(u, exp_id, datos.model_dump()))
    # el cliente y el asunto van en sus fechas del calendario de Google
    tareas.add_task(calendario_google.al_cambiar_varias, _fechas_de(exp_id))
    return _expediente_completo(u, exp_id)


@app.delete("/api/expedientes/{exp_id}")
def expediente_borrar(exp_id: int, tareas: BackgroundTasks, u=Depends(con_expedientes)):
    fechas = _fechas_de(exp_id)   # antes de borrarlo: con él se borran sus fechas
    _caso(lambda: expedientes.borrar(u, exp_id))
    tareas.add_task(calendario_google.al_cambiar_varias, fechas)
    return {"ok": True}


class DatosReporte(BaseModel):
    texto: str
    fecha: str = ""   # el día de la audiencia (AAAA-MM-DD); por defecto, hoy


@app.post("/api/expedientes/{exp_id}/reporte-audiencia")
def expediente_reporte_audiencia(exp_id: int, datos: DatosReporte, tareas: BackgroundTasks, u=Depends(con_expedientes)):
    """El abogado cuenta qué pasó en la audiencia: Papiniano lo lee, guarda el reporte en el expediente y pone en la
    agenda (enlazadas al expediente) la próxima audiencia y los plazos. Los nombres no llegan a la IA."""
    texto = datos.texto.replace("\r\n", "\n").strip()[:6000]
    if len(texto) < 25:
        raise HTTPException(400, "Cuente un poco más de lo que pasó en la audiencia.")
    x = _caso(lambda: expedientes.leer(u, exp_id))
    hoy = expedientes.hoy()
    try:
        dia = datetime.strptime(datos.fecha.strip()[:10], "%Y-%m-%d").date() if datos.fecha.strip() else hoy
    except ValueError:
        raise HTTPException(400, "La fecha de la audiencia no es válida.")
    try:
        cuentas.registrar_pregunta(u["id"], _plan_topes(u))   # cuenta como una consulta del día
    except ValueError as ex:
        raise HTTPException(429, str(ex))
    except Exception:
        pass   # si no se puede contar, no se le niega
    oculto, mapa, _ = redactar.quitar_datos_caso(texto)
    try:
        analisis = juris_ia.analizar_audiencia(oculto, hoy.isoformat())
    except juris_ia.LimiteAlcanzado:
        raise HTTPException(503, "Se alcanzó el límite gratis de la IA por ahora; intente en un minuto.")
    except (ValueError, KeyError) as ex:
        print(f"El reporte de audiencia falló: {ex}", flush=True)
        raise HTTPException(502, "No pude leer el reporte. Cuéntelo de nuevo con otras palabras.")

    def devolver(t: str) -> str:   # los nombres que se ocultaron vuelven (solo en el servidor del propio abogado)
        for clave, valor in mapa.items():
            t = t.replace(f"[{clave}]", valor)
        return t

    resumen = devolver(analisis["resumen"])
    pendientes = [devolver(p) for p in analisis["pendientes"]]
    yaestan = {(f["fecha"], f["titulo"]) for f in x["fechas"]}
    puestas = []
    items, omitidas = audiencia.armar_agenda(analisis, dia, hoy)
    for it in items:
        it["titulo"], it["notas"], it["lugar"] = devolver(it["titulo"]), devolver(it["notas"]), devolver(it["lugar"])
        if (it["fecha"], it["titulo"]) in yaestan:
            continue
        verificar = it.pop("verificar")
        fecha_id = _caso(lambda: expedientes.guardar_fecha(u, None, {**it, "expediente_id": exp_id}))
        puestas.append({"id": fecha_id, "tipo": it["tipo"], "titulo": it["titulo"], "fecha": it["fecha"],
                        "hora": it["hora"], "verificar": verificar})
    _caso(lambda: expedientes.guardar_reporte(u, exp_id, texto, resumen, pendientes, puestas))
    for p in puestas:   # que lleguen también a su Google Calendar, si lo conectó
        tareas.add_task(calendario_google.al_cambiar, p["id"])
    return {"expediente": _expediente_completo(u, exp_id), "puestas": puestas, "resumen": resumen,
            "pendientes": pendientes, "omitidas": omitidas}


@app.delete("/api/expedientes/{exp_id}/reportes/{reporte_id}")
def expediente_borrar_reporte(exp_id: int, reporte_id: int, u=Depends(con_expedientes)):
    _caso(lambda: expedientes.borrar_reporte(u, exp_id, reporte_id))
    return _expediente_completo(u, exp_id)


def _fechas_de(exp_id: int) -> list:
    try:
        return expedientes.fechas_de_expediente(exp_id)
    except Exception:
        return []


@app.post("/api/expedientes/{exp_id}/documentos")
def expediente_poner_documento(exp_id: int, datos: DocumentoDeBiblioteca, u=Depends(con_expedientes)):
    """Guarda en el expediente uno de sus documentos de la Biblioteca (solo los suyos)."""
    try:
        doc = next((d for d in juris_proc.mis_documentos(u["id"]) if d["id"] == datos.doc_id), None)
    except Exception:
        raise HTTPException(503, "No se pudieron leer sus documentos. Intente de nuevo en un momento.")
    if not doc:
        raise HTTPException(404, "Ese documento ya no está en su Biblioteca.")
    _caso(lambda: expedientes.poner_documento(u, exp_id, doc["id"], doc["titulo"] or "Documento"))
    return _expediente_completo(u, exp_id)


@app.delete("/api/expedientes/{exp_id}/documentos/{doc_id}")
def expediente_quitar_documento(exp_id: int, doc_id: int, u=Depends(con_expedientes)):
    _caso(lambda: expedientes.quitar_documento(u, exp_id, doc_id))
    return _expediente_completo(u, exp_id)


@app.put("/api/conversaciones/{conv_id}/expediente")
def conversacion_en_expediente(conv_id: int, datos: EnExpediente, u=Depends(con_expedientes)):
    """Guarda la conversación (con su escrito) en un expediente, o la saca (expediente_id null)."""
    _caso(lambda: expedientes.poner_conversacion(u, conv_id, datos.expediente_id))
    return {"expediente": expedientes.de_conversacion(u, conv_id)}


@app.get("/api/agenda")
def agenda(desde: str = "", hasta: str = "", u=Depends(con_expedientes)):
    """Las fechas entre dos días (AAAA-MM-DD, los dos incluidos); sin días, las de los próximos 7."""
    hoy = expedientes.hoy()
    return _caso(lambda: expedientes.agenda(u, desde or hoy.isoformat(), hasta or (hoy + timedelta(days=7)).isoformat()))


@app.post("/api/agenda")
def fecha_crear(datos: DatosFecha, tareas: BackgroundTasks, u=Depends(con_expedientes)):
    fecha_id = _caso(lambda: expedientes.guardar_fecha(u, None, datos.model_dump()))
    tareas.add_task(calendario_google.al_cambiar, fecha_id)
    return {"id": fecha_id}


@app.put("/api/agenda/{fecha_id}")
def fecha_cambiar(fecha_id: int, datos: DatosFecha, tareas: BackgroundTasks, u=Depends(con_expedientes)):
    antes = _donde_fecha(fecha_id)
    _caso(lambda: expedientes.guardar_fecha(u, fecha_id, datos.model_dump()))
    tareas.add_task(calendario_google.al_cambiar, fecha_id, antes)
    return {"id": fecha_id}


@app.delete("/api/agenda/{fecha_id}")
def fecha_borrar(fecha_id: int, tareas: BackgroundTasks, u=Depends(con_expedientes)):
    antes = _donde_fecha(fecha_id)
    _caso(lambda: expedientes.borrar_fecha(u, fecha_id))
    tareas.add_task(calendario_google.al_cambiar, fecha_id, antes)
    return {"ok": True}


def _donde_fecha(fecha_id: int):
    """De quién era la fecha antes de cambiarla o borrarla: para quitarla de los calendarios de Google que ya no la
    ven. Si no se puede leer, el cambio sigue igual (el repaso de cada 6 horas lo arregla)."""
    try:
        return expedientes.donde_fecha(fecha_id)
    except Exception:
        return None


# ── SU AGENDA EN EL CALENDARIO DEL CELULAR (calendario.py) ──
CALENDARIO_DIAS_ATRAS = 180   # lo que ya pasó también se ve allá, hasta seis meses atrás


class CambioCalendario(BaseModel):
    cambiar: bool = False


@app.post("/api/calendario")
def calendario_enlace(datos: CambioCalendario, u=Depends(con_expedientes)):
    """El enlace secreto de su agenda, para suscribirse desde Google Calendar, el iPhone o Outlook. Con «cambiar», uno
    nuevo: el anterior deja de servir."""
    clave = cuentas.clave_calendario(u["id"], datos.cambiar)
    return {"enlace": f"{_origen()}/api/calendario/{clave}.ics"}


@app.get("/api/calendario/{clave}.ics")
def calendario_ics(clave: str, mias: str = ""):
    """La agenda como calendario .ics. Lo piden los servidores de Google, Apple o Microsoft sin sesión: la clave (32
    bytes al azar) es la llave. Sin el bloqueo por intentos fallidos de la entrada: esos pedidos salen de las mismas
    direcciones de Google para miles de personas, y un enlace viejo que siga pidiéndose dejaría sin calendario a otros.
    En una oficina, «mias=1» trae solo las que lleva él."""
    try:
        u = cuentas.usuario_de_calendario(clave)
    except Exception:
        raise HTTPException(503, "No se pudo conectar con la base de datos.")
    if not u:
        raise HTTPException(404, "No existe.")
    desde = (expedientes.hoy() - timedelta(days=CALENDARIO_DIAS_ATRAS)).isoformat()
    fechas = expedientes.agenda(u, desde, "9999-12-31")
    if mias == "1" and u["oficina"]:
        fechas = [f for f in fechas if (f["responsable"] or {}).get("id") == u["id"]]
    return Response(calendario.ics(fechas, f"{_origen()}/agenda"), media_type="text/calendar; charset=utf-8",
                    headers={"Content-Disposition": 'inline; filename="papiniano.ics"'})


# ── SU AGENDA EN SU GOOGLE CALENDAR, AL MOMENTO (calendario_google.py) ──
# Mientras Google no apruebe el permiso del calendario, solo el administrador lo ve (CALENDARIO_GOOGLE=todos lo abre).
NO_CONECTA = "No se pudo conectar con Google Calendar. Intente otra vez en un momento."
SIN_BASE = "No se pudo conectar con la base de datos. Intente en un momento."


class PasarCalendario(BaseModel):
    mias: bool | None = None


@app.get("/api/calendario/google")
def calendario_google_estado(tareas: BackgroundTasks, u=Depends(con_expedientes)):
    """Si puede conectar su Google Calendar y cómo está. Al abrir la Agenda, si hace rato que no se pasa todo, se pasa
    de fondo."""
    if not calendario_google.disponible(u):
        return {"disponible": False}
    try:
        if calendario_google.toca_repasar(u["id"]):
            tareas.add_task(calendario_google.pasar_todo_seguro, u["id"])
        return {"disponible": True, **calendario_google.estado(u["id"])}
    except Exception:
        raise HTTPException(503, SIN_BASE)


@app.get("/api/calendario/google/conectar")
def calendario_google_conectar(request: Request, mias: str = "1", u=Depends(con_expedientes)):
    """Lo manda a Google a dar el permiso del calendario; vuelve por /oauth_callback (_vuelta_calendario)."""
    if not calendario_google.disponible(u):
        raise HTTPException(404, "Todavía no se puede conectar Google Calendar.")
    estado = secrets.token_urlsafe(24)
    r = RedirectResponse(calendario_google.url_permiso(_vuelta_google(request), estado, u["email"]), 302)
    # el estado se compara a la vuelta, como en «Entrar con Google»
    r.set_cookie("google_estado", estado, max_age=600, httponly=True, samesite="lax", secure=SEGURO, path="/")
    r.set_cookie("google_para", "calendario-mias" if mias == "1" else "calendario-todas", max_age=600, httponly=True,
                 samesite="lax", secure=SEGURO, path="/")
    return r


def _vuelta_calendario(request: Request, tareas: BackgroundTasks, code: str, state: str, error: str):
    def volver(fin: str):
        r = RedirectResponse("/agenda?" + fin, 302)
        r.delete_cookie("google_estado", path="/")
        r.delete_cookie("google_para", path="/")
        return r

    def fallo(codigo: str):
        # un código y no el texto: la Agenda tiene los mensajes (así nadie arma un enlace que le muestre otra cosa)
        return volver("google=error&motivo=" + quote(codigo))

    if error == "access_denied":
        return volver("google=cancelado")
    if error or not code or not state or state != request.cookies.get("google_estado"):
        return fallo("incompleto")
    try:
        u = usuario_actual(request)
    except HTTPException:
        return RedirectResponse("/entrar", 302)
    if not calendario_google.disponible(u):
        return fallo("no-disponible")
    try:
        calendario_google.conectar(u["id"], code, _vuelta_google(request),
                                   request.cookies.get("google_para") == "calendario-mias")
    except ValueError as ex:
        return fallo(str(ex))
    except Exception:
        logging.getLogger("papiniano").exception("calendario de Google: no se pudo conectar (cuenta %s)", u["id"])
        return fallo("fallo")
    tareas.add_task(calendario_google.pasar_todo_seguro, u["id"])
    return volver("google=conectado")


@app.post("/api/calendario/google/pasar")
def calendario_google_pasar(datos: PasarCalendario, tareas: BackgroundTasks, u=Depends(con_expedientes)):
    """Vuelve a pasar toda su agenda, de fondo; con «mias», antes cambia si van solo las suyas (en una oficina)."""
    if not calendario_google.disponible(u):
        raise HTTPException(404, "Todavía no se puede conectar Google Calendar.")
    try:
        conectado = calendario_google.estado(u["id"])["conectado"]
        if conectado and datos.mias is not None:
            calendario_google.poner_mias(u["id"], datos.mias)
    except Exception:
        raise HTTPException(503, SIN_BASE)
    if not conectado:
        raise HTTPException(409, "Su agenda no está conectada a Google Calendar. Conéctela otra vez.")
    tareas.add_task(calendario_google.pasar_todo_seguro, u["id"])
    return {"disponible": True, **calendario_google.estado(u["id"])}


@app.delete("/api/calendario/google")
def calendario_google_desconectar(u=Depends(usuario_actual)):
    """Quita el calendario «Papiniano» de su Google y olvida el permiso. Sus fechas siguen en Papiniano."""
    try:
        calendario_google.desconectar(u["id"])
    except Exception:
        logging.getLogger("papiniano").exception("calendario de Google: no se pudo desconectar (cuenta %s)", u["id"])
        raise HTTPException(503, NO_CONECTA)
    return {"ok": True}


# ── PANTALLAS ────────────────────────────────────
# Lo que Google y los asistentes de IA leen de cada página pública antes de que corra el JavaScript: el título, la
# descripción y, en la calculadora, un resumen propio (el de index.html habla de la portada). Las pantallas ponen el
# mismo título al abrirse (useTitulo).
PAGINAS_PUBLICAS = {
    "": ("Papiniano · Asistente jurídico con IA para abogados dominicanos",
         "Sentencias de la Suprema Corte y leyes dominicanas con la página exacta de cada cita, y sus escritos en Word. "
         "Pruébelo 5 días gratis.", None),
    "calculadora-prestaciones-laborales": (
        "Calculadora de prestaciones laborales RD · Papiniano",
        "Calcule gratis sus prestaciones laborales según el motivo de salida: desahucio, despido, dimisión, renuncia, "
        "abandono o mutuo acuerdo.",
        "<h1>Calculadora de prestaciones laborales de República Dominicana</h1>"
        "<p>Calcula gratis, sin registrarse, el preaviso (art. 76), el auxilio de cesantía (art. 80), las vacaciones "
        "(arts. 177, 180 y 182) y la regalía pascual o salario de Navidad (arts. 219 y 220) de un trabajador "
        "desahuciado, despedido (con causa justificada o sin ella), que dimitió o que renunció, con el mismo método de "
        "la calculadora del Ministerio de Trabajo. La base es el promedio del salario y las comisiones de los últimos 12 "
        "meses, mes por mes (art. 85), sin horas extra. El salario diario es ese promedio entre 23.83 si cobra al mes, "
        "entre 11.91 por quincena, entre 5.5 por semana; en jornada intermitente, entre 26, 13 y 6. El tiempo se cuenta "
        "en años, meses y días, con el último día de trabajo incluido.</p>"
        "<p>Según cómo terminó el contrato: el desahucio y el despido injustificado dan preaviso y cesantía (arts. 76, 80 "
        "y 95); la dimisión justificada da las mismas indemnizaciones (arts. 97 y 101); el despido justificado y la "
        "renuncia sin causa solo dan vacaciones y regalía pascual (art. 220), y la dimisión injustificada puede obligar "
        "al trabajador a pagar el preaviso al empleador (art. 102). El abandono (faltar dos días seguidos o dos en un "
        "mes sin permiso) es causa de despido (art. 88, ord. 11), pero el empleador debe comunicarlo en 48 horas (art. 91) "
        "o se reputa sin justa causa (art. 93); el mutuo acuerdo termina el contrato sin responsabilidad (art. 68).</p>"
        "<p>Preaviso: 7 días con 3 meses o más; 14 días con 6 meses o más; 28 días con un año o más; no se paga si la "
        "empresa ya le dio el preaviso. Cesantía: 21 días por año de uno a cinco años; 23 días por año con cinco años o "
        "más; la fracción suma 6 días con 3 meses o más y 13 días con 6 meses o más; lo trabajado antes del 17 de junio "
        "de 1992, 15 días por año. Vacaciones: si no tomó las del último año, 14 días (18 con cinco años o más); si ya "
        "las tomó, las del año en curso (5 meses: 6 días … 11 meses: 12), con el último salario. Regalía: el salario "
        "promedio por los meses y días trabajados en el año, entre 12.</p>"
        '<p>Hecha por <a href="https://papinianord.com/">Papiniano</a>, el asistente jurídico con IA para abogados '
        "dominicanos.</p>"),
    "calculadora-regalia-pascual": (
        "Calculadora de regalía pascual RD · Papiniano",
        "Calcule gratis su regalía pascual (salario de Navidad): la doceava parte de lo ganado en el año, según el Código "
        "de Trabajo. Se paga a más tardar el 20 de diciembre.",
        "<h1>Calculadora de regalía pascual de República Dominicana</h1>"
        "<p>Calcula gratis, sin registrarse, la regalía pascual o salario de Navidad: la duodécima parte del salario "
        "ordinario ganado en el año calendario (art. 219 del Código de Trabajo), en proporción al tiempo trabajado si no "
        "trabajó todo el año (art. 220). Se paga a más tardar el 20 de diciembre, aunque el contrato haya terminado antes. "
        "No paga impuesto sobre la renta (art. 222) y no puede pasar de cinco salarios mínimos (art. 219). No cuentan las "
        "horas extra ni la participación en los beneficios.</p>"
        '<p>Hecha por <a href="https://papinianord.com/">Papiniano</a>, el asistente jurídico con IA para abogados '
        "dominicanos. También: <a href=\"https://papinianord.com/calculadora-prestaciones-laborales\">calculadora de "
        "prestaciones laborales</a>.</p>"),
    "terminos": ("Términos de servicio · Papiniano", "Las condiciones de uso de Papiniano.", None),
    "privacidad": ("Política de privacidad · Papiniano",
                   "Qué datos guarda Papiniano, para qué, y cómo pedir verlos o borrarlos (Ley 172-13).", None),
    "reembolso": ("Política de reembolso · Papiniano", "Cuándo y cómo se devuelve un pago de Papiniano.", None),
    "contacto": ("Contacto · Papiniano", "Escríbale a Papiniano: preguntas, el plan Buffet o algo que no funciona.", None),
    "entrar": ("Entrar · Papiniano", "Entre a Papiniano con su cuenta de Gmail o con su usuario y contraseña.", None),
    # la página de los anuncios y de los mensajes de Instagram (pages/prueba-gratis.tsx): un apartado OCULTO (lo pidió
    # el dueño): ningún enlace del sitio lleva a ella, no va en el mapa del sitio ni a Google (NO_INDEXAR), pero sí se
    # deja leer (el revisor de anuncios de Meta y la vista previa de los mensajes) y cuenta las visitas
    "prueba-gratis": (
        "Pruébelo 5 días gratis · Papiniano, asistente jurídico para abogados dominicanos",
        "Deje de perder la tarde buscando sentencias y armando escritos: Papiniano le busca la jurisprudencia y la ley "
        "dominicana y le redacta el escrito en Word. 5 días gratis, sin tarjeta.",
        "<h1>Deje de perder la tarde buscando sentencias y armando escritos</h1>"
        "<p>Para abogados de República Dominicana. Cuéntele el caso a Papiniano: le busca la jurisprudencia de la Suprema "
        "Corte de Justicia y la ley dominicana que aplican, le abre la página exacta del PDF oficial de cada cita y le "
        "redacta el escrito en Word. Usted revisa y firma. 5 días gratis, sin tarjeta; al terminar no se le cobra nada.</p>"
        '<p><a href="https://papinianord.com/entrar">Empiece gratis</a> · '
        '<a href="https://papinianord.com/#planes">Ver los planes</a></p>'),
}
# Las preguntas frecuentes de las calculadoras, con las palabras con que la gente le pregunta a Google y a las IA. Las
# mismas que muestra la página (web/src/lib/preguntas.json es el único lugar donde se escriben): van al final del texto
# que leen los robots que no abren la calculadora y en la ficha FAQPage (_ficha_calculadora).
_PREGUNTAS = json.loads((pathlib.Path(__file__).parent / "web" / "src" / "lib" / "preguntas.json").read_text(encoding="utf-8"))
for _pagina in ("calculadora-prestaciones-laborales", "calculadora-regalia-pascual"):
    _titulo, _descripcion, _resumen = PAGINAS_PUBLICAS[_pagina]
    PAGINAS_PUBLICAS[_pagina] = (_titulo, _descripcion, _resumen + "<h2>Preguntas frecuentes</h2>" + "".join(
        f"<h3>{escape(x['p'])}</h3><p>{escape(x['r'])}</p>" for x in _PREGUNTAS[_pagina]))


def _preguntas_portada() -> list[dict]:
    """Las preguntas frecuentes de la portada (las mismas de pages/inicio.tsx), con los días de la prueba gratis."""
    return [{"p": x["p"], "r": x["r"].replace("{dias}", str(cuentas.DIAS_PRUEBA))} for x in _PREGUNTAS["inicio"]]


def _resumen_portada() -> str:
    """Lo que leen de la portada los robots que no ejecutan JavaScript (ChatGPT, Claude, Perplexity…): qué es Papiniano,
    qué hace, qué fuentes tiene, los planes, las guías del blog y las preguntas frecuentes. Sin esto solo veían unas 200
    palabras. Es lo mismo que dice la portada (pages/inicio.tsx) y public/llms.txt: si cambia algo allí, cambiarlo aquí."""
    base = _origen()
    guias = "".join(f'<li><a href="{base}/blog/{a["slug"]}">{escape(a["titulo"])}</a>: {escape(a["descripcion"])}</li>'
                    for a in blog.articulos())
    return (
        "<h1>Papiniano: asistente jurídico con IA para abogados de República Dominicana</h1>"
        "<p>Papiniano es la oficina digital con inteligencia artificial para abogados dominicanos. Al asistente Papiniano "
        "se le pregunta como a un colega: responde con las sentencias de la Suprema Corte de Justicia y las leyes "
        "dominicanas, muestra la página exacta del documento oficial de cada cita y redacta el escrito (instancias, "
        "recursos y otros) en Word o PDF. Además guarda cada caso en su expediente y lleva la agenda de audiencias y "
        "plazos.</p>"
        "<h2>Qué hace</h2><ul>"
        "<li><strong>Papiniano, el asistente:</strong> responde con la jurisprudencia, la ley que aplica y su análisis, "
        "redacta el escrito en una hoja al lado de la conversación y saca las prestaciones laborales con las reglas del "
        "Código de Trabajo.</li>"
        "<li><strong>Biblioteca:</strong> las sentencias y las leyes de donde Papiniano saca cada respuesta; abre la "
        "página del PDF oficial ahí mismo. También los documentos propios del abogado, que solo él ve.</li>"
        "<li><strong>Modelos:</strong> el abogado busca el escrito que necesita y Papiniano lo redacta con él a partir de "
        "ese modelo.</li>"
        "<li><strong>Expedientes:</strong> una carpeta por caso con sus fechas, sus documentos y lo trabajado con "
        "Papiniano.</li>"
        "<li><strong>Agenda:</strong> audiencias, plazos y reuniones, con aviso de lo que viene en la semana.</li>"
        "</ul>"
        "<h2>Las fuentes que consulta, por materia</h2><ul>"
        "<li><strong>Tierras:</strong> Ley 108-05 de Registro Inmobiliario y sus reglamentos de 2022 (constancias "
        "anotadas, condominios, urbanización y bien de familia) y las sentencias de la Tercera Sala. Por ejemplo: "
        "«¿Qué requisitos pide el reglamento para aprobar un deslinde?».</li>"
        "<li><strong>Laboral:</strong> el Código de Trabajo (Ley 16-92), artículo por artículo, y las sentencias de la "
        "Tercera Sala. Los montos de las prestaciones salen de las fórmulas del Código de Trabajo, no de la inteligencia "
        "artificial.</li>"
        "<li><strong>Civil:</strong> el Código Civil, el Código de Procedimiento Civil, la Ley 189-11 de fideicomiso e "
        "hipotecas y las sentencias de la Primera Sala. Por ejemplo: «¿Qué plazo tengo para apelar una sentencia "
        "civil?».</li>"
        "<li><strong>Penal:</strong> el nuevo Código Penal (Ley 74-25), el anterior para comparar y las sentencias de la "
        "Segunda Sala. Por ejemplo: «¿Qué cambió en la legítima defensa con el nuevo Código Penal?».</li>"
        "</ul>"
        "<h2>En qué se diferencia de un chat general de inteligencia artificial</h2><ul>"
        "<li>Tiene cargado el Boletín Judicial de la Suprema Corte de Justicia, de todas las salas; un chat general busca "
        "en internet o responde de memoria.</li>"
        "<li>Cada cita abre la página del PDF oficial, para verificarla en un clic.</li>"
        "<li>Cita lo que encontró en las fuentes, en vez de números de sentencia o fechas que solo parecen reales.</li>"
        "<li>Solo derecho dominicano, con el nuevo Código Penal, sin mezclar leyes de otros países.</li>"
        "</ul>"
        "<h2>Planes (en dólares)</h2><ul>"
        "<li><strong>Aspirante:</strong> US$29 al mes o US$290 al año, para el abogado que busca sentencias y leyes de "
        "vez en cuando, con escritos cada mes usando los modelos de Papiniano.</li>"
        "<li><strong>Abogado:</strong> US$59 al mes o US$590 al año, para el abogado que litiga y redacta cada semana: "
        "más consultas y escritos, sus propios modelos y documentos, expedientes y agenda.</li>"
        "<li><strong>Buffet:</strong> US$219 al mes o US$2,190 al año, para oficinas de hasta 10 abogados, el dueño "
        "incluido, con una sola factura y expedientes y agenda compartidos.</li>"
        "</ul>"
        f"<p>Prueba gratis de {cuentas.DIAS_PRUEBA} días, sin tarjeta, entrando con Gmail. Funciona en el navegador de la "
        "computadora, la tableta y el celular, sin instalar nada.</p>"
        "<h2>Privacidad</h2>"
        "<p>Los documentos del abogado son suyos: solo él los ve y los puede quitar cuando quiera. Los datos personales "
        "de sus clientes no se le mandan a la inteligencia artificial: los escritos dejan esos datos por llenar y el "
        "abogado los completa en la app, según la Ley 172-13 de protección de datos personales.</p>"
        "<h2>Herramientas gratis, sin registrarse</h2><ul>"
        f'<li><a href="{base}/calculadora-prestaciones-laborales">Calculadora de prestaciones laborales</a>: preaviso, '
        "cesantía, vacaciones y regalía pascual con las fórmulas del Código de Trabajo.</li>"
        f'<li><a href="{base}/calculadora-regalia-pascual">Calculadora de regalía pascual</a>: el salario de Navidad '
        "según los arts. 219 a 222 del Código de Trabajo.</li>"
        "</ul>"
        + (f'<h2>Guías de derecho dominicano</h2><ul>{guias}</ul><p><a href="{base}/blog">Todas las guías del '
           "blog</a></p>" if guias else "")
        + "<h2>Preguntas frecuentes</h2>"
        + "".join(f"<h3>{escape(x['p'])}</h3><p>{escape(x['r'])}</p>" for x in _preguntas_portada())
        + "<p>Papiniano es una herramienta de apoyo: no reemplaza al abogado y cada cita se debe verificar en la fuente "
        "oficial.</p>"
        f'<p><a href="{base}/entrar">Probar gratis</a> · <a href="{base}/blog">Blog</a> · '
        f'<a href="{base}/terminos">Términos</a> · <a href="{base}/privacidad">Privacidad</a> · '
        f'<a href="{base}/contacto">Contacto</a></p>')


# páginas públicas que Google no debe mostrar: la entrada no le sirve a quien busca, y /prueba-gratis es solo para los
# anuncios (quien busca en Google llega a la portada)
NO_INDEXAR = {"entrar", "prueba-gratis"}
# de esas, las que igual cuentan las visitas: sin el contador no se sabría cuántos llegan de los anuncios
CONTAR_SIN_INDEXAR = {"prueba-gratis"}
# las pantallas de la app (sin sesión piden entrar): existen, pero no son para Google. Son las mismas de RUTAS_APP en
# web/src/App.tsx; cualquier otra dirección responde 404. Si se agrega una pantalla, agregarla en los dos lados.
RUTAS_APP = re.compile(r"(papiniano|expedientes|redaccion)(/[^/]+)?|plan|modelos|redactar|biblioteca|usuarios|errores|oficina|agenda|reporte-audiencia")
PAGINA_404 = ("Página no encontrada · Papiniano", "Esta dirección no existe en Papiniano.",
              '<h1>Página no encontrada</h1><p>Esta dirección no existe en Papiniano. '
              '<a href="https://papinianord.com/">Ir al inicio</a> · '
              '<a href="https://papinianord.com/calculadora-prestaciones-laborales">Calculadora de prestaciones</a> · '
              '<a href="https://papinianord.com/contacto">Contacto</a></p>')
NO_404 = object()   # la clave de la 404 en _INDICE


def _ruta_migas(*pasos) -> dict:
    """La ficha BreadcrumbList (Inicio › … › página) que Google muestra en el resultado en lugar de la dirección."""
    base = (os.environ.get("APP_URL") or "https://papinianord.com").rstrip("/")
    return {"@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "name": nombre, "item": base + ruta}
        for i, (nombre, ruta) in enumerate((("Inicio", "/"),) + pasos)]}


def _ficha_calculadora(nombre: str, ruta: str, descripcion: str) -> dict:
    base = (os.environ.get("APP_URL") or "https://papinianord.com").rstrip("/")
    return {"@context": "https://schema.org", "@graph": [
        {"@type": "WebApplication", "name": nombre, "url": base + ruta, "description": descripcion,
         "applicationCategory": "FinanceApplication", "operatingSystem": "Web", "inLanguage": "es-DO",
         "isAccessibleForFree": True, "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"},
         "areaServed": {"@type": "Country", "name": "República Dominicana"},
         "publisher": {"@type": "Organization", "name": "Papiniano", "url": base + "/"}},
        _ruta_migas((nombre, ruta)),
        {"@type": "FAQPage", "mainEntity": [
            {"@type": "Question", "name": x["p"], "acceptedAnswer": {"@type": "Answer", "text": x["r"]}}
            for x in _PREGUNTAS.get(ruta.strip("/"), [])]}]}


# las fichas se arman al pedir la página (usan APP_URL). La de la portada, además de la de index.html (qué es Papiniano),
# lleva sus preguntas frecuentes
DATOS_PAGINA = {
    "": lambda: {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": [
        {"@type": "Question", "name": x["p"], "acceptedAnswer": {"@type": "Answer", "text": x["r"]}}
        for x in _preguntas_portada()]},
    "calculadora-prestaciones-laborales": lambda: _ficha_calculadora(
        "Calculadora de prestaciones laborales", "/calculadora-prestaciones-laborales",
        "Preaviso, cesantía, vacaciones y regalía pascual según el Código de Trabajo dominicano."),
    "calculadora-regalia-pascual": lambda: _ficha_calculadora(
        "Calculadora de regalía pascual", "/calculadora-regalia-pascual",
        "La regalía pascual o salario de Navidad según los arts. 219 a 222 del Código de Trabajo dominicano."),
}
_INDICE = {}


def _origen() -> str:
    """La dirección pública del sitio, para las direcciones canónicas (la misma que usa la redirección desde Render)."""
    return (os.environ.get("APP_URL") or "https://papinianord.com").rstrip("/")


# Contador de visitas de Cloudflare Web Analytics: sin cookies ni datos personales. Va solo en las páginas públicas que
# van a Google (nunca en las pantallas de la app, que salen tal cual de index.html) y cuenta solo la página a la que
# llega cada visita («spa»: false): si después entra a la app, ya no se cuenta nada de lo que hace allí. El token es
# público (va en el HTML de todas formas). En la computadora (fuera de Render) no se pone, para no contar las pruebas.
CONTADOR_VISITAS = ("<script type=\"module\" src=\"https://static.cloudflareinsights.com/beacon.min.js\" "
                    "data-cf-beacon='{\"token\": \"500f3abc23de4ce98a6c560af1575e6b\", \"spa\": false}'></script>")


def _pagina(titulo: str, descripcion: str, resumen: str | None, direccion: str | None, noindex: bool,
            datos: dict | None = None, contar: bool | None = None) -> str:
    """index.html con el título, la descripción, la dirección canónica (si la hay), «noindex» (si va) y, en lugar del
    resumen de la portada, el de esta página. «datos»: una ficha JSON-LD más (la de un artículo del blog).
    «contar»: si lleva el contador de visitas (sin decirlo, solo las que van a Google)."""
    html = (PANTALLAS / "index.html").read_text(encoding="utf-8")
    t, d = escape(titulo, quote=True), escape(descripcion, quote=True)
    html = re.sub(r"<title>.*?</title>", f"<title>{t}</title>", html, count=1)
    html = re.sub(r'(<meta name="description" content=")[^"]*', lambda m: m.group(1) + d, html, count=1)
    html = re.sub(r'(<meta property="og:title" content=")[^"]*', lambda m: m.group(1) + t, html, count=1)
    html = re.sub(r'(<meta property="og:description" content=")[^"]*', lambda m: m.group(1) + d, html, count=1)
    extra = ""
    if direccion:
        html = re.sub(r'(<meta property="og:url" content=")[^"]*', lambda m: m.group(1) + direccion, html, count=1)
        extra += f'    <link rel="canonical" href="{direccion}" />\n'
    if noindex:
        extra += '    <meta name="robots" content="noindex" />\n'
    if datos:
        # «</» escapado: así nada del texto puede cerrar el <script>
        extra += ('    <script type="application/ld+json">'
                  + json.dumps(datos, ensure_ascii=False).replace("</", "<\\/") + "</script>\n")
    if (not noindex if contar is None else contar) and os.environ.get("RENDER"):
        extra += f"    {CONTADOR_VISITAS}\n"
    html = html.replace("</head>", extra + "  </head>", 1)
    if resumen:
        html = re.sub(r"<noscript>.*?</noscript>", lambda m: f"<noscript>{resumen}</noscript>", html, count=1, flags=re.S)
    return html


def _indice(ruta) -> str:
    """La página pública ya armada (una vez por página). Con NO_404, la página 404: sin dirección y con «noindex»."""
    if ruta not in _INDICE:
        es_404 = ruta is NO_404
        titulo, descripcion, resumen = PAGINA_404 if es_404 else PAGINAS_PUBLICAS[ruta]
        if ruta == "":
            resumen = _resumen_portada()   # se arma aquí: lleva la lista de las guías del blog
        datos = None if es_404 or ruta not in DATOS_PAGINA else DATOS_PAGINA[ruta]()
        noindex = es_404 or ruta in NO_INDEXAR
        _INDICE[ruta] = _pagina(titulo, descripcion, resumen, None if es_404 else f"{_origen()}/{ruta}",
                                noindex, datos, contar=not noindex or ruta in CONTAR_SIN_INDEXAR)
    return _INDICE[ruta]


# ── BLOG (blog.py) ───────────────────────────────
_BLOG_TITULO = "Blog: guías de derecho dominicano · Papiniano"
_BLOG_DESCRIPCION = ("Guías claras sobre derecho dominicano para abogados: prestaciones laborales, plazos, el nuevo "
                     "Código Penal y más, con los artículos de la ley.")


def _blog_lista_html() -> tuple[str, bool]:
    """La lista del blog para el HTML del servidor, y si tiene artículos publicados."""
    lista = blog.articulos()
    resumen = "<h1>Blog de Papiniano</h1>" + "".join(
        f'<h2><a href="{_origen()}/blog/{a["slug"]}">{escape(a["titulo"])}</a></h2><p>{escape(a["descripcion"])}</p>'
        for a in lista)
    return resumen, bool(lista)


def _blog_articulo_html(a: dict) -> str:
    direccion = f"{_origen()}/blog/{a['slug']}"
    ficha = None
    if a["publicado"]:
        papiniano = {"@type": "Organization", "name": "Papiniano", "url": f"{_origen()}/",
                     "logo": {"@type": "ImageObject", "url": f"{_origen()}/apple-touch-icon.png"}}
        ficha = {"@context": "https://schema.org", "@graph": [
            {"@type": "Article", "headline": a["titulo"][:110], "description": a["descripcion"],
             "datePublished": a["fecha"], "dateModified": a["actualizado"], "inLanguage": "es-DO",
             "mainEntityOfPage": direccion, "author": papiniano, "publisher": papiniano},
            _ruta_migas(("Blog", "/blog"), (a["titulo"], f"/blog/{a['slug']}"))]}
        if a["revisado"]:
            # el abogado que lo revisó: lo leen Google y las IA para saber que el contenido tiene un responsable
            ficha["@graph"].append({"@type": "WebPage", "@id": direccion, "url": direccion,
                                    "reviewedBy": {"@type": "Person", "name": a["revisado"]},
                                    "lastReviewed": a["actualizado"]})
    revisado = (f'<p>Revisado por {escape(a["revisado"])} · actualizado el {escape(a["actualizado"])}</p>'
                if a["revisado"] else "")
    cuerpo = (f'<article><h1>{escape(a["titulo"])}</h1>{revisado}{a["html"]}'
              f'<aside><p><strong>{blog.AVISO_TITULO}</strong> {blog.AVISO}</p></aside></article>')
    return _pagina(f'{a["titulo_seo"]} · Papiniano', a["descripcion"], cuerpo, direccion, not a["publicado"], ficha)


@app.get("/api/blog")
def blog_lista():
    """Los artículos publicados, del más nuevo al más viejo."""
    return [{k: a[k] for k in ("slug", "titulo", "descripcion", "fecha", "actualizado")} for a in blog.articulos()]


@app.get("/api/blog/{slug}")
def blog_articulo(slug: str):
    """Un artículo (también un borrador, para que el abogado lo lea con su dirección)."""
    a = blog.articulo(slug)
    if not a:
        raise HTTPException(404, "Ese artículo no existe.")
    return {**{k: a[k] for k in ("slug", "titulo", "descripcion", "fecha", "actualizado", "publicado", "revisado", "html")},
            "aviso_titulo": blog.AVISO_TITULO, "aviso": blog.AVISO}


# GET y HEAD: los vigilantes de disponibilidad y algunos buscadores preguntan primero con HEAD (solo las cabeceras);
# con solo GET recibían «405 Method Not Allowed»
@app.api_route("/sitemap.xml", methods=["GET", "HEAD"])
def sitemap():
    """La lista de páginas para Google: las públicas fijas y los artículos publicados del blog (se arma sola)."""
    base = _origen()
    paginas = [("/", "weekly", "1.0", None), ("/calculadora-prestaciones-laborales", "monthly", "0.9", None),
               ("/calculadora-regalia-pascual", "monthly", "0.9", None)]
    publicados = blog.articulos()
    if publicados:
        paginas.append(("/blog", "weekly", "0.8", publicados[0]["actualizado"]))
        paginas += [(f"/blog/{a['slug']}", "monthly", "0.7", a["actualizado"]) for a in publicados]
    paginas += [(f"/{p}", "yearly", "0.3", None) for p in ("terminos", "privacidad", "reembolso", "contacto")]
    filas = "".join(
        f"  <url><loc>{base}{ruta}</loc>" + (f"<lastmod>{fecha}</lastmod>" if fecha else "")
        + f"<changefreq>{frecuencia}</changefreq><priority>{prioridad}</priority></url>\n"
        for ruta, frecuencia, prioridad, fecha in paginas)
    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
           + filas + "</urlset>\n")
    return Response(xml, media_type="application/xml", headers={"Cache-Control": "no-cache"})


@app.api_route("/{ruta:path}", methods=["GET", "HEAD"])
def pantallas(ruta: str, request: Request):
    """Las pantallas ya armadas (npm run build). Cualquier dirección que no sea un archivo abre la app."""
    if ruta.startswith("api/"):
        return JSONResponse({"detail": "No existe."}, 404)
    # la dirección vieja de Render (…onrender.com) lleva al dominio propio, para que Google y los enlaces viejos
    # terminen en una sola dirección
    propia = os.environ.get("APP_URL", "").rstrip("/")
    if propia and ".onrender.com" not in propia and (request.url.hostname or "").endswith(".onrender.com"):
        return RedirectResponse(f"{propia}/{ruta}" + (f"?{request.url.query}" if request.url.query else ""), 301)
    archivo = (PANTALLAS / ruta).resolve()
    if ruta and archivo.is_file() and PANTALLAS.resolve() in archivo.parents:
        # los archivos de assets/ llevan su huella en el nombre (index-DwBA2pKM.js): no cambian nunca
        if ruta.startswith("assets/"):
            return FileResponse(archivo, headers={"Cache-Control": "public, max-age=31536000, immutable"})
        # robots.txt, llms.txt, el ícono…: Cloudflare los guarda 5 minutos como mucho (sin esto, 4 horas), para que un
        # cambio se vea enseguida
        tipo = "application/manifest+json" if ruta.endswith(".webmanifest") else None
        return FileResponse(archivo, media_type=tipo, headers={"Cache-Control": "public, max-age=300"})
    if (PANTALLAS / "index.html").is_file():
        limpia = ruta.strip("/")
        if limpia in PAGINAS_PUBLICAS:
            cabeceras = {"Cache-Control": "no-cache"}
            if limpia in NO_INDEXAR:
                cabeceras["X-Robots-Tag"] = "noindex"
            return HTMLResponse(_indice(limpia), headers=cabeceras)
        if limpia == "blog":
            resumen, hay = _blog_lista_html()
            # sin artículos publicados todavía, la lista no va a Google (sería una página vacía)
            cabeceras = {"Cache-Control": "no-cache"} if hay else {"Cache-Control": "no-cache", "X-Robots-Tag": "noindex"}
            return HTMLResponse(_pagina(_BLOG_TITULO, _BLOG_DESCRIPCION, resumen, f"{_origen()}/blog", not hay),
                                headers=cabeceras)
        if limpia.startswith("blog/") and (a := blog.articulo(limpia[5:])):
            cabeceras = {"Cache-Control": "no-cache"}
            if not a["publicado"]:
                cabeceras["X-Robots-Tag"] = "noindex"
            return HTMLResponse(_blog_articulo_html(a), headers=cabeceras)
        if limpia == "reporte-audiencia":
            # esta pantalla se instala como su propio icono («Reporte de audiencia»): el navegador debe leer su manifiesto
            # desde que carga la página, por eso se cambia aquí y no en el navegador
            html = (PANTALLAS / "index.html").read_text(encoding="utf-8").replace(
                "/manifest.webmanifest", "/manifest-reporte.webmanifest").replace(
                "<title>Papiniano</title>", "<title>Reporte de audiencia · Papiniano</title>").replace(
                "/apple-touch-icon.png", "/apple-touch-icon-reporte.png").replace(
                'name="apple-mobile-web-app-title" content="Papiniano"', 'name="apple-mobile-web-app-title" content="Reporte de audiencia"')
            return HTMLResponse(html, headers={"Cache-Control": "no-cache", "X-Robots-Tag": "noindex"})
        if RUTAS_APP.fullmatch(limpia):
            return FileResponse(PANTALLAS / "index.html", headers={"Cache-Control": "no-cache", "X-Robots-Tag": "noindex"})
        # cualquier otra dirección: la página 404 de la app, con el código 404 de verdad para que Google la descarte
        return HTMLResponse(_indice(NO_404), status_code=404, headers={"Cache-Control": "no-cache", "X-Robots-Tag": "noindex"})
    return PlainTextResponse("Faltan las pantallas: en la carpeta web, corra npm install y npm run build.", 503)
