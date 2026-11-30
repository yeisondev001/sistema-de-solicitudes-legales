"""
Cálculo de prestaciones laborales con las reglas fijas del Código de Trabajo, para que los montos no
dependan de la IA (que divide entre 30, inventa escalas o suma la indemnización del art. 95 sin juicio).

Si la pregunta trae un salario y un tiempo trabajado y habla de despido, desahucio o prestaciones, se
calcula aquí y la IA solo lo explica (ver ia.responder, parámetro `calculo`).

Reglas: las mismas de la calculadora pública (web/src/lib/prestaciones.ts), que copia el método de la
calculadora oficial del Ministerio de Trabajo (calculo.mt.gob.do). Texto de los artículos en leyes/codigo-de-trabajo.pdf.
  salario diario   salario del período ÷ 23.83 (mes), 11.91 (quincena) o 5.5 (semana), sin redondear
  tiempo     años, meses y días; el último día de trabajo cuenta
  preaviso   76    meses completos: 3 o más, 7 días; 6 o más, 14; 12 o más, 28
  cesantía   80    1 a 5 años: 21 por año; 5 años o más: 23 por año; la fracción de 3 meses o más suma 6 días, y la
                   de 6 meses o más, 13
  vacaciones 177, 180, 182   si ya tomó las del último año, las del año en curso con la escala del 180 (5 meses: 6
                   días … 11 meses: 12); si no, las del último año: 14 días (18 con 5 años o más)
  Navidad    219, 220   el salario por los meses y días trabajados en el año calendario, entre 12
  art. 95    solo si hay demanda y el tribunal declara injustificado el despido: hasta 6 meses de salario
             (desde la demanda hasta la sentencia). No se suma.
  art. 86    preaviso y cesantía se pagan en 10 días; si no, un día de salario por cada día de retraso.
"""

import re
from datetime import date

DIAS_MES = 23.83

_NUM = {"un": 1, "uno": 1, "una": 1, "dos": 2, "tres": 3, "cuatro": 4, "cinco": 5, "seis": 6, "siete": 7,
        "ocho": 8, "nueve": 9, "diez": 10, "once": 11, "doce": 12, "trece": 13, "catorce": 14, "quince": 15,
        "veinte": 20, "treinta": 30}
_N = r"(\d+(?:[.,]\d+)?|" + "|".join(_NUM) + r")"
_TEMA = re.compile(r"prestacion|liquidaci|despid|desahuci|cesant|preaviso|me botaron|me sacaron|me cancelaron"
                   r"|cancelaron|terminaron (?:el|mi) contrato", re.I)
_SALARIO = re.compile(
    r"(?:rd\s*\$?|\$|salario(?: mensual)?(?: de)?|gan(?:a|o|aba)|sueldo(?: de)?|cobr(?:a|o|aba))\s*(?:rd\s*\$?\s*)?"
    r"(\d{1,3}(?:[.,]\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d+)?)\s*(mil\b|k\b)?\s*(?:pesos)?\s*"
    r"(?:al |por |a la |cada )?(mes|mensual|quincena|quincenal|semana|semanal)?", re.I)
_SALARIO_PESOS = re.compile(r"(\d{1,3}(?:[.,]\d{3})+|\d{4,})\s*(?:pesos|rd)", re.I)
_ANIOS = re.compile(_N + r"\s*a[ñn]os?(?:\s*y\s*medio)?", re.I)
_MESES = re.compile(_N + r"\s*mes(?:es)?", re.I)
_DIAS = re.compile(_N + r"\s*d[ií]as?", re.I)


def _valor(t: str) -> float:
    t = t.lower()
    return float(_NUM[t]) if t in _NUM else float(t.replace(",", "."))


# como en la calculadora del Ministerio: el divisor del salario diario y el factor para llevarlo al mes
_DIVISOR = {"mes": 23.83, "quincena": 11.91, "semana": 5.5}
_AL_MES = {"mes": 1, "quincena": 2, "semana": 4.3333}


def _monto(texto: str):
    """Salario que dice el texto y su período: (50000, "mes"), (25000, "quincena")… o None."""
    for m in _SALARIO.finditer(texto):
        cifra = m.group(1)
        if re.fullmatch(r"\d{1,3}(?:[.,]\d{3})+(?:\.\d{1,2})?", cifra):
            cifra = re.sub(r"[.,](?=\d{3}\b)", "", cifra)
        valor = float(cifra)
        if m.group(2):
            valor *= 1000
        if valor < 1000:   # "gana 8 meses…" o un número suelto: no es un salario
            continue
        periodo = (m.group(3) or "mes").lower()
        return valor, "quincena" if periodo.startswith("quincen") else "semana" if periodo.startswith("seman") else "mes"
    m = _SALARIO_PESOS.search(texto)
    return (float(re.sub(r"[.,]", "", m.group(1))), "mes") if m else None


def _tiempo_en_meses(texto: str):
    """Tiempo trabajado en meses (con fracción) que dice el texto: '2 años y 3 meses', '8 meses'."""
    sin_salario = re.sub(r"\d{1,3}(?:[.,]\d{3})+", " ", texto)
    meses = 0.0
    hallado = False
    # solo la primera mención de cada unidad: "tenía 8 meses… en esos 8 meses" no son 16
    m = _ANIOS.search(sin_salario)
    if m:
        meses += _valor(m.group(1)) * 12 + (6 if "medio" in m.group(0).lower() else 0)
        hallado = True
    m = _MESES.search(sin_salario)
    if m:
        meses += _valor(m.group(1))
        hallado = True
    m = _DIAS.search(sin_salario)
    if m and hallado:   # "8 meses y 15 días"; días sueltos suelen ser otra cosa (plazos)
        meses += _valor(m.group(1)) / 30
    return meses if hallado and meses > 0 else None


def _escala_vacaciones(meses: int) -> int:
    """Art. 180, como en la calculadora del Ministerio: 5 meses 6 días, 6 meses 7 … 11 meses 12."""
    return min(meses, 11) + 1 if meses >= 5 else 0


def _dias_del_mes(mes: int, anio: int) -> int:
    if mes == 2:
        return 29 if anio % 4 == 0 else 28
    return 30 if mes in (4, 6, 9, 11) else 31


def _dinero(x: float) -> str:
    return f"RD$ {x:,.2f}"


def calcular(texto: str, hoy: date = None):
    """Si el texto pide prestaciones y trae salario y tiempo, devuelve el cálculo como texto (para la IA y
    para el abogado). Si falta un dato, None."""
    if not _TEMA.search(texto):
        return None
    monto, tiempo_meses = _monto(texto), _tiempo_en_meses(texto)
    if not monto or not tiempo_meses:
        return None
    valor, periodo = monto
    hoy = hoy or date.today()
    salario = valor * _AL_MES[periodo]          # al mes
    diario = valor / _DIVISOR[periodo]           # sin redondear, como el Ministerio
    anios = int(tiempo_meses // 12)
    meses = int(tiempo_meses - 12 * anios)
    dias = round((tiempo_meses - 12 * anios - meses) * 30)
    meses_totales = anios * 12 + meses

    preaviso = 28 if meses_totales >= 12 else 14 if meses_totales >= 6 else 7 if meses_totales >= 3 else 0
    cesantia = 23 * anios if anios >= 5 else 21 * anios if anios >= 1 else 0
    cesantia += 13 if meses >= 6 else 6 if meses >= 3 else 0
    vacaciones = _escala_vacaciones(meses)                       # ya tomó las del último año
    vacaciones_ultimo = 18 if meses_totales >= 60 else 14 if meses_totales >= 12 else _escala_vacaciones(meses_totales)
    # Navidad: del 1 de enero hasta hoy, con el día de hoy (como el Ministerio); si entró este año, desde que entró
    fin = date.fromordinal(hoy.toordinal() + 1)
    if fin.year > hoy.year:
        meses_anio, dias_anio = 12, 0
    else:
        meses_anio, dias_anio = fin.month - 1, fin.day - 1
    if meses_totales * 31 + dias < meses_anio * 31 + dias_anio:
        meses_anio, dias_anio = meses_totales, dias
    navidad = salario if meses_anio >= 12 else (meses_anio * salario
                                                + dias_anio * (23.83 / _dias_del_mes(fin.month, fin.year)) * diario) / 12

    def monto_de(n):
        return round(n * diario, 2)

    filas = [
        ("Preaviso", "art. 76", f"{preaviso} días", monto_de(preaviso)),
        ("Auxilio de cesantía", "art. 80", f"{cesantia} días", monto_de(cesantia)),
        ("Vacaciones del año en curso", "arts. 177, 180 y 182", f"{vacaciones} días", monto_de(vacaciones)),
        ("Salario de Navidad proporcional", "arts. 219 y 220", f"{meses_anio} meses y {dias_anio} días del año",
         navidad),
    ]
    total = sum(f[3] for f in filas)
    partes = [f"{anios} año{'s' if anios != 1 else ''}" if anios else "",
              f"{meses} mes{'es' if meses != 1 else ''}" if meses else "",
              f"{dias} día{'s' if dias != 1 else ''}" if dias else ""]
    tiempo = ", ".join(x for x in partes if x) or "0 días"
    en_periodo = {"mes": "mensual", "quincena": "quincenal", "semana": "semanal"}[periodo]
    lineas = [
        "CÁLCULO DE PRESTACIONES (método de la calculadora del Ministerio de Trabajo; úsalo tal cual, no lo rehagas):",
        f"Datos: salario {en_periodo} {_dinero(valor)}; tiempo trabajado {tiempo}; terminación por desahucio o "
        f"despido sin causa, contrato por tiempo indefinido.",
        "",
        f"Salario diario: {_dinero(valor)} / {_DIVISOR[periodo]} = {_dinero(diario)}.",
        "",
        "| Concepto | Artículo | Días | Monto |",
        "|---|---|---|---|",
        *[f"| {c} | {a} | {d} | {_dinero(m)} |" for c, a, d, m in filas],
        f"| **Total** | | | **{_dinero(total)}** |",
        "",
        "Notas:",
        "- Preaviso y cesantía se pagan dentro de 10 días; si no, el empleador debe además un día de salario "
        f"({_dinero(diario)}) por cada día de retraso (art. 86).",
        f"- Vacaciones: la tabla supone que ya tomó las del último año. Si no las tomó, en vez de esos {vacaciones} "
        f"días se pagan {vacaciones_ultimo} ({_dinero(monto_de(vacaciones_ultimo))}), y el total queda en "
        f"{_dinero(total - monto_de(vacaciones) + monto_de(vacaciones_ultimo))}.",
        f"- Navidad: se supuso que el contrato termina hoy ({hoy.day}/{hoy.month}/{hoy.year}). El salario de Navidad no "
        "puede pasar de cinco salarios mínimos (art. 219).",
        "- Si el salario variaba (comisiones), el diario sale del promedio de los últimos 12 meses (art. 85): la "
        "calculadora gratis de papinianord.com/calculadora-prestaciones-laborales lo saca mes por mes.",
        "- Art. 95: NO está sumado. Solo si el trabajador demanda y el tribunal declara injustificado el despido, "
        f"además se le pagan los salarios desde la demanda hasta la sentencia, hasta un máximo de 6 meses "
        f"({_dinero(6 * salario)}).",
    ]
    if meses_totales < 3:
        lineas.append("- Menos de 3 meses: no corresponde preaviso ni cesantía (arts. 76 y 80).")
    return "\n".join(lineas)


def para_mostrar(calculo: str) -> str:
    """El cálculo tal cual para el abogado, sin la instrucción que lleva para la IA."""
    return re.sub(r"^CÁLCULO DE PRESTACIONES.*\n", "**Cálculo de prestaciones (Código de Trabajo)**\n\n", calculo)
