"""
Reporte de audiencia
====================
El abogado cuenta (hablando o escribiendo) qué pasó en la audiencia. La IA solo LEE lo dicho y devuelve datos
(¿se aplazó?, ¿para cuándo?, ¿qué plazos le dieron?); las fechas las calcula este módulo, no la IA.

Un plazo con día exacto («se aplazó para el 15 de marzo») entra a la agenda tal cual. Un plazo contado en días
(«10 días para depositar») se calcula desde la fecha de la audiencia y entra marcado «verifique la fecha»: cómo se
cuentan los días (francos, hábiles…) depende de cada caso, y una fecha mal contada puede costar un caso.
"""

from datetime import date, datetime, timedelta

MAX_DIAS = 400   # un plazo más largo que esto casi seguro es un error de lo dictado


def _fecha(valor) -> date | None:
    try:
        return datetime.strptime(str(valor).strip()[:10], "%Y-%m-%d").date()
    except (ValueError, TypeError):
        return None


def _hora(valor) -> str:
    try:
        return datetime.strptime(str(valor).strip()[:5], "%H:%M").strftime("%H:%M")
    except (ValueError, TypeError):
        return ""


def sumar_dias(base: date, dias: int, habiles: bool = False) -> date:
    """base + dias. Con habiles se saltan sábados y domingos (los feriados no: el abogado verifica)."""
    if not habiles:
        return base + timedelta(days=dias)
    actual, faltan = base, dias
    while faltan > 0:
        actual += timedelta(days=1)
        if actual.weekday() < 5:
            faltan -= 1
    return actual


def _hacia_adelante(f: date | None, hoy: date) -> date | None:
    """Una fecha dicha sin año («el 15 de febrero») es la próxima que viene: si la IA la puso en un año ya pasado,
    se pasa al año siguiente (si pasó hace más de 45 días). Las demás del pasado no entran a la agenda."""
    if f and f < hoy - timedelta(days=45):   # una fecha de hace pocos días es del pasado de verdad
        try:
            siguiente = f.replace(year=hoy.year if f.replace(year=hoy.year) >= hoy else hoy.year + 1)
        except ValueError:   # 29 de febrero
            return f
        if (siguiente - hoy).days <= 366 and siguiente.year - f.year <= 2:
            return siguiente
    return f


def _formato(f: date) -> str:
    return f.strftime("%d/%m/%Y")


def armar_agenda(analisis: dict, fecha_audiencia: date, hoy: date) -> tuple:
    """(las fechas para la agenda [{tipo, titulo, fecha, hora, lugar, notas, verificar}], lo que no se pudo poner
    [texto]). Entra lo que se pueda fechar y que no esté en el pasado; lo demás se avisa, nunca se pierde en silencio."""
    salida, omitidas = [], []
    nota_base = f"Puesta por Papiniano del reporte de la audiencia del {_formato(fecha_audiencia)}."
    prox = analisis.get("proxima_audiencia")
    if isinstance(prox, dict):
        f = _hacia_adelante(_fecha(prox.get("fecha")), hoy)
        if prox.get("fecha") and not f:
            omitidas.append(f"la próxima audiencia (no entendí la fecha «{prox.get('fecha')}»)")
        elif f and f < hoy:
            omitidas.append(f"la próxima audiencia (la fecha {_formato(f)} ya pasó)")
        if f and f >= hoy:
            motivo = str(prox.get("motivo") or "").strip()[:100]
            salida.append({"tipo": "audiencia", "titulo": "Audiencia" + (f": {motivo}" if motivo else " (continuación)"),
                           "fecha": f.isoformat(), "hora": _hora(prox.get("hora")),
                           "lugar": str(prox.get("lugar") or "").strip()[:160], "notas": nota_base, "verificar": False})
    for p in analisis.get("plazos") or []:
        if not isinstance(p, dict):
            continue
        que = str(p.get("que") or "").strip()[:110]
        if not que:
            continue
        exacta = _hacia_adelante(_fecha(p.get("fecha_exacta")), hoy)
        dias = p.get("dias")
        if exacta:
            f, verificar, detalle = exacta, False, "Fecha dicha por el juez o el abogado."
        elif isinstance(dias, int) and not isinstance(dias, bool) and 0 < dias <= MAX_DIAS:
            desde = _fecha(p.get("desde")) or fecha_audiencia
            tipo_dias = str(p.get("tipo_dias") or "")
            f = sumar_dias(desde, dias, habiles=(tipo_dias == "habiles"))
            verificar = True
            cuenta = {"habiles": "días hábiles (sin sábados ni domingos; no se descontaron feriados)",
                      "calendario": "días corridos"}.get(tipo_dias, "días corridos (no se dijo si eran hábiles o francos)")
            detalle = (f"VERIFIQUE LA FECHA: {dias} {cuenta} desde el {_formato(desde)}. "
                       "Confirme cómo se cuenta este plazo en su caso.")
        else:
            omitidas.append(f"«{que}» (no dijo cuántos días ni qué fecha)")
            continue
        if f < hoy:
            omitidas.append(f"«{que}» (la fecha {_formato(f)} ya pasó)")
            continue
        titulo = (f"Plazo: {que}" + (f" ({dias} días)" if not exacta and isinstance(dias, int) else "")
                  + (" · VERIFICAR FECHA" if verificar else ""))
        salida.append({"tipo": "plazo", "titulo": titulo[:160], "fecha": f.isoformat(), "hora": "", "lugar": "",
                       "notas": f"{nota_base} {detalle}", "verificar": verificar})
    return salida, omitidas
