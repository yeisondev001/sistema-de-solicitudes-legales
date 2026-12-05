"""
Calendario de Google, al momento
================================
La agenda de Papiniano en el Google Calendar del abogado, en segundos. El enlace .ics (calendario.py) también llega a
Google, pero Google lo lee cuando quiere: horas, hasta un día.

El abogado toca «Conectar con Google Calendar» en la Agenda, Google le pide permiso y Papiniano crea en su Google un
calendario aparte, «Papiniano», con sus audiencias, plazos y reuniones, con aviso un día antes y una hora antes (los de
todo el día, a las 9:00 a. m. del día antes). Cada vez que una fecha se crea, cambia o borra en Papiniano, se cambia
allá de fondo (servidor.py, BackgroundTasks), sin demorar al abogado.

- **Permiso:** solo calendar.app.created («crear calendarios aparte y ver, crear, cambiar y borrar eventos en ellos»).
  Papiniano no ve ni toca sus otras citas. Es de una sola vía: si cambia algo allá, se pisa la próxima vez que esa
  fecha cambie aquí.
- **Mientras Google no apruebe el permiso** (verificación de permisos sensibles), solo lo ve el administrador. Con la
  variable CALENDARIO_GOOGLE=todos lo ve cualquier abogado con agenda.
- **El permiso guardado** (refresh token) solo sirve junto con GOOGLE_CLIENT_SECRET, que está en Render y no en la base:
  quien se llevara la base no podría usarlo. Al desconectar se borra el calendario «Papiniano» de su Google y se le
  devuelve el permiso a Google.
- **Cada evento** tiene de id «papiniano<id de la fecha>» (Google deja elegirlo): así no hace falta otra tabla, y el
  mismo cambio repetido no duplica nada. Se marcan con papiniano=1 (lo que el abogado agregue a mano en ese calendario
  no se toca) y con una huella del contenido, para que «pasar todo» solo mande lo que cambió.
- **Ley 172-13:** allá va lo mismo que en el enlace .ics (título, hora, lugar, cliente del expediente y notas). Lo
  conecta él, la ventana lo dice y la política de privacidad también, con el «uso limitado» que pide Google.
"""

import hashlib, json, logging, os, time
from datetime import date, datetime, timedelta
from urllib.parse import quote, urlencode

import httpx

import calendario
import cuentas
import expedientes
from cuentas import _ejecutar

ALCANCE = "https://www.googleapis.com/auth/calendar.app.created"
API = "https://www.googleapis.com/calendar/v3"
TOKEN = "https://oauth2.googleapis.com/token"
REVOCAR = "https://oauth2.googleapis.com/revoke"
ZONA = "America/Santo_Domingo"
NOMBRE = "Papiniano"
DURACION = timedelta(hours=1)    # la agenda no guarda a qué hora termina
DIAS_ATRAS = 30                  # «pasar todo» va desde hace un mes; lo más viejo se deja como quedó allá
REPASO = 6 * 3600                # al abrir la Agenda, si hace más de 6 horas que no se pasa todo, se pasa de nuevo
AVISOS_CON_HORA = (24 * 60, 60)  # un día antes y una hora antes
AVISOS_TODO_EL_DIA = (15 * 60,)  # el día antes a las 9:00 a. m. (15 horas antes de la medianoche)

log = logging.getLogger(__name__)
http = httpx.Client(timeout=20)  # las pruebas lo cambian por un Google de mentira
_accesos: dict = {}              # usuario_id -> (access token, hasta cuándo sirve)


class SinPermiso(Exception):
    """Google ya no deja: el abogado quitó el permiso (queda anotado para mostrárselo)."""


class CalendarioPerdido(Exception):
    """El calendario «Papiniano» ya no está en su Google (lo borró allá): se crea otro y se pasa todo."""


class Fallo(Exception):
    """Google respondió con un error (si se sabe el motivo, quedó anotado para mostrárselo)."""


def _cliente():
    cid, sec = os.environ.get("GOOGLE_CLIENT_ID", "").strip(), os.environ.get("GOOGLE_CLIENT_SECRET", "").strip()
    return (cid, sec) if cid and sec else None


def _agenda_url() -> str:
    return (os.environ.get("APP_URL") or "https://papinianord.com").rstrip("/") + "/agenda"


def disponible(u: dict) -> bool:
    """Si este abogado ve «Conectar con Google Calendar»: Google configurado, plan con agenda y, mientras Google no
    apruebe el permiso, solo el administrador."""
    if not _cliente() or not cuentas.con_propios(u["plan"]):
        return False
    return bool(u.get("es_admin")) or os.environ.get("CALENDARIO_GOOGLE", "").strip() == "todos"


def _conexion(uid: int):
    filas = _ejecutar("SELECT * FROM calendario_google WHERE usuario_id = %s", (uid,), leer=True)
    return filas[0] if filas else None


def estado(uid: int) -> dict:
    c = _conexion(uid)
    if not c:
        return {"conectado": False, "mias": True, "error": None}
    return {"conectado": bool(c["token"]), "mias": bool(c["mias"]), "error": c["error"] or None}


def toca_repasar(uid: int) -> bool:
    """Si hace rato que no se pasa todo. Cubre lo que no avisa cada cambio: que entró o salió de una oficina, que
    borró o cambió algo allá, o un cambio que se perdió porque el servidor se reinició justo en ese momento."""
    c = _conexion(uid)
    return bool(c and c["token"] and (c["pasado"] or 0) < time.time() - REPASO)


def _anotar(uid: int, motivo):
    _ejecutar("UPDATE calendario_google SET error = %s WHERE usuario_id = %s", (motivo, uid))


def _perdido(uid: int, motivo: str):
    _accesos.pop(uid, None)
    _ejecutar("UPDATE calendario_google SET token = NULL, error = %s WHERE usuario_id = %s", (motivo, uid))


# ── El permiso ───────────────────────────────────
def url_permiso(vuelta: str, estado_oauth: str, email: str = "") -> str:
    """Adonde se manda al abogado para que Google le pida el permiso del calendario (con su correo ya elegido)."""
    datos = {"client_id": _cliente()[0], "redirect_uri": vuelta, "response_type": "code", "scope": ALCANCE,
             "access_type": "offline", "prompt": "consent", "include_granted_scopes": "true", "state": estado_oauth}
    if email:
        datos["login_hint"] = email
    return "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode(datos)


def conectar(uid: int, code: str, vuelta: str, mias: bool):
    """Cambia el código que devolvió Google por el permiso, lo guarda y deja listo el calendario «Papiniano» (el de
    antes, si todavía está). Si no se puede, ValueError con un código del motivo, que la Agenda le explica al abogado
    (web/src/pages/agenda.tsx; va en la dirección, por eso un código y no el texto): «google», «casilla» o
    «calendario» (este último con el detalle anotado, que se ve en la ventana)."""
    cid, sec = _cliente()
    r = http.post(TOKEN, data={"code": code, "client_id": cid, "client_secret": sec, "redirect_uri": vuelta,
                               "grant_type": "authorization_code"})
    if not r.is_success:
        raise ValueError("google")
    tok = r.json()
    if ALCANCE not in (tok.get("scope") or "").split():
        raise ValueError("casilla")   # en la pantalla de Google dejó sin marcar la casilla del calendario
    if not tok.get("refresh_token"):
        raise ValueError("google")
    antes = _conexion(uid)
    _ejecutar("INSERT INTO calendario_google (usuario_id, token, calendario_id, mias, conectado, error) "
              "VALUES (%s, %s, %s, %s, %s, NULL) ON CONFLICT (usuario_id) DO UPDATE SET token = excluded.token, "
              "mias = excluded.mias, conectado = excluded.conectado, error = NULL",
              (uid, tok["refresh_token"], antes["calendario_id"] if antes else None, bool(mias), int(time.time())))
    _accesos[uid] = (tok["access_token"], time.time() + int(tok.get("expires_in", 3600)) - 60)
    try:
        cal = antes["calendario_id"] if antes else None
        if not cal or not _existe(uid, cal):
            _crear_calendario(uid)
    except (Fallo, SinPermiso):
        if not estado(uid)["error"]:
            _anotar(uid, "No se pudo crear el calendario «Papiniano» en su Google. Toque «Volver a pasar todo».")
        raise ValueError("calendario") from None


def desconectar(uid: int):
    """Borra el calendario «Papiniano» de su Google, le devuelve el permiso a Google y olvida la conexión. Sus fechas
    siguen en Papiniano."""
    c = _conexion(uid)
    if c and c["token"]:
        try:
            if c["calendario_id"]:
                _pedir(uid, "DELETE", f"/calendars/{_q(c['calendario_id'])}")
        except Exception:
            log.warning("calendario de Google: no se pudo borrar el calendario al desconectar (cuenta %s)", uid)
        try:
            http.post(REVOCAR, data={"token": c["token"]})
        except Exception:
            pass
    _accesos.pop(uid, None)
    _ejecutar("DELETE FROM calendario_google WHERE usuario_id = %s", (uid,))


def poner_mias(uid: int, mias: bool):
    _ejecutar("UPDATE calendario_google SET mias = %s WHERE usuario_id = %s", (bool(mias), uid))


def _acceso(uid: int) -> str:
    """Un permiso de una hora (access token), sacado del guardado. Si Google ya no lo acepta, queda desconectado."""
    guardado = _accesos.get(uid)
    if guardado and guardado[1] > time.time():
        return guardado[0]
    c = _conexion(uid)
    if not c or not c["token"]:
        raise SinPermiso()
    cid, sec = _cliente()
    r = http.post(TOKEN, data={"client_id": cid, "client_secret": sec, "refresh_token": c["token"],
                               "grant_type": "refresh_token"})
    if r.status_code in (400, 401) and "invalid_grant" in r.text:
        _perdido(uid, "Google quitó el permiso del calendario. Conéctelo otra vez.")
        raise SinPermiso()
    if not r.is_success:
        raise Fallo(f"Google no dio el permiso de una hora ({r.status_code})")
    d = r.json()
    _accesos[uid] = (d["access_token"], time.time() + int(d.get("expires_in", 3600)) - 60)
    return d["access_token"]


def _pedir(uid: int, metodo: str, ruta: str, **kw) -> httpx.Response:
    r = http.request(metodo, API + ruta, headers={"Authorization": f"Bearer {_acceso(uid)}"}, **kw)
    if r.status_code == 401:   # venció antes de tiempo: otro, una vez
        _accesos.pop(uid, None)
        r = http.request(metodo, API + ruta, headers={"Authorization": f"Bearer {_acceso(uid)}"}, **kw)
    return r


def _revisar(uid: int, r: httpx.Response):
    """Si Google respondió con error: lo anota cuando se sabe qué hacer, y falla."""
    if r.is_success:
        return
    texto = r.text
    if r.status_code == 403 and ("accessNotConfigured" in texto or "SERVICE_DISABLED" in texto):
        _anotar(uid, "Falta activar «Google Calendar API» en Google Cloud, en el proyecto de «Entrar con Google».")
    elif r.status_code == 403 and "insufficient" in texto.lower():
        _perdido(uid, "Google no dio el permiso del calendario. Conéctelo otra vez.")
        raise SinPermiso()
    raise Fallo(f"Google Calendar respondió {r.status_code}")


def _q(cal: str) -> str:
    return quote(cal, safe="")


# ── El calendario «Papiniano» y sus eventos ──────
def _crear_calendario(uid: int) -> str:
    r = _pedir(uid, "POST", "/calendars", json={
        "summary": NOMBRE, "timeZone": ZONA,
        "description": f"Audiencias, plazos y reuniones de su agenda en Papiniano. Se cambian en Papiniano: {_agenda_url()}"})
    _revisar(uid, r)
    cal = r.json()["id"]
    _ejecutar("UPDATE calendario_google SET calendario_id = %s WHERE usuario_id = %s", (cal, uid))
    return cal


def _existe(uid: int, cal: str) -> bool:
    r = _pedir(uid, "GET", f"/calendars/{_q(cal)}/events", params={"maxResults": 1})
    if r.status_code in (404, 410):
        return False
    _revisar(uid, r)
    return True


def _id(fecha_id: int) -> str:
    # Google deja elegir el id: letras de la a a la v y números (base32hex), de 5 a 1024
    return f"papiniano{int(fecha_id)}"


def evento(f: dict) -> dict:
    """Una fecha de la agenda (como la da expedientes.agenda) como evento de Google Calendar, con su huella."""
    cuerpo = {
        "summary": calendario.titulo(f), "location": f.get("lugar") or "",
        "description": calendario.descripcion(f, _agenda_url()), "status": "confirmed",
        "source": {"title": NOMBRE, "url": _agenda_url()},
    }
    if f.get("hora"):
        inicio = datetime.fromisoformat(f"{f['fecha']}T{f['hora']}")
        cuerpo["start"] = {"dateTime": inicio.isoformat(timespec="seconds"), "timeZone": ZONA}
        cuerpo["end"] = {"dateTime": (inicio + DURACION).isoformat(timespec="seconds"), "timeZone": ZONA}
        avisos = AVISOS_CON_HORA
    else:
        dia = date.fromisoformat(f["fecha"])
        cuerpo["start"] = {"date": dia.isoformat()}
        cuerpo["end"] = {"date": (dia + timedelta(days=1)).isoformat()}
        cuerpo["transparency"] = "transparent"   # un plazo que vence ese día no lo marca como ocupado
        avisos = AVISOS_TODO_EL_DIA
    cuerpo["reminders"] = {"useDefault": False, "overrides": [{"method": "popup", "minutes": m} for m in avisos]}
    huella = hashlib.sha256(json.dumps(cuerpo, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16]
    cuerpo["extendedProperties"] = {"private": {"papiniano": "1", "huella": huella}}
    return cuerpo


def _poner(uid: int, cal: str, eid: str, cuerpo: dict):
    ruta = f"/calendars/{_q(cal)}/events"
    r = _pedir(uid, "PUT", f"{ruta}/{eid}", json=cuerpo)
    if r.status_code == 404:
        r = _pedir(uid, "POST", ruta, json={**cuerpo, "id": eid})
        if r.status_code == 409:   # estuvo y se borró: se revive con el mismo id
            r = _pedir(uid, "PUT", f"{ruta}/{eid}", json=cuerpo)
        elif r.status_code == 404:
            raise CalendarioPerdido()
    _revisar(uid, r)


def _quitar(uid: int, cal: str, eid: str):
    r = _pedir(uid, "DELETE", f"/calendars/{_q(cal)}/events/{eid}")
    if r.status_code not in (404, 410):
        _revisar(uid, r)


def _eventos(uid: int, cal: str) -> dict:
    """Los eventos de Papiniano que ya están allá: {id: (huella, día)}."""
    hay, pagina = {}, None
    while True:
        params = {"maxResults": 2500, "privateExtendedProperty": "papiniano=1", "showDeleted": "false"}
        if pagina:
            params["pageToken"] = pagina
        r = _pedir(uid, "GET", f"/calendars/{_q(cal)}/events", params=params)
        if r.status_code in (404, 410):
            raise CalendarioPerdido()
        _revisar(uid, r)
        d = r.json()
        for e in d.get("items", []):
            inicio = e.get("start") or {}
            privado = (e.get("extendedProperties") or {}).get("private") or {}
            hay[e["id"]] = (privado.get("huella"), (inicio.get("date") or inicio.get("dateTime") or "")[:10])
        pagina = d.get("nextPageToken")
        if not pagina:
            return hay


def _le_toca(f: dict, uid: int, mias: bool, en_oficina: bool) -> bool:
    """En una oficina, con «solo las mías», van solo las que lleva él."""
    return not (mias and en_oficina) or (f.get("responsable") or {}).get("id") == uid


# ── Pasar todo y pasar cada cambio ───────────────
def pasar_todo(uid: int):
    """Deja su calendario «Papiniano» igual a su agenda desde hace un mes: pone lo que falta o cambió y quita lo que ya
    no está. Si borró el calendario en Google, crea otro."""
    u, c = cuentas.usuario_por_id(uid), _conexion(uid)
    if not u or not c or not c["token"]:
        return
    # se anota al empezar: si dos pedidos llegan juntos, el segundo ya no repite el trabajo
    _ejecutar("UPDATE calendario_google SET pasado = %s WHERE usuario_id = %s", (int(time.time()), uid))
    cal = c["calendario_id"]
    try:
        hay = _eventos(uid, cal) if cal else None
    except CalendarioPerdido:
        hay = None
    if hay is None:
        cal, hay = _crear_calendario(uid), {}
    desde = (expedientes.hoy() - timedelta(days=DIAS_ATRAS)).isoformat()
    queridos = {_id(f["id"]): f for f in expedientes.agenda(u, desde, "9999-12-31")
                if _le_toca(f, uid, bool(c["mias"]), bool(u["oficina"]))}
    for eid, (_, dia) in hay.items():
        if eid not in queridos and dia >= desde:
            _quitar(uid, cal, eid)
    for eid, f in queridos.items():
        cuerpo = evento(f)
        if hay.get(eid, (None, None))[0] != cuerpo["extendedProperties"]["private"]["huella"]:
            _poner(uid, cal, eid, cuerpo)
    _anotar(uid, None)


def pasar_todo_seguro(uid: int):
    """pasar_todo de fondo: nunca falla hacia afuera; si algo sale mal, se lo dice al abogado en la ventana."""
    try:
        pasar_todo(uid)
    except SinPermiso:
        pass
    except Fallo:
        log.warning("calendario de Google: no se pudo pasar todo (cuenta %s)", uid)
        if not estado(uid)["error"]:
            _anotar(uid, "No se pudo pasar su agenda a Google Calendar. Toque «Volver a pasar todo».")
    except Exception:
        log.exception("calendario de Google: no se pudo pasar todo (cuenta %s)", uid)
        _anotar(uid, "No se pudo pasar su agenda a Google Calendar. Toque «Volver a pasar todo».")


def _conectados(lugares: set) -> list:
    """Los abogados conectados que ven fechas de esos lugares (oficina_id, usuario_id): toda la oficina, o el dueño."""
    vistos = {}
    for oficina_id, usuario_id in lugares:
        filtro, valor = ("u.oficina_id = %s", oficina_id) if oficina_id else ("c.usuario_id = %s", usuario_id)
        for c in _ejecutar("SELECT c.usuario_id, c.calendario_id, c.mias, u.oficina_id FROM calendario_google c "
                           f"JOIN usuarios u ON u.id = c.usuario_id WHERE c.token IS NOT NULL AND {filtro}",
                           (valor,), leer=True):
            vistos[c["usuario_id"]] = c
    return list(vistos.values())


def _una(c: dict, fecha_id: int, ahora):
    """Pone o quita una fecha en el calendario de un abogado conectado, según si la ve y le toca."""
    uid, cal = c["usuario_id"], c["calendario_id"]
    if not cal:
        raise CalendarioPerdido()
    if ahora:
        f, oficina_id, dueno = ahora
        ve = (oficina_id is None and dueno == uid) or (oficina_id is not None and oficina_id == c["oficina_id"])
        if ve and _le_toca(f, uid, bool(c["mias"]), c["oficina_id"] is not None):
            _poner(uid, cal, _id(fecha_id), evento(f))
            return
    _quitar(uid, cal, _id(fecha_id))


def al_cambiar(fecha_id: int, antes: tuple | None = None):
    """Una fecha se creó, cambió o borró: la pone o la quita en el calendario de cada abogado conectado que la ve.
    «antes» es de quién era (oficina_id, usuario_id) antes del cambio, para quitársela a quien ya no la ve. Va de fondo:
    nunca falla hacia afuera."""
    if not _cliente():
        return
    try:
        ahora = expedientes.fecha_para_calendario(fecha_id)
        lugares = {tuple(antes)} if antes else set()
        if ahora:
            lugares.add((ahora[1], ahora[2]))
        for c in _conectados(lugares):
            try:
                _una(c, fecha_id, ahora)
            except CalendarioPerdido:
                pasar_todo_seguro(c["usuario_id"])
            except SinPermiso:
                pass
            except Exception:
                log.warning("calendario de Google: no se pudo pasar una fecha (cuenta %s)", c["usuario_id"])
    except Exception:
        log.exception("calendario de Google: no se pudo pasar un cambio de la agenda")


def al_cambiar_varias(fechas: list):
    """Varias fechas a la vez: [(id de la fecha, (oficina_id, usuario_id) de antes)] (un expediente cambió o se borró)."""
    for fecha_id, antes in fechas:
        al_cambiar(fecha_id, antes)
