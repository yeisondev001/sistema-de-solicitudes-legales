"""
Calendario
==========
La agenda de Papiniano como calendario .ics (iCalendar, RFC 5545), para que el abogado la vea en el calendario de su
celular o su computadora: Google Calendar, el del iPhone o Mac, Outlook.

El abogado se suscribe una vez a un enlace secreto suyo (/api/calendario/<clave>.ics, cuentas.clave_calendario) y su
calendario lo vuelve a leer solo cada tanto: Google y Outlook cuando ellos quieren (unas horas, hasta un día), el de
Apple según su configuración. Es de una sola vía: lo que se cambie allá no vuelve a Papiniano, y en la descripción de
cada fecha se le recuerda que se cambia aquí.

Ley 172-13: el enlace lleva a su calendario lo que el abogado anotó (el título, el lugar, el cliente del expediente y
las notas). Lo conecta él, se le dice qué se ve allá, y puede cambiar el enlace cuando quiera: el anterior deja de
servir.
"""

from datetime import date, datetime, timedelta, timezone

ZONA_RD = timezone(timedelta(hours=-4))   # República Dominicana: UTC-4 todo el año, sin horario de verano
DURACION = timedelta(hours=1)             # la agenda no guarda a qué hora termina: en el calendario, una hora
DOMINIO = "papinianord.com"               # para el UID de cada fecha, que no cambia aunque cambie la fecha
NOMBRE = "Papiniano"                      # como se llama el calendario en la lista del celular
TIPOS = {"audiencia": "Audiencia", "plazo": "Plazo", "reunion": "Reunión", "otro": "Otro"}
_UTC = "%Y%m%dT%H%M%SZ"


def _texto(s: str) -> str:
    """Un texto de iCalendar: barra invertida, punto y coma, coma y saltos de línea van escapados."""
    s = str(s or "").replace("\r\n", "\n").replace("\r", "\n")
    return s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def _doblar(linea: str) -> str:
    """Las líneas de más de 75 bytes se parten (RFC 5545, 3.1), sin cortar por la mitad una letra con tilde."""
    partes, actual, n = [], "", 0
    for c in linea:
        b = len(c.encode())
        if n + b > 75:
            partes.append(actual)
            actual, n = " ", 1
        actual += c
        n += b
    partes.append(actual)
    return "\r\n".join(partes)


def titulo(f: dict) -> str:
    """Lo que se ve en el calendario: el título y, si es de un expediente, el cliente."""
    exp = f.get("expediente")
    return f["titulo"] + (f" · {exp['cliente']}" if exp else "")


def descripcion(f: dict, enlace: str) -> str:
    """El detalle de la fecha: el tipo, el expediente, quién la lleva (en una oficina), las notas y dónde se cambia.
    Lo usan el .ics y el calendario de Google (calendario_google.py)."""
    exp = f.get("expediente")
    detalle = [TIPOS.get(f.get("tipo"), "Otro")]
    if exp:
        detalle.append("Expediente: " + exp["cliente"] + (f" — {exp['asunto']}" if exp.get("asunto") else ""))
    if f.get("de_oficina") and f.get("responsable"):
        detalle.append("La lleva: " + f["responsable"]["nombre"])
    if f.get("notas"):
        detalle += ["", f["notas"]]
    detalle += ["", f"Se cambia en Papiniano: {enlace}"]
    return "\n".join(detalle)


def _evento(f: dict, ahora: datetime, enlace: str) -> list:
    """Una fecha de la agenda (como la da expedientes.agenda) como evento del calendario."""
    tipo = TIPOS.get(f.get("tipo"), "Otro")
    lineas = ["BEGIN:VEVENT", f"UID:agenda-{f['id']}@{DOMINIO}", f"DTSTAMP:{ahora.strftime(_UTC)}"]
    if f.get("hora"):
        inicio = datetime.fromisoformat(f"{f['fecha']}T{f['hora']}").replace(tzinfo=ZONA_RD).astimezone(timezone.utc)
        lineas += [f"DTSTART:{inicio.strftime(_UTC)}", f"DTEND:{(inicio + DURACION).strftime(_UTC)}"]
    else:
        # sin hora es de todo el día (un plazo que vence ese día): no lo marca como ocupado
        dia = date.fromisoformat(f["fecha"])
        lineas += [f"DTSTART;VALUE=DATE:{dia:%Y%m%d}", f"DTEND;VALUE=DATE:{dia + timedelta(days=1):%Y%m%d}",
                   "TRANSP:TRANSPARENT"]
    lineas.append("SUMMARY:" + _texto(titulo(f)))
    if f.get("lugar"):
        lineas.append("LOCATION:" + _texto(f["lugar"]))
    lineas += ["DESCRIPTION:" + _texto(descripcion(f, enlace)), "CATEGORIES:" + _texto(tipo), f"URL:{enlace}",
               "END:VEVENT"]
    return lineas


def ics(fechas: list, enlace: str, ahora: datetime | None = None) -> str:
    """El calendario completo, listo para mandar como text/calendar. «enlace» lleva a la agenda en Papiniano."""
    ahora = ahora or datetime.now(timezone.utc)
    lineas = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Papiniano//Agenda//ES", "CALSCALE:GREGORIAN",
              "METHOD:PUBLISH", f"X-WR-CALNAME:{NOMBRE}", "X-WR-TIMEZONE:America/Santo_Domingo",
              "X-WR-CALDESC:" + _texto("Audiencias, plazos y reuniones de su agenda en Papiniano. Se cambian en Papiniano."),
              # que vuelva a leerlo cada hora (el de Apple y Outlook lo respetan; Google lee cuando quiere)
              "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"]
    for f in fechas:
        lineas += _evento(f, ahora, enlace)
    lineas.append("END:VCALENDAR")
    return "\r\n".join(_doblar(x) for x in lineas) + "\r\n"
