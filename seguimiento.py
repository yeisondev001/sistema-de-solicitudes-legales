"""
Seguimiento de clientes: lo que devuelve la API interna de solo lectura GET /api/interno/usuarios (servidor.py).
=================================================================================================================
La usa Prieto, el asistente del dueño, para dar seguimiento: quién se registró y cuándo, cuántos días de prueba le
quedan, su correo, si paga y cuánto usa la app.

Privacidad (Ley 172-13): solo conteos y marcas. Nunca el texto de las consultas ni de los escritos, ni los clientes,
casos, archivos o fechas de la agenda. Los administradores no salen.

Lo que vale cada estado:
  prueba     la prueba gratis sigue corriendo
  activo     tiene acceso: Aspirante, Abogado, Buffet (su oficina) o Beta (sin cobro)
  vencido    se le acabó la prueba (o el plan) y nunca pagó
  cancelado  pagó alguna vez y ya venció, o el administrador desactivó la cuenta
«pago» es True solo si Polar avisó un cobro de esa cuenta y sigue activa: una cuenta Beta, o una que el administrador
pasó a Abogado a mano, no cuenta como que paga. En una oficina paga el dueño.
"""
import time
from datetime import datetime, timedelta, timezone

import cuentas

try:
    from zoneinfo import ZoneInfo
    RD = ZoneInfo("America/Santo_Domingo")
except Exception:   # sin la base de zonas horarias: República Dominicana no cambia la hora en verano
    RD = timezone(timedelta(hours=-4))

PLANES = {"prueba": "Prueba", "basico": "Aspirante", "activo": "Abogado", "beta": "Beta"}


def fecha(segundos):
    """Segundos → fecha ISO 8601 con la hora de Santo Domingo («2026-12-05T09:30:00-04:00»); None si no hay."""
    return datetime.fromtimestamp(segundos, RD).isoformat(timespec="seconds") if segundos else None


def inicio_del_dia(texto: str) -> float:
    """«AAAA-MM-DD» → el comienzo de ese día en Santo Domingo, en segundos. ValueError si no tiene esa forma."""
    return datetime.strptime(texto, "%Y-%m-%d").replace(tzinfo=RD).timestamp()


def _cuenta(x: dict, e: dict, ahora: int) -> dict:
    """Una cuenta de panel_usuarios (x) con sus datos_seguimiento (e), en la forma de la API."""
    en_oficina = bool(x.get("oficina_id") and e.get("oficina_plan"))
    base = e["oficina_plan"] if en_oficina else (x.get("plan") or "activo")
    hasta = x.get("prueba_hasta")
    pagado = bool(e.get("ultimo_pago"))
    if not x["activo"]:
        estado = "cancelado"
    elif base == "vencido" or (base == "prueba" and hasta and hasta < ahora):
        estado = "cancelado" if pagado else "vencido"
    elif base == "prueba":
        estado = "prueba"
    else:
        estado = "activo"
    # «vencido» no dice qué plan tenía: mejor vacío que inventado
    plan = "Buffet" if en_oficina else PLANES.get(base)
    dias = max(0, -(-(hasta - ahora) // 86400)) if base == "prueba" and hasta else None
    return {
        "id": str(x["id"]),
        "nombre": x.get("nombre") or x.get("usuario"),
        "correo": x.get("email") or None,
        "fecha_registro": fecha(x.get("creado")),
        "plan": plan,
        "estado": estado,
        "prueba_termina": fecha(hasta),
        "dias_restantes_prueba": dias,
        "ultimo_acceso": fecha(x.get("ultimo_acceso")),
        "total_consultas": int(x.get("preguntas") or 0),
        "total_escritos": int(e.get("escritos") or 0),
        "total_expedientes": int(e.get("expedientes") or 0),
        # la calculadora corre en el navegador y no se anota por cuenta: no se sabe
        "uso_calculadora_prestaciones": None,
        "uso_agenda": bool(e.get("fechas")),
        "pago": estado == "activo" and pagado,
        "fecha_ultimo_pago": fecha(e.get("ultimo_pago")),
        # vacío = no ha respondido (cookies) o la cuenta es de antes de anotarlo (anuncio)
        "consentimiento_ads": None if e.get("consentimiento_ads") is None else bool(e["consentimiento_ads"]),
        "vino_de_anuncio": None if e.get("vino_de_anuncio") is None else bool(e["vino_de_anuncio"]),
        "no_contactar": bool(e.get("no_contactar")),
        # aceptó novedades y promociones por correo: la publicidad solo a estos (Ley 172-13)
        "acepta_promociones": bool(e.get("promociones")),
    }


def informe(ahora: int = None, desde: float = None) -> dict:
    """El resumen de todos los clientes y la lista (solo los registrados desde «desde», si viene), lo más nuevo primero."""
    ahora = int(ahora or time.time())
    extra = cuentas.datos_seguimiento()
    hoy = datetime.fromtimestamp(ahora, RD).replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
    resumen = {"total_usuarios": 0, "registrados_hoy": 0, "registrados_ultimos_7_dias": 0, "en_prueba": 0,
               "prueba_vence_en_48h": 0, "pagando": 0, "pagando_por_plan": {"Aspirante": 0, "Abogado": 0, "Buffet": 0},
               "vencidos_sin_pagar": 0, "ingreso_mensual_usd": 0}
    ingreso, lista = 0.0, []
    for x in sorted(cuentas.panel_usuarios(ahora), key=lambda u: -u["id"]):
        if x["es_admin"]:
            continue
        e = extra.get(x["id"], {})
        c = _cuenta(x, e, ahora)
        creado = x.get("creado") or 0
        resumen["total_usuarios"] += 1
        resumen["registrados_hoy"] += creado >= hoy
        resumen["registrados_ultimos_7_dias"] += creado >= ahora - 7 * 86400
        if c["estado"] == "prueba":
            resumen["en_prueba"] += 1
            resumen["prueba_vence_en_48h"] += bool(x.get("prueba_hasta")) and x["prueba_hasta"] - ahora <= 48 * 3600
        resumen["vencidos_sin_pagar"] += c["estado"] == "vencido"
        if c["pago"]:
            resumen["pagando"] += 1
            resumen["pagando_por_plan"][c["plan"]] = resumen["pagando_por_plan"].get(c["plan"], 0) + 1
            ingreso += float(e.get("pago_mensual_usd") or 0)
        if desde is None or creado >= desde:
            lista.append(c)
    resumen["ingreso_mensual_usd"] = round(ingreso, 2)
    return {"generado": fecha(ahora), "resumen": resumen, "usuarios": lista}
