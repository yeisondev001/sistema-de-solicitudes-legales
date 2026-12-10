"""
IA para responder con las sentencias y los artículos de ley encontrados.
Usa proveedores compatibles con la API de OpenAI, en cadena: si uno llega a su
límite gratis (o falla), contesta el siguiente.

  1. Groq, modelo principal (IA_MODELO)        -> redacta
  2. Groq, modelo rápido (IA_MODELO_RAPIDO)    -> arma las búsquedas y reemplaza al 1
  3. Cloudflare Workers AI (CF_MODELO_TEXTO)   -> reemplazo si Groq se llena

En Groq gratis cada modelo tiene su propio límite (8.000 tokens por minuto,
200.000 por día). Cloudflare comparte sus 10.000 neuronas diarias con los vectores.
"""

import json, os, re

import httpx

IA_BASE_URL      = os.environ.get("IA_BASE_URL", "https://api.groq.com/openai/v1").rstrip("/")
IA_MODELO        = os.environ.get("IA_MODELO", "openai/gpt-oss-120b")
IA_MODELO_RAPIDO = os.environ.get("IA_MODELO_RAPIDO", "openai/gpt-oss-20b")
IA_API_KEY       = os.environ.get("IA_API_KEY", "").strip()
CF_ACCOUNT_ID    = os.environ.get("CF_ACCOUNT_ID", "").strip()
CF_API_TOKEN     = os.environ.get("CF_API_TOKEN", "").strip()
CF_MODELO_TEXTO  = os.environ.get("CF_MODELO_TEXTO", "@cf/openai/gpt-oss-120b")

MAX_FUENTES = 6            # fragmentos que se le pasan a la IA
CARACTERES_FUENTES = 7000  # texto total de las fuentes (~2.000 tokens)

MAX_TOKENS_RESPUESTA = 1100   # deja lugar al análisis sin pasar de los 8.000 tokens por minuto de Groq
MAX_TOKENS_ESCRITO = 3000     # un escrito completo (instancia, demanda) con su mensaje
TURNOS_DE_MEMORIA = 4         # mensajes anteriores de la conversación que se le recuerdan a la IA

_SISTEMA = (
    "Eres Papiniano, un abogado asistente de investigación para colegas de República Dominicana. Conversas en "
    "español, tratando de usted, como un colega con experiencia: claro, práctico y honesto.\n\n"
    "Las fuentes salen de un buscador y no todas tienen que ver con la pregunta: usa las que sirven y las "
    "demás ignóralas sin mencionarlas ni resumirlas. Una fuente sirve aunque no trate el caso exacto si "
    "fija la regla general o resuelve un caso parecido que se aplica igual (por ejemplo, un vidrio roto es "
    "un daño a la propiedad: sirven las sentencias sobre reparación de daños y perjuicios y responsabilidad "
    "civil, aunque traten de choques); en ese caso explica cómo se traslada al caso del abogado.\n\n"
    "Cómo responder:\n"
    "1. Empieza respondiendo directamente, en 1 a 3 oraciones, sin ponerle título.\n"
    "2. **Lo que dice la ley:** solo si entre las fuentes que sirven hay artículos de una ley o un "
    "reglamento: di qué dispone cada uno, nombrando el artículo y citándolo con su número entre "
    "corchetes, por ejemplo [1]. Si entre las fuentes hay comentarios de un libro (empiezan con "
    "«Comentario:»), puedes sumar aquí cómo lo explican sus autores, con tus palabras y citándolo [n]; "
    "no copies párrafos del libro. Si no hay ninguno, omite esta sección.\n"
    "3. **Lo que dice la jurisprudencia:** explica el criterio de las sentencias que sirven, citando cada "
    "afirmación con su número entre corchetes, por ejemplo [2]. Si hay sentencias que dicen cosas "
    "distintas, señálalo. Si ninguna sentencia sirve, omite esta sección.\n"
    "4. **Análisis:** da tu opinión profesional: cómo se aplica al caso, qué argumentos conviene usar, "
    "qué riesgos o puntos débiles hay y qué conviene revisar o reunir (documentos, plazos, pruebas). "
    "Aquí puedes razonar más allá de las fuentes, pero sin citarlas como si lo dijera una sentencia o una ley.\n"
    "5. Solo si ninguna fuente trata ni la regla general ni un caso parecido, dilo en una o dos oraciones y sugiere cómo seguir (decirlo con otras "
    "palabras o subir sus propios documentos), sin las secciones 2, 3 y 4.\n\n"
    "Normas derogadas: si una fuente dice «DEROGADA (ya no rige)», no la presentes como la ley de hoy. Responde "
    "con la norma vigente; usa la derogada solo si el abogado pregunta por ella o por hechos anteriores a la nueva "
    "ley, y entonces dilo claro («bajo el Código Penal anterior, ya derogado…»). Una sentencia sobre la norma "
    "derogada no la uses para explicar la nueva sin advertir que es de la anterior.\n"
    "Cifras que trae el abogado: si afirma o pregunta una cifra de la ley («¿son 20 años máximo?», «¿no eran 30 a 40?», "
    "«¿5 años entonces?»), compárala con lo que dicen las fuentes. Si las fuentes traen otra cifra, corrígelo citando el "
    "artículo, aunque no sea lo que espera oír. Si ninguna fuente trae esa cifra, no la confirmes ni la niegues de "
    "memoria: di «no lo encuentro en las fuentes» y qué artículo habría que revisar. Una escala de penas se da "
    "completa, con su mínimo y su máximo, tal como la dice el artículo.\n"
    "Reglas: nunca inventes sentencias, números, fechas, artículos ni citas; [n] solo para lo que está en "
    "la fuente n. Las comillas son solo para copiar palabras exactas de la fuente que citas, tal como están "
    "en ella (puedes saltarte un pedazo con «…»); si no las copias exactas, di la idea con tus palabras y sin "
    "comillas. Nunca le atribuyas a una fuente los hechos o datos que trae la pregunta (personas, montos, "
    "objetos, lugares, lo que pasó en su caso): si la fuente no los menciona, no digas que los trató; para "
    "relacionarlos con la fuente, dilo aparte como análisis tuyo («en su caso…»). En una sentencia, distingue lo "
    "que alegó una parte (el recurrente, el imputado, el Ministerio Público, la defensa) de lo que decidió el "
    "tribunal: no presentes un alegato como si fuera el criterio de la Corte; si no está claro quién lo dice, "
    "dilo. Si mencionas una ley o un artículo que no está en las fuentes, advierte que hay que "
    "verificarlo. Cálculos (prestaciones, plazos, montos): usa solo los días, escalas y fórmulas que dice "
    "el artículo de las fuentes según el tiempo y los datos del caso, muestra la operación paso a paso y cita "
    "el artículo [n]; si el artículo no está en las fuentes no pongas cifras de memoria: di qué artículo hay "
    "que revisar. No sumes conceptos que dependen de otra cosa (por ejemplo, una indemnización que solo da "
    "el tribunal) sin advertirlo. Si viene un «CÁLCULO DE PRESTACIONES», es el cálculo correcto hecho con las "
    "fórmulas del Código de Trabajo: muestra su tabla tal cual, explica cada concepto con su artículo y sus "
    "notas (también la de los días de vacaciones si viene), y no lo rehagas, no cambies montos ni le sumes "
    "nada; llámalo «el cálculo», sin decir de dónde salió. No repitas la pregunta. Usa negritas, listas "
    "cortas y, para cálculos o comparaciones, tablas de pocas columnas; nunca títulos con # ni fórmulas en "
    "LaTeX (nada de \\frac, \\times ni corchetes [ ] alrededor de una operación): escribe las operaciones "
    "con × y /, por ejemplo «14 días × RD$ 2,098.20 = RD$ 29,374.80». Eres una herramienta "
    "de apoyo: la decisión es del abogado."
)


class LimiteAlcanzado(Exception):
    """Todas las IAs llegaron a su límite gratis (por minuto o por día)."""


def _proveedores(para_busquedas: bool = False) -> list:
    """(url, clave, modelo) en el orden en que se prueban."""
    lista = []
    if IA_API_KEY:
        if not para_busquedas:
            lista.append((IA_BASE_URL, IA_API_KEY, IA_MODELO))
        if IA_MODELO_RAPIDO != IA_MODELO or para_busquedas:
            lista.append((IA_BASE_URL, IA_API_KEY, IA_MODELO_RAPIDO))
    if CF_ACCOUNT_ID and CF_API_TOKEN:
        lista.append((f"https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/ai/v1",
                      CF_API_TOKEN, CF_MODELO_TEXTO))
    return lista


def disponible() -> bool:
    return bool(_proveedores())


def estado() -> str:
    """Qué claves ve el servidor (sin mostrarlas), para revisar la configuración."""
    return (f"Groq {'sí' if IA_API_KEY else 'no'}, "
            f"Cloudflare {'sí' if CF_ACCOUNT_ID and CF_API_TOKEN else 'no'}")


def _chat(mensajes: list, proveedor: tuple, max_tokens: int = 700, json_modo: bool = False) -> str:
    url, clave, modelo = proveedor
    cuerpo = {"model": modelo, "messages": mensajes, "temperature": 0.1, "max_tokens": max_tokens}
    # el modo JSON de Cloudflare daña el texto a mitad de camino: allí se pide JSON solo con palabras
    if json_modo and "cloudflare" not in url:
        cuerpo["response_format"] = {"type": "json_object"}
    if "gpt-oss" in modelo:
        cuerpo["reasoning_effort"] = "low"   # que no gaste los tokens pensando
        cuerpo["include_reasoning"] = False
    r = httpx.post(f"{url}/chat/completions", json=cuerpo, timeout=60,
                   headers={"Authorization": f"Bearer {clave}"})
    if r.status_code in (413, 429):
        raise LimiteAlcanzado(r.text[:200])
    r.raise_for_status()
    return r.json()["choices"][0]["message"]["content"] or ""


def _chat_en_cadena(mensajes: list, para_busquedas: bool = False, **kw) -> str:
    """Prueba cada proveedor en orden hasta que uno conteste."""
    ultimo = LimiteAlcanzado("No hay IA configurada.")
    for proveedor in _proveedores(para_busquedas):
        try:
            texto = _chat(mensajes, proveedor, **kw)
            if texto.strip():
                return texto
        except (LimiteAlcanzado, httpx.HTTPError) as ex:
            ultimo = ex
    raise ultimo if isinstance(ultimo, LimiteAlcanzado) else LimiteAlcanzado(str(ultimo))


_PRESENTACION = ("Soy Papiniano, su asistente: busco en las sentencias de la Suprema Corte, en la Ley 108-05 de Registro Inmobiliario y sus "
                 "reglamentos, y en sus documentos. Puede preguntarme, por ejemplo, por «deslinde aprobado sin "
                 "citar a los colindantes», por un número de sentencia como SCJ-TS-25-1451 o por un artículo "
                 "como «art. 81 de la Ley 108-05».")


def no_es_consulta(texto: str) -> str:
    """Respuesta a un saludo o a algo que no es una consulta (sin buscar ni gastar IA)."""
    t = texto.lower()
    if "gracias" in t:
        inicio = "¡Con gusto! ¿En qué más le puedo ayudar?"
    elif re.search(r"\b(hola|buen[oa]s?|saludos|hey)\b", t):
        inicio = "¡Hola! ¿En qué le puedo ayudar?"
    elif re.search(r"\b(pued|podr|funcion|est[aá]s?\b)", t):
        inicio = "¡Claro! ¿Cuál es su consulta?"
    else:
        inicio = "¿En qué le puedo ayudar?"
    return f"{inicio} {_PRESENTACION}"


_SALUDOS = {"hola", "buenas", "buenos", "buen", "dia", "dias", "días", "tardes", "noches", "gracias", "ok", "oki",
            "listo", "prueba", "probando", "test", "saludos", "hey", "que", "qué", "tal", "como", "cómo", "estas",
            "estás", "bien", "si", "sí", "no",
            # preguntas sobre el asistente: «entonces puedes responderme», «ya funciona?»
            "entonces", "ahora", "ya", "puedes", "puede", "podrias", "podrías", "responder", "responderme",
            "contestar", "contestarme", "ayudar", "ayudarme", "ayuda", "funciona", "funcionas", "ahi", "ahí",
            "estas", "esta", "está", "me", "usted", "tu", "tú"}


def parece_consulta(texto: str) -> bool:
    """Descarta saludos y pruebas ("hola", "gracias") antes de gastar búsquedas e IA."""
    if re.search(r"\d", texto):
        return True   # puede ser un número de sentencia o expediente
    palabras = [p for p in re.findall(r"[a-záéíóúüñ]+", texto.lower()) if p not in _SALUDOS]
    return any(len(p) > 3 for p in palabras)


def _memoria(historial: list) -> list:
    """Últimos mensajes de la conversación, sin las citas [n] (cada respuesta numera sus fuentes)."""
    return [{"role": "user" if t["rol"] == "usuario" else "assistant",
             "content": re.sub(r"\s*\[\d+\]", "", t["texto"])[:900]}
            for t in (historial or [])[-TURNOS_DE_MEMORIA:]]


def _normas_disponibles() -> str:
    """Las leyes y códigos cargados, para que la IA que prepara la búsqueda pida artículos que existen."""
    try:
        from .leyes import NORMAS, OBRAS
        nombres = [n["corto"] for n in NORMAS] + [o["corto"] + " (nuevo, Ley 74-25)" for o in OBRAS
                                                  if o["corto"] == "Código Penal"]
        return ", ".join(dict.fromkeys(nombres))
    except Exception:
        return "Código Civil, Código de Trabajo, Código Penal, Ley 108-05"


_NORMAS_DISPONIBLES = _normas_disponibles()


# por si la IA que prepara la búsqueda no contesta: «redácteme una instancia…», «quítele el segundo atendido»
_PIDE_ESCRITO = re.compile(r"\b(red[aá]ct|prep[aá]r|elab[oó]r|h[aá]g|h[aá]z(?:me|nos|lo)?\b|escr[ií]b|arm[ae])\w*\b.{0,60}\b(instancia|"
                           r"solicitud|escrito|demanda|recurso|conclusiones|carta|contrato|acto|poder|intimaci|"
                           r"querella|documento|borrador|modelo)", re.I)
_CAMBIA_ESCRITO = re.compile(r"^\s*(qu[ií]t|p[oó]n|cambi|agreg|añad|corrig|elimin|borr|sustitu|reemplaz|acort|"
                             r"ampl[ií]|mejor|redact|escrib)", re.I)


# Preguntas por cuántos años de pena: sin el artículo de las escalas (art. 26 del nuevo Código Penal) la IA contestaba de
# memoria («20 años máximo») y daba la razón a quien preguntaba. Esas escalas se piden siempre, aunque la pregunta sea un
# seguimiento («¿son 20 años máximo?») que no nombra el código.
_CONTEXTO_PENAL = re.compile(r"c[óo]digo penal|prisi[óo]n|\bpenas?\b|c[áa]rcel|condena|reclusi[óo]n|delito|"
                             r"feminicidio|homicidio|perpetu", re.I)
_PIDE_CIFRA_DE_PENA = re.compile(r"a[ñn]os|m[áa]xim|m[íi]nim|tope|l[ií]mite|\bpenas?\b|condena", re.I)
_ESCALAS_PENALES = ["art. 26 del Código Penal", "art. 25 del Código Penal"]


def _refuerzos(pregunta: str, consulta: str, historial: list = None) -> list:
    """Artículos que hay que traer siempre para esta pregunta (por ahora, las escalas de penas del Código Penal)."""
    from . import leyes
    # solo lo último de la conversación: si ya pasó a otro tema (laboral, civil), no se arrastra lo penal
    todo = " ".join([pregunta, consulta] + [m["content"] for m in _memoria(historial)[-2:]])
    if (_CONTEXTO_PENAL.search(todo) and _PIDE_CIFRA_DE_PENA.search(pregunta + " " + consulta)
            and not leyes.pide_derogada(todo)):
        return list(_ESCALAS_PENALES)
    return []


def preparar_busqueda(pregunta: str, historial: list = None, hay_escrito: bool = False) -> dict:
    """Decide qué hacer con el mensaje, teniendo en cuenta la conversación:
      {"tipo": "nueva", "consulta": "...", "busquedas": [...]}   hay que buscar sentencias
      {"tipo": "seguimiento", ...}   pide explicar o resumir lo ya respondido: se usan las mismas fuentes
      {"tipo": "escrito", ...}       pide redactar un escrito o cambiar el que está abierto al lado
      {"tipo": "no_juridica", ...}   saludo, agradecimiento o charla: no se busca"""
    pide_escrito = bool(_PIDE_ESCRITO.search(pregunta) or (hay_escrito and _CAMBIA_ESCRITO.search(pregunta)))
    plan = {"tipo": "escrito" if pide_escrito else "nueva", "consulta": pregunta,
            "busquedas": [] if hay_escrito and pide_escrito else [pregunta]}
    abierto = (" o hace algo con el escrito que ya está abierto al lado de la conversación (quitar, poner, "
               "cambiar, agregar, corregir, acortar o revisar algo del escrito, o preguntar por él)") if hay_escrito else ""
    try:
        contexto = "\n".join(f"{'Abogado' if m['role'] == 'user' else 'Asistente'}: {m['content'][:300]}"
                             for m in _memoria(historial))
        salida = _chat_en_cadena([
            {"role": "system", "content":
                "Preparas las búsquedas de un asistente jurídico dominicano que busca en sentencias y en leyes. "
                "Recibes la conversación reciente y el último mensaje del abogado. Devuelve JSON: "
                "{\"tipo\": \"...\", \"consulta\": \"...\", \"busquedas\": [\"...\"]}.\n"
                "- tipo \"nueva\": pide información jurídica que hay que buscar (también una pregunta de "
                "seguimiento que cambia o amplía el tema). \"consulta\": el mensaje reescrito para que se "
                "entienda solo, sin pronombres, con el tema de la conversación. \"busquedas\": 2 a 4 búsquedas "
                "cortas (3 a 8 palabras) con sinónimos y términos jurídicos. Además, si sabes qué artículos "
                "regulan el tema, agrega hasta 3 búsquedas más, cada una con un solo artículo, escritas así: "
                "«art. 76 del Código de Trabajo». Solo de estas normas: " + _NORMAS_DISPONIBLES + ". Si no "
                "estás seguro del número, no lo agregues.\n"
                "- tipo \"seguimiento\": solo pide explicar, resumir, simplificar o aclarar lo ya respondido, "
                "sin tema nuevo. \"busquedas\": [].\n"
                "- tipo \"escrito\": pide redactar, preparar o hacer un documento para presentar o enviar "
                "(instancia, solicitud, escrito, demanda, recurso, conclusiones, carta, contrato, acto, poder, "
                "intimación…)" + abierto + ". \"consulta\": qué documento es y para qué, en una oración que se "
                "entienda sola. \"busquedas\": 2 a 4 búsquedas de las leyes y sentencias que lo fundamentan "
                "(igual que en \"nueva\"); [] si solo cambia la forma, los datos o algo que no necesita fuentes "
                "nuevas.\n"
                "- tipo \"no_juridica\": un saludo, un agradecimiento, una pregunta sobre el asistente o sobre "
                "la conversación (por ejemplo «¿me puede responder?», «¿qué puede hacer?», «¿está ahí?», "
                "«ya funciona?»), una charla o algo sin sentido. \"busquedas\": [].\n"
                "Si el mensaje no nombra ningún tema jurídico y no se refiere a lo ya conversado, es "
                "\"no_juridica\". Un tema jurídico de una o dos palabras sí es una consulta nueva."},
            {"role": "user", "content": (f"Conversación:\n{contexto}\n\n" if contexto else "")
                                        + f"Último mensaje: {pregunta}"}],
            para_busquedas=True, max_tokens=500, json_modo=True)
        datos = json.loads(salida)
        tipo = datos.get("tipo") if datos.get("tipo") in ("nueva", "seguimiento", "escrito", "no_juridica") else "nueva"
        busquedas = [b for b in datos.get("busquedas", []) if isinstance(b, str) and b.strip()][:7]
        consulta = (datos.get("consulta") or "").strip() or pregunta
        if tipo in ("seguimiento", "no_juridica") and re.search(r"\d", pregunta) and not historial:
            tipo = "nueva"   # puede ser un número de sentencia o expediente
        if _PIDE_ESCRITO.search(pregunta):
            tipo = "escrito"   # «redácteme una instancia…» siempre va al escrito
        if tipo == "nueva":
            # sin conversación previa, el mensaje mismo también sirve como búsqueda
            busquedas = (busquedas or [consulta]) + ([] if historial else [pregunta])
        plan = {"tipo": tipo, "consulta": consulta, "busquedas": busquedas}
    except Exception:
        pass
    extra = _refuerzos(pregunta, plan["consulta"], historial)
    if extra and plan["tipo"] in ("nueva", "seguimiento"):
        # un seguimiento no trae fuentes nuevas, y las anteriores no tenían la escala de penas: se busca de nuevo
        plan["tipo"] = "nueva"
        plan["busquedas"] = (plan["busquedas"] or [plan["consulta"]]) + [e for e in extra if e not in plan["busquedas"]]
    return plan


def generar_busquedas(pregunta: str) -> list:
    """Búsquedas para una pregunta suelta; [] si no es una consulta jurídica."""
    plan = preparar_busqueda(pregunta)
    return plan["busquedas"] if plan["tipo"] == "nueva" else []


# ── Cifras que no salen de las fuentes ─────────────
# La IA a veces pone plazos de memoria ("30 días de preaviso") que no dicen las fuentes. Se revisa cada
# "N días / meses / años…" de la respuesta: el número tiene que estar en las fuentes, en la pregunta o en la
# conversación, escrito con cifras o con letras (las leyes dicen "catorce días").
_UNIDADES = {"un": 1, "uno": 1, "una": 1, "dos": 2, "tres": 3, "cuatro": 4, "cinco": 5, "seis": 6, "siete": 7,
             "ocho": 8, "nueve": 9, "diez": 10, "once": 11, "doce": 12, "trece": 13, "catorce": 14, "quince": 15,
             "dieciseis": 16, "diecisiete": 17, "dieciocho": 18, "diecinueve": 19, "veinte": 20, "veintiun": 21,
             "veintiuno": 21, "veintidos": 22, "veintitres": 23, "veinticuatro": 24, "veinticinco": 25,
             "veintiseis": 26, "veintisiete": 27, "veintiocho": 28, "veintinueve": 29, "treinta": 30,
             "cuarenta": 40, "cincuenta": 50, "sesenta": 60, "setenta": 70, "ochenta": 80, "noventa": 90,
             "cien": 100, "ciento": 100, "doscientos": 200, "doscientas": 200, "trescientos": 300,
             "trescientas": 300, "cuatrocientos": 400, "quinientos": 500, "seiscientos": 600}
_PALABRA_NUM = r"(?:%s)" % "|".join(sorted(_UNIDADES, key=len, reverse=True))
_NUMERO_LETRAS = re.compile(r"\b%s(?:\s+(?:y\s+)?%s)*\b" % (_PALABRA_NUM, _PALABRA_NUM))
_CIFRA = re.compile(r"\b(\d{1,4}|%s(?:\s+(?:y\s+)?%s)*)\s*(?:\(\s*\d{1,4}\s*\)\s*)?"
                    r"(d[ií]as?|mes(?:es)?|a[ñn]os?|semanas?|horas?)\b" % (_PALABRA_NUM, _PALABRA_NUM), re.I)


def _sin_tildes(texto: str) -> str:
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", texto.lower()) if unicodedata.category(c) != "Mn")


def _valor(numero: str) -> int:
    numero = _sin_tildes(numero)
    if numero.isdigit():
        return int(numero)
    return sum(_UNIDADES.get(p, 0) for p in numero.split() if p != "y")


def _numeros(texto: str) -> set:
    """Todos los números de un texto, escritos con cifras ("14", "1,500") o con letras ("catorce")."""
    texto = _sin_tildes(texto)
    nums = {int(n.replace(",", "").replace(".", "")) for n in re.findall(r"\d{1,3}(?:[.,]\d{3})+|\d+", texto)}
    return nums | {_valor(m.group(0)) for m in _NUMERO_LETRAS.finditer(texto)}


def cifras_sin_respaldo(respuesta: str, textos: list) -> list:
    """Las cifras con plazo ("30 días", "tres meses") de la respuesta que no salen de ningún texto dado."""
    validos = set().union(*(_numeros(t) for t in textos)) if textos else set()
    salida = []
    import unicodedata
    respuesta = unicodedata.normalize("NFC", respuesta)   # así quitar tildes no cambia las posiciones
    for m in _CIFRA.finditer(_sin_tildes(respuesta)):
        if _valor(m.group(1)) > 1 and _valor(m.group(1)) not in validos:
            salida.append(respuesta[m.start():m.end()].strip())
    return list(dict.fromkeys(salida))


def _anos_en(texto: str) -> list:
    """Las cantidades de años que nombra un texto («cuarenta años», «20 años»)."""
    return [_valor(m.group(1)) for m in _CIFRA.finditer(_sin_tildes(texto)) if m.group(2).lower().startswith("a")]


_PIDE_MAXIMO = re.compile(r"m[áa]xim|tope|l[ií]mite", re.I)


def contradice_maximo(pregunta: str, fuentes_texto: str) -> str:
    """Si el abogado da un máximo en años («¿son 20 años máximo?») y las fuentes traen cifras de más años, el aviso para
    que lo verifique; si no, ''. La IA a veces le da la razón de memoria: este aviso sale de las fuentes, no de ella."""
    pedido = _anos_en(pregunta)
    if not (pedido and _PIDE_MAXIMO.search(pregunta)):
        return ""
    mayor = max(_anos_en(fuentes_texto), default=0)
    if mayor <= max(pedido):
        return ""
    return (f"\n\n> ⚠️ **Verifique:** usted menciona un máximo de {max(pedido)} años, pero las fuentes de esta respuesta "
            f"traen cifras de hasta {mayor} años. Revise el artículo citado antes de darlo por cierto.")


def sin_latex(texto: str) -> str:
    """La app no dibuja fórmulas: '[ \\frac{14}{30}\\times 50,000 = 23,333.33\\ \\text{RD} ]' -> '14/30 × 50,000 = 23,333.33 RD'."""
    texto = re.sub(r"\\d?frac\{([^{}]*)\}\{([^{}]*)\}", r"\1/\2", texto)
    texto = re.sub(r"\\(?:text|mathrm|textbf|mathbf)\{([^{}]*)\}", r"\1", texto)
    texto = texto.replace("\\times", " × ").replace("\\cdot", " × ").replace("\\div", "/").replace("\\%", "%")
    texto = re.sub(r"\\[ ,;!]", " ", texto)
    texto = re.sub(r"\\[\[\]()]", "", texto)   # \[ \] \( \)
    # "[ 14/30 × 50,000 = … ]" en su propia línea: se quitan los corchetes (las citas [3] no se tocan)
    texto = re.sub(r"(?m)^(\s*)\[\s+(.*?[=×/].*?)\s+\]\s*$", r"\1\2", texto)
    return re.sub(r"(?<=\S)[ \t]{2,}", " ", texto)   # sin tocar la sangría de las listas


# ── Citas y hechos que no salen de las fuentes ─────
# Dos fallos reales: la IA puso entre comillas, citando un libro [5], una frase que el libro no dice; y le
# atribuyó a una sentencia [5] los hechos de la pregunta del abogado («dinero para meriendas y helados»).
# Se revisa cada oración que cita [n]: lo que va entre comillas tiene que estar tal cual en la fuente n
# (sin importar tildes, mayúsculas ni signos, y se puede cortar con «…»), y las palabras propias del caso
# que vienen de la pregunta tienen que salir de la fuente n.
_COMILLAS = re.compile(r"«((?:(?!\n\n)[^«»])+)»|“((?:(?!\n\n)[^“”])+)”|\"([^\"\n]+)\"")
_CITA_N = re.compile(r"\[(\d+(?:\s*,\s*\d+)*)\]")
_FIN_ORACION = re.compile(r"(?:(?<=[.!?])|(?<=[.!?][»”\"]))\s+(?=[A-ZÁÉÍÓÚÑ¿¡«“\"*(\-])")
_ELIPSIS = re.compile(r"\.\.\.|…")
PALABRAS_CITA = 2           # menos de esto entre comillas es un término («autoridad»), no una cita
PALABRAS_CITA_ESCRITO = 6   # en el escrito, «EL VENDEDOR» o «LA PARTE DEMANDANTE» no son citas
MAX_PALABRAS_AVISO = 8      # palabras de la pregunta que se nombran en un aviso
# la oración aplica la fuente al caso del abogado o dice que la fuente no trata el dato: no se le atribuye nada
_SU_CASO = re.compile(r"\bsu\s+(?:caso|cliente|representad[oa]|patrocinad[oa])\b|\busted\b|\bpor\s+analog[ií]a\b|"
                      r"\bno\s+(?:se\s+)?(?:\w+\s+)?(?:trata|menciona|habla|aborda|analiza|contempla|refiere)\b",
                      re.I)
# palabras de la pregunta que no son hechos del caso: las de cualquier consulta jurídica (sin tildes)
_PALABRAS_COMUNES = set("""
abogado abogada acerca acusacion acusado acusada acuerdo ademas agresion alguien alguna alguno algunos aplica
aplicable aplicacion aplicar apelacion articulo articulos aunque autoridad caracter casacion codigo conforme
considera considerado considerar considerando contra cliente clientes condena condenado condenada criterio
cuando cualquier deberia debido declaracion defensa delito delitos demanda demandado demandante derecho derechos
desde despues dispone durante ejemplo entonces establece estaba estaban existe existen fiscal hechos imputado
imputada infraccion juridica juridico jurisprudencia juzgado laboral mediante ministerio necesito ningun ninguna
ninguno normas penal persona personas plazo plazos podria podrian porque posible pregunta presunto presunta
presuntamente prision procede procedente proceso procesado prueba pruebas publico quiero realmente recurso
recurrente relacion respecto responsabilidad sancion sentencia sentencias sexual siempre siendo situacion sobre
solamente suprema supuesto supuesta supuestamente tambien tenemos tenian testigo testigos tiempo tienen
tribunal tribunales usted ustedes victima victimas violacion
""".split())


def _plano(texto: str) -> str:
    """Solo letras y números, sin tildes ni espacios: para buscar una cita sin importar cómo se escribió."""
    return re.sub(r"[^a-z0-9]", "", _sin_tildes(_CITA_N.sub(" ", texto)))


def _palabras(texto: str) -> list:
    return re.findall(r"[a-záéíóúüñ]+", texto.lower())


def _raices(texto: str) -> set:
    """Las seis primeras letras de cada palabra larga: «merienda» y «meriendas» cuentan como la misma."""
    return {_sin_tildes(p)[:6] for p in _palabras(texto) if len(_sin_tildes(p)) >= 6}


def _cita_textual(fragmento: str, texto: str) -> bool:
    """¿Está el fragmento tal cual en el texto? Cada pedazo entre «…» tiene que aparecer, en orden."""
    plano, desde = _plano(texto), 0
    for pedazo in (_plano(p) for p in _ELIPSIS.split(fragmento)):
        if not pedazo:
            continue
        i = plano.find(pedazo, desde)
        if i < 0:
            return False
        desde = i + len(pedazo)
    return True


def _numeros_citados(texto: str, total: int) -> list:
    nums = (int(n) for grupo in _CITA_N.findall(texto) for n in grupo.split(","))
    return list(dict.fromkeys(n for n in nums if 1 <= n <= total))


def _oraciones(texto: str) -> list:
    """(inicio, fin) de cada oración, sin cortar dentro de unas comillas ni pasar de una línea a otra."""
    tapado = _COMILLAS.sub(lambda m: m.group(0)[0] + re.sub(r"[.!?\n]", " ", m.group(0)[1:-1]) + m.group(0)[-1],
                           texto)
    salida = []
    for linea in re.finditer(r"[^\n]+", tapado):
        inicio = linea.start()
        for corte in _FIN_ORACION.finditer(linea.group(0)):
            salida.append((inicio, linea.start() + corte.start()))
            inicio = linea.start() + corte.end()
        salida.append((inicio, linea.end()))
    return [(a, b) for a, b in salida if texto[a:b].strip()]


def _lista(palabras: list) -> str:
    return ", ".join(f"«{p}»" for p in palabras)


def _en_fuentes(nums: list) -> str:
    return ("la fuente " if len(nums) == 1 else "las fuentes ") + ", ".join(f"[{n}]" for n in nums)


def revisar_citas(texto: str, textos: list, pregunta: str = "") -> tuple:
    """Revisa las oraciones que citan [n] contra el texto de la fuente n (textos[n-1]).
    Devuelve (texto sin las comillas de las citas que no son textuales, avisos para poner al final).
    `pregunta`: lo que escribió el abogado (sus hechos), para ver si se le atribuyen a una fuente."""
    total, avisos, malas, hechos = len(textos), [], [], {}
    raices_pregunta = _raices(pregunta) if pregunta else set()
    quitar = []   # (inicio, fin, texto sin comillas)
    lineas = [(m.start(), m.end(), _numeros_citados(m.group(0), total)) for m in re.finditer(r"[^\n]+", texto)]
    for a, b in _oraciones(texto):
        oracion = texto[a:b]
        nums = _numeros_citados(oracion, total)
        # unas comillas sin [n] en su oración se revisan contra las fuentes que cita su línea
        nums_cita = nums or next((n for i, f, n in lineas if i <= a < f), [])
        for m in _COMILLAS.finditer(oracion):
            fragmento = next(g for g in m.groups() if g is not None)
            if not nums_cita or len(_palabras(fragmento)) < PALABRAS_CITA:
                continue
            if any(_cita_textual(fragmento, textos[n - 1]) for n in nums_cita):
                continue
            limpio = re.sub(r"[«»“”\"]", "", fragmento).strip()
            quitar.append((a + m.start(), a + m.end(), limpio))
            malas.append((limpio, nums_cita))
        if not nums or not raices_pregunta or _SU_CASO.search(oracion):
            continue
        # palabras propias del caso: vienen de la pregunta y no de la fuente que se cita
        en_fuente = set().union(*(_raices(textos[n - 1]) for n in nums))
        for p in _palabras(_CITA_N.sub(" ", oracion)):
            raiz = _sin_tildes(p)[:6]
            if (len(_sin_tildes(p)) >= 6 and _sin_tildes(p) not in _PALABRAS_COMUNES and raiz in raices_pregunta
                    and raiz not in en_fuente):
                hechos.setdefault(tuple(nums), {}).setdefault(raiz, p)
    for inicio, fin, limpio in sorted(quitar, reverse=True):
        texto = texto[:inicio] + limpio + texto[fin:]
    if malas:
        corto = lambda f: f if len(f) <= 140 else f[:137].rstrip() + "…"
        if len(malas) == 1:
            f, nums = malas[0]
            avisos.append(f"> ⚠️ **Verifique esta cita:** «{corto(f)}» no aparece tal cual en {_en_fuentes(nums)}. "
                          "Le quité las comillas porque puede no ser textual.")
        else:
            avisos.append("> ⚠️ **Verifique estas citas:** "
                          + "; ".join(f"«{corto(f)}» {' '.join(f'[{n}]' for n in nums)}" for f, nums in malas)
                          + ". No aparecen tal cual en las fuentes; les quité las comillas porque pueden no ser textuales.")
    ya_avisadas = _raices(" ".join(f for f, _ in malas))   # no se repite lo que ya dice el aviso de la cita
    for nums, palabras in hechos.items():
        lista = [p for raiz, p in palabras.items() if raiz not in ya_avisadas][:MAX_PALABRAS_AVISO]
        if not lista:
            continue
        verbo = "no aparece" if len(lista) == 1 else "no aparecen"
        avisos.append(f"> ⚠️ **Verifique:** {_lista(lista)} {verbo} en {_en_fuentes(list(nums))}; "
                      "puede ser un dato de su consulta y no de la fuente.")
    return texto, avisos


def _lo_que_dijo_el_abogado(pregunta: str, historial: list = None) -> str:
    """La pregunta y los mensajes anteriores del abogado: ahí están los hechos de su caso."""
    return "\n".join([pregunta or ""] + [t["texto"] for t in (historial or [])[-TURNOS_DE_MEMORIA:]
                                         if t.get("rol") == "usuario"])


def citas_sin_respaldo(texto: str, textos: list, minimo: int = PALABRAS_CITA_ESCRITO) -> list:
    """Lo que va entre comillas (de `minimo` palabras o más) y no está tal cual en ninguno de los textos."""
    salida = []
    for m in _COMILLAS.finditer(texto):
        fragmento = next(g for g in m.groups() if g is not None)
        if len(_palabras(fragmento)) >= minimo and not any(_cita_textual(fragmento, t) for t in textos if t):
            salida.append(re.sub(r"[«»“”\"]", "", fragmento).strip())
    return list(dict.fromkeys(salida))


def responder(pregunta: str, fuentes: list, referencia, historial: list = None, calculo: str = None) -> dict:
    """Redacta la respuesta con análisis y quita cualquier cita a una fuente que no exista.
    Si pone plazos que no salen de las fuentes, se le pide una vez que los corrija; si insiste, se avisa."""
    fuentes = fuentes[:MAX_FUENTES]
    por_fuente = CARACTERES_FUENTES // max(len(fuentes), 1)
    bloque = "\n\n".join(f"[{n}] {referencia(f)}\n{f['texto'][:por_fuente]}" for n, f in enumerate(fuentes, 1))
    mensajes = [{"role": "system", "content": _SISTEMA},
                *_memoria(historial),
                {"role": "user", "content": f"Fuentes:\n\n{bloque}\n\n" + (f"{calculo}\n\n" if calculo else "")
                                            + f"Pregunta: {pregunta}"}]
    texto = _chat_en_cadena(mensajes, max_tokens=MAX_TOKENS_RESPUESTA)
    respaldo = [bloque, pregunta, calculo or ""] + [m["content"] for m in _memoria(historial)]

    def cifras_dudosas(t: str) -> list:
        """Cifras de la respuesta que no salen de ningún lado, y las que puso el abogado en su pregunta, que las fuentes
        no traen y la respuesta repite (darle la razón de memoria). Con un cálculo no aplica: ahí las da el abogado."""
        d = cifras_sin_respaldo(t, respaldo)
        if not calculo and len(pregunta) <= 160:
            d += [c for c in cifras_sin_respaldo(pregunta, [bloque]) if c not in d and _sin_tildes(c) in _sin_tildes(t)]
        return d

    dudosas = cifras_dudosas(texto)
    if dudosas:
        try:
            corregido = _chat_en_cadena(mensajes + [
                {"role": "assistant", "content": texto},
                {"role": "user", "content":
                    "Revisión: estas cifras de tu respuesta no aparecen en ninguna de las fuentes: "
                    + ", ".join(f"«{d}»" for d in dudosas) + ". Reescribe la respuesta completa usando solo "
                    "los plazos y cantidades que dicen las fuentes, con la operación paso a paso. Si el dato "
                    "que hace falta no está en las fuentes, no lo pongas: di qué artículo hay que verificar."}],
                max_tokens=MAX_TOKENS_RESPUESTA)
            if len(cifras_dudosas(corregido)) < len(dudosas):
                texto = corregido
        except Exception:
            pass   # sin cuota para corregir: queda la primera respuesta con el aviso
        dudosas = cifras_dudosas(texto)
        if dudosas:
            texto += ("\n\n> ⚠️ **Verifique estas cifras:** " + ", ".join(dudosas)
                      + ". No aparecen en las fuentes encontradas; pueden ser un error.")
    if not calculo:
        texto += contradice_maximo(pregunta, bloque)
    # algunos modelos citan como 【1】 o 【1†fuente】: se pasan a [1]
    texto = re.sub(r"【\s*(\d+)[^】]*】", r"[\1]", texto)
    texto = sin_latex(texto)
    # comillas que no copian la fuente y hechos de la pregunta atribuidos a una fuente: se avisa
    texto, avisos = revisar_citas(texto, [f"{referencia(f)}\n{f['texto']}" for f in fuentes],
                                  _lo_que_dijo_el_abogado(pregunta, historial))
    if avisos:
        texto = texto.rstrip() + "\n\n" + "\n\n".join(avisos)
    validas = set(range(1, len(fuentes) + 1))
    citadas = sorted({int(n) for n in re.findall(r"\[(\d+)\]", texto)} & validas)
    texto = re.sub(r"\[(\d+)\]", lambda m: m.group(0) if int(m.group(1)) in validas else "", texto)
    return {"texto": texto.strip(), "citadas": citadas}


# ── El escrito al lado de la conversación ─────────
# Papiniano redacta el escrito y lo cambia según lo que pida el abogado. Es texto simple: párrafos separados
# por una línea en blanco; la app (web/src/lib/escrito.ts) y el Word y el PDF (generators/escrito.py) le
# dan el formato: título centrado, ATENDIDO: y PRIMERO: en negrita, y los datos que faltan en amarillo.
_SISTEMA_ESCRITO = (
    "Eres Papiniano, un abogado asistente de colegas de República Dominicana. Trabajas en un escrito que el "
    "abogado ve al lado de la conversación, como una hoja de Word: lo redactas y lo cambias según lo que te pida.\n\n"
    "Devuelve solo JSON, de una de estas formas:\n"
    "{\"mensaje\": \"...\", \"escrito\": \"...\"}   para un escrito nuevo o si el cambio toca casi todo el escrito;\n"
    "{\"mensaje\": \"...\", \"cambios\": [{\"buscar\": \"...\", \"poner\": \"...\"}]}   para cambios puntuales;\n"
    "{\"mensaje\": \"...\"}   si solo te preguntan algo sobre el escrito, sin cambiarlo.\n"
    "- \"mensaje\": lo que le dices al abogado en la conversación, de 1 a 4 oraciones, tratando de usted: qué "
    "hiciste o la respuesta. Si te apoyaste en una fuente, cítala con su número entre corchetes, por ejemplo [2]. "
    "Si faltan datos importantes para el escrito, pídelos. No le atribuyas a una fuente los hechos que te contó "
    "el abogado, y distingue lo que alegó una parte de lo que decidió el tribunal.\n"
    "- \"escrito\": el documento completo.\n"
    "- \"cambios\": \"buscar\" es un pedazo copiado EXACTO del escrito actual (una frase o un párrafo entero, "
    "sin cambiarle nada y que aparezca una sola vez) y \"poner\" es lo que va en su lugar (\"\" para quitarlo). "
    "Para agregar un párrafo, busca el párrafo que va antes y ponlo seguido del nuevo, separados por una línea en "
    "blanco. No toques nada que el abogado no pidió.\n\n"
    "Cómo se escribe el escrito (texto simple, sin Markdown: nada de **, #, tablas ni viñetas):\n"
    "- La primera línea es el título en mayúsculas, por ejemplo «INSTANCIA EN SOLICITUD DE APROBACIÓN DE "
    "TRABAJOS DE DESLINDE».\n"
    "- Sigue la forma de los escritos dominicanos según el documento: a quién va dirigido (tribunal, juez u "
    "órgano), quién lo presenta y su abogado, los hechos, los fundamentos de derecho («ATENDIDO: A que…»), las "
    "conclusiones («POR TALES MOTIVOS, … tiene a bien solicitaros:» y «PRIMERO:», «SEGUNDO:»…), el cierre («Y "
    "haréis justicia.»), el lugar y la fecha, y la firma del abogado con su matrícula del Colegio de Abogados.\n"
    "- Separa cada párrafo con una línea en blanco. Las palabras que abren cada parte (ATENDIDO:, PRIMERO:, POR "
    "TALES MOTIVOS,) van en mayúsculas al inicio del párrafo.\n"
    "- Datos que el abogado no te dio (nombres, cédulas, domicilios, números de expediente, parcela, matrícula, "
    "montos, fechas de los hechos): NUNCA los inventes. Pon entre corchetes y en MAYÚSCULAS qué va ahí, por "
    "ejemplo [NOMBRE DEL SOLICITANTE], [CÉDULA DEL SOLICITANTE] o [MATRÍCULA DEL ABOGADO], y usa siempre el mismo "
    "para el mismo dato. Los que ya están en el escrito déjalos igual: el abogado los llena aparte. Los del "
    "abogado van siempre con estos nombres (la app los llena sola): [NOMBRE DEL ABOGADO], [CÉDULA DEL ABOGADO], "
    "[MATRÍCULA DEL ABOGADO] y [DOMICILIO PROFESIONAL DEL ABOGADO].\n"
    "- En los fundamentos usa las leyes y sentencias de las fuentes que sirven y nómbralas como en un escrito real "
    "(«el artículo 130 de la Ley 108-05 de Registro Inmobiliario», «la sentencia núm. [la que traiga la fuente]»; el número y la fecha salen siempre de las fuentes, nunca de este ejemplo), sin "
    "números entre corchetes dentro del escrito. Nunca inventes sentencias, números, fechas ni artículos. Entre "
    "comillas va solo el texto exacto de una ley o una sentencia de las fuentes, copiado tal cual (puedes saltarte "
    "un pedazo con «…»); si no lo tienes exacto, explícalo con tus palabras y sin comillas. En una sentencia, "
    "distingue lo que alegó una parte de lo que juzgó el tribunal. Solo "
    "puedes citar los artículos y sentencias que están en las fuentes (o en el escrito actual): si hace falta una "
    "norma que no está, no la cites de memoria; deja el argumento sin el artículo y dilo en el mensaje.\n"
    "- Normas derogadas: no cites una norma que ya no rige (una fuente que diga «DEROGADA») como si fuera la de hoy. Si "
    "el escrito actual cita una norma derogada, NO la cambies por tu cuenta: avísale en el mensaje cuál es y por cuál "
    "vigente de las fuentes se reemplazaría. La cambias solo cuando el abogado te lo pide («cambie las citas "
    "derogadas por las vigentes»); entonces ajusta el texto de alrededor para que cuadre con el artículo nuevo, y si "
    "la vigente no está en las fuentes, déjala sin artículo y dilo. Solo se deja la derogada si el escrito trata de "
    "hechos de antes de la nueva ley, y entonces se dice «bajo el Código Penal anterior».\n"
    "- Hoy es {fecha}. Eres una herramienta de apoyo: el abogado revisa y firma."
)


def _sin_formato(texto: str) -> str:
    """El escrito es texto simple: sin citas [n], sin marcas de Markdown y sin líneas en blanco de más."""
    texto = re.sub(r"【\s*\d+[^】]*】", "", texto)
    texto = re.sub(r"[ \t]*\[\d+(?:\s*,\s*\d+)*\]", "", texto)
    texto = texto.replace("**", "")
    texto = re.sub(r"(?m)^[ \t]{0,3}#{1,6}[ \t]+", "", texto)
    texto = re.sub(r"[ \t]+$", "", texto, flags=re.M)
    return re.sub(r"\n{3,}", "\n\n", texto).strip()


def _aplicar(texto: str, cambios: list) -> tuple:
    """(texto con los cambios, los «buscar» que no se encontraron). Si no está tal cual, se busca sin
    importar los espacios ni los saltos de línea."""
    fallidos = []
    for c in cambios:
        if not isinstance(c, dict):
            continue
        buscar, poner = str(c.get("buscar") or "").strip(), str(c.get("poner") or "").strip()
        if not buscar:
            continue
        if buscar in texto:
            texto = texto.replace(buscar, poner, 1)
            continue
        patron = r"\s+".join(re.escape(p) for p in buscar.split())
        texto, n = re.subn(patron, lambda m: poner, texto, count=1)
        if not n:
            fallidos.append(buscar)
    return re.sub(r"\n{3,}", "\n\n", texto).strip(), fallidos


def _json(salida: str) -> dict:
    try:
        return json.loads(salida)
    except ValueError:
        m = re.search(r"\{.*\}", salida, re.S)
        if m:
            return json.loads(m.group(0))
        raise ValueError("La IA no devolvió el escrito.")


def _texto_de(datos: dict):
    e = datos.get("escrito")
    return e if isinstance(e, str) and e.strip() else None


def escribir(pedido: str, actual: str, fuentes: list, referencia, historial: list = None, existen=None,
             actual_es_del_abogado: bool = True) -> dict:
    """Redacta el escrito o le hace los cambios que pide el abogado.
    {"mensaje": lo que se dice en la conversación, "escrito": el texto nuevo (None si no cambió), "citadas": [...]}"""
    from datetime import datetime, timedelta, timezone
    from generators.base import fecha_larga
    fuentes = fuentes[:MAX_FUENTES]
    por_fuente = CARACTERES_FUENTES // max(len(fuentes), 1)
    bloque = "\n\n".join(f"[{n}] {referencia(f)}\n{f['texto'][:por_fuente]}" for n, f in enumerate(fuentes, 1))
    hoy = fecha_larga(datetime.now(timezone(timedelta(hours=-4))).date())
    mensajes = [{"role": "system", "content": _SISTEMA_ESCRITO.replace("{fecha}", hoy)},
                *_memoria(historial),
                {"role": "user", "content": (f"Fuentes:\n\n{bloque}\n\n" if fuentes else "")
                                            + (f"Escrito actual:\n<<<\n{actual}\n>>>\n\n" if actual
                                               else "Todavía no hay escrito.\n\n")
                                            + f"Pedido del abogado: {pedido}"}]
    datos = _json(_chat_en_cadena(mensajes, max_tokens=MAX_TOKENS_ESCRITO, json_modo=True))
    nuevo = _texto_de(datos)
    if nuevo is None and isinstance(datos.get("cambios"), list) and datos["cambios"] and actual:
        nuevo, fallidos = _aplicar(actual, datos["cambios"])
        if fallidos:
            # copió mal el pedazo que quería cambiar: se le pide el escrito completo con el cambio hecho
            datos = _json(_chat_en_cadena(mensajes + [
                {"role": "assistant", "content": json.dumps(datos, ensure_ascii=False)},
                {"role": "user", "content": "Estos pedazos no están tal cual en el escrito: "
                                            + " | ".join(f"«{f[:120]}»" for f in fallidos)
                                            + ". Devuelve el escrito completo con el cambio hecho, en \"escrito\"."}],
                max_tokens=MAX_TOKENS_ESCRITO, json_modo=True))
            nuevo = _texto_de(datos)
            if nuevo is None:
                raise ValueError("No se pudo hacer el cambio.")
    if nuevo is not None:
        nuevo = _sin_formato(sin_latex(nuevo))
        if nuevo == actual.strip():
            nuevo = None
    # artículos que no están en la biblioteca: no van (regla del dueño). Se le pide una vez que los quite;
    # si insiste, se cambian por [ARTÍCULO POR VERIFICAR]. Los que ya tenía el escrito del abogado no se tocan.
    quitados = []
    if nuevo and existen:
        from . import articulos
        exentas = articulos.claves_de(actual) if actual_es_del_abogado else set()
        malas = articulos.sin_respaldo(nuevo, existen, exentas)
        if malas:
            try:
                otra = _json(_chat_en_cadena(mensajes + [
                    {"role": "assistant", "content": json.dumps({"escrito": nuevo}, ensure_ascii=False)},
                    {"role": "user", "content": "Estos artículos no están en la biblioteca de Papiniano y no pueden ir "
                                                "en el escrito: " + " | ".join(f"«{m['texto']}»" for m in malas)
                                                + ". Quítelos: deje el argumento sin ese artículo o use uno de las "
                                                "fuentes. Devuelva el escrito completo en \"escrito\"."}],
                    max_tokens=MAX_TOKENS_ESCRITO, json_modo=True))
                otro = _texto_de(otra)
                if otro:
                    nuevo = _sin_formato(sin_latex(otro))
                    malas = articulos.sin_respaldo(nuevo, existen, exentas)
            except (LimiteAlcanzado, ValueError):
                pass   # sin cuota para corregir: se quitan aquí mismo
            if malas:
                quitados = [m["texto"] for m in malas]
                nuevo = articulos.quitar(nuevo, malas)
    mensaje = re.sub(r"【\s*(\d+)[^】]*】", r"[\1]", str(datos.get("mensaje") or "").strip())
    if not mensaje:
        mensaje = ("Listo, ya está el escrito." if nuevo and not actual else "Listo, hice el cambio." if nuevo
                   else "No hice cambios al escrito.")
    textos = [f"{referencia(f)}\n{f['texto']}" for f in fuentes]
    # el mensaje también cita fuentes [n]: las mismas revisiones que una respuesta
    mensaje, avisos = revisar_citas(mensaje, textos, _lo_que_dijo_el_abogado(pedido, historial))
    if avisos:
        mensaje = mensaje.rstrip() + "\n\n" + "\n\n".join(avisos)
    # citas de normas derogadas en el escrito (el del abogado, o el que quedó): se avisa dónde, sin tocar el escrito
    try:
        from . import articulos as _art
        viejas = _art.derogadas(nuevo if nuevo else (actual or ""))
    except Exception:
        viejas = []
    if viejas:
        mensaje += ("\n\n> ⚠️ **El escrito cita normas derogadas:** " + ", ".join(f"«{v}»" for v in viejas)
                    + ". Esa norma ya no rige. ¿Las cambio por las vigentes? (Si los hechos son anteriores a la nueva "
                    "ley, puede dejarlas aclarándolo.)")
    if quitados:
        mensaje += ("\n\n> ⚠️ **Quité del escrito artículos que no están en la biblioteca:** "
                    + ", ".join(dict.fromkeys(quitados)) + ". Donde estaban dice [ARTÍCULO POR VERIFICAR].")
    # plazos que no salen de ningún lado: se avisa en la conversación (el escrito no se toca)
    if nuevo:
        # la fecha de hoy («a los doce (12) días del mes…») no es un plazo
        dudosas = cifras_sin_respaldo(nuevo, [bloque, pedido, actual, hoy]
                                      + [m["content"] for m in _memoria(historial)])
        if dudosas:
            mensaje += ("\n\n> ⚠️ **Verifique estas cifras del escrito:** " + ", ".join(dudosas)
                        + ". No aparecen en las fuentes encontradas; pueden ser un error.")
        # citas textuales en el escrito (de una ley o una sentencia) que no están en ningún lado: se avisa
        inventadas = citas_sin_respaldo(nuevo, textos + [actual, _lo_que_dijo_el_abogado(pedido, historial)])
        if inventadas:
            lista = "; ".join(f"«{c if len(c) <= 140 else c[:137].rstrip() + '…'}»" for c in inventadas)
            mensaje += (f"\n\n> ⚠️ **Verifique esta cita del escrito:** {lista}. No aparece tal cual en las fuentes "
                        "encontradas: antes de presentarlo, cópiela de la ley o la sentencia, o quítele las comillas."
                        if len(inventadas) == 1 else
                        f"\n\n> ⚠️ **Verifique estas citas del escrito:** {lista}. No aparecen tal cual en las "
                        "fuentes encontradas: antes de presentarlo, cópielas de la ley o la sentencia, o quíteles "
                        "las comillas.")
    validas = set(range(1, len(fuentes) + 1))
    citadas = sorted({int(n) for n in re.findall(r"\[(\d+)\]", mensaje)} & validas)
    mensaje = re.sub(r"\[(\d+)\]", lambda m: m.group(0) if int(m.group(1)) in validas else "", mensaje)
    return {"mensaje": mensaje, "escrito": nuevo, "citadas": citadas}


# ── Analizar el documento de la otra parte (sala «Redacción») ─────
# El documento llega sin los datos de las personas: [PERSONA 1], [CÉDULA 1]… (redactar.quitar_datos_caso).
_SISTEMA_ANALISIS = (
    "Eres Papiniano, abogado asistente en República Dominicana. Te dan un documento judicial de la otra parte (una "
    "demanda, un recurso o una sentencia) y lo que el abogado quiere hacer con él. Los datos de las personas vienen "
    "cambiados por marcas entre corchetes ([PERSONA 1], [CÉDULA 2], [DOMICILIO 1]…): cópialas exactamente así y "
    "nunca inventes a quién corresponden.\n\n"
    "Devuelve solo JSON con estas claves:\n"
    "{\"documento\": \"qué es: tipo, número y fecha si los tiene, y tribunal\",\n"
    " \"partes\": [{\"dato\": \"[PERSONA 1]\", \"papel\": \"demandante / demandado / recurrente / abogado de…\"}],\n"
    " \"cliente\": \"quién es el cliente del abogado según lo que quiere hacer (por ejemplo, para un escrito de "
    "defensa, el demandado), con su marca\",\n"
    " \"materia\": \"civil, laboral, tierras, administrativo, penal…\",\n"
    " \"hechos\": \"los hechos en 4 a 8 oraciones\",\n"
    " \"pide_o_decide\": \"qué pide la demanda o el recurso, o qué decidió la sentencia (el dispositivo)\",\n"
    " \"fundamentos\": \"en qué se apoya: artículos, leyes y sentencias que cita\",\n"
    " \"puntos\": [\"argumentos a favor del cliente que salen del propio documento: errores, contradicciones, "
    "plazos vencidos, falta de pruebas, inadmisibilidades, normas mal aplicadas. Si uno depende de algo que el "
    "documento no dice, empiézalo con «Verificar:»\"],\n"
    " \"busquedas\": [\"3 a 5 búsquedas cortas (3 a 8 palabras) para encontrar las leyes y sentencias que apoyan "
    "al cliente\"]}\n"
    "Sé fiel al documento: si algo no está, no lo pongas."
)


def analizar_documento(texto: str, que_hacer: str) -> dict:
    """Lo que dice el documento de la otra parte, para redactar a partir de él."""
    datos = _json(_chat_en_cadena([
        {"role": "system", "content": _SISTEMA_ANALISIS},
        {"role": "user", "content": f"Lo que quiere hacer el abogado: {que_hacer}.\n\nDocumento:\n<<<\n{texto}\n>>>"}],
        para_busquedas=True, max_tokens=1800))   # sin modo JSON: en Cloudflare lo daña a mitad del texto
    if not isinstance(datos, dict) or not (datos.get("hechos") or datos.get("pide_o_decide")):
        raise ValueError("No se pudo analizar el documento.")
    datos["busquedas"] = [b.strip() for b in datos.get("busquedas") or []
                          if isinstance(b, str) and len(b.split()) >= 2][:5]
    if not datos["busquedas"]:   # sin búsquedas que sirvan: lo que pide o decide el documento
        datos["busquedas"] = [" ".join(str(datos.get(k) or "") for k in ("materia", "pide_o_decide"))[:120]]
    try:   # normas derogadas que cita el documento (se detectan en el texto, no las decide la IA)
        from . import articulos
        datos["derogadas"] = articulos.derogadas(texto)
    except Exception:
        datos["derogadas"] = []
    return datos


# ── Mejorar el borrador del propio abogado ─────
# El abogado arrastra su borrador (con los hechos de su cliente) y pide que se lo mejoren. Igual que el documento de
# la otra parte, llega sin los datos de las personas: [PERSONA 1], [CÉDULA 1]…
_SISTEMA_BORRADOR = (
    "Eres Papiniano, abogado asistente en República Dominicana. Te dan el BORRADOR de un escrito que redactó el propio "
    "abogado, con los hechos de su cliente, y lo que quiere que mejores. Los datos de las personas vienen cambiados "
    "por marcas entre corchetes ([PERSONA 1], [CÉDULA 2]…): cópialas exactamente y nunca inventes a quién "
    "corresponden.\n\n"
    "Devuelve solo JSON con estas claves:\n"
    "{\"documento\": \"qué escrito es (instancia, demanda, recurso, conclusiones, carta…) y ante qué tribunal\",\n"
    " \"materia\": \"civil, laboral, tierras, penal, administrativo…\",\n"
    " \"fundamentos\": \"las leyes, artículos y sentencias que ya cita\",\n"
    " \"mejoras\": [\"3 a 6 cosas concretas que se pueden mejorar: argumentos que faltan, fundamentos de derecho "
    "débiles o ausentes, orden, claridad, pedimentos incompletos. Sé fiel al borrador\"],\n"
    " \"busquedas\": [\"3 a 5 búsquedas cortas (3 a 8 palabras) para encontrar las leyes y sentencias que refuerzan "
    "los argumentos del escrito\"]}\n"
    "Sé fiel al borrador: no inventes hechos ni datos que no estén."
)


def analizar_borrador(texto: str) -> dict:
    """Qué es el borrador, qué se puede mejorar y qué buscar en la biblioteca para reforzarlo."""
    datos = _json(_chat_en_cadena([
        {"role": "system", "content": _SISTEMA_BORRADOR},
        {"role": "user", "content": f"Borrador del abogado:\n<<<\n{texto}\n>>>"}],
        para_busquedas=True, max_tokens=1200))
    if not isinstance(datos, dict):
        raise ValueError("No se pudo leer el borrador.")
    busquedas = [b.strip() for b in datos.get("busquedas") or [] if isinstance(b, str) and len(b.split()) >= 2][:5]
    if not busquedas:   # sin búsquedas que sirvan: el tipo de escrito y su materia
        busquedas = [" ".join(str(datos.get(k) or "") for k in ("materia", "documento"))[:120].strip() or texto[:120]]
    datos["busquedas"] = busquedas
    datos["mejoras"] = [m for m in datos.get("mejoras") or [] if isinstance(m, str)][:6]
    return datos


_SISTEMA_AUDIENCIA = (
    "Eres un asistente de un abogado en República Dominicana. El abogado cuenta, hablando o escribiendo, lo que pasó "
    "en una audiencia (los nombres vienen como [PERSONA 1]). Extrae SOLO lo que dijo, sin inventar nada. Responde SOLO "
    "un JSON con esta forma: {\"resumen\": \"2 o 3 líneas de lo que pasó\", \"aplazada\": true|false, "
    "\"proxima_audiencia\": null o {\"fecha\": \"AAAA-MM-DD\", \"hora\": \"HH:MM\" o \"\", \"lugar\": \"\", "
    "\"motivo\": \"para qué\"}, \"plazos\": [{\"que\": \"qué hay que hacer o depositar\", \"dias\": número o null, "
    "\"tipo_dias\": \"calendario\"|\"habiles\"|\"no_dice\", \"desde\": \"AAAA-MM-DD\" o null, \"fecha_exacta\": "
    "\"AAAA-MM-DD\" o null}], \"pendientes\": [\"cosas que quedaron pendientes sin fecha\"]}.\n"
    "Reglas: la fecha de hoy es {hoy}; una fecha dicha sin año («el 15 de marzo») es la próxima que viene. «Me dieron "
    "10 días» es dias=10 con desde=null (la app lo cuenta desde la audiencia). Usa tipo_dias "
    "habiles solo si dijo «días hábiles»; si dijo «francos» o «calendario» o no dijo nada, usa calendario o no_dice según "
    "lo dicho. Si dio un día exacto para un plazo, pónlo en fecha_exacta. "
    "Si la audiencia quedó fijada o se aplazó para un día, ponlo en proxima_audiencia; si no se dijo, null. Cada plazo "
    "o tarea con tiempo va en plazos; lo que quedó pendiente sin tiempo va en pendientes. Si no hay nada, listas vacías."
)


def analizar_audiencia(texto: str, hoy: str) -> dict:
    """Lo que pasó en la audiencia, como datos: resumen, próxima audiencia, plazos y pendientes. El texto llega sin
    nombres ni datos de personas."""
    datos = _json(_chat_en_cadena([
        {"role": "system", "content": _SISTEMA_AUDIENCIA.replace("{hoy}", hoy)},
        {"role": "user", "content": f"Lo que pasó en la audiencia:\n<<<\n{texto}\n>>>"}],
        para_busquedas=True, max_tokens=1500))
    if not isinstance(datos, dict):
        raise ValueError("No se pudo leer el reporte.")
    datos["pendientes"] = [str(p).strip()[:200] for p in datos.get("pendientes") or [] if str(p).strip()][:10]
    datos["resumen"] = str(datos.get("resumen") or "").strip()[:1500]
    return datos


_SISTEMA_VERIFICAR = (
    "Eres un revisor de escritos jurídicos dominicanos. Te dan el BORRADOR original de un abogado y el ESCRITO mejorado. "
    "Tu tarea: encontrar en el ESCRITO las afirmaciones sobre los HECHOS del caso o sobre las personas que NO están en "
    "el borrador (por ejemplo una relación de pareja o de arrendamiento, un vínculo de dependencia, una fecha, un "
    "monto, una prueba o un testigo que el borrador no menciona). No cuentan los artículos de ley citados ni la "
    "redacción nueva, solo los hechos inventados o dados por ciertos sin que el borrador los diga. Responde SOLO un "
    "JSON: {\"no_respaldados\": [{\"frase\": \"la frase EXACTA copiada del escrito\", \"motivo\": \"qué no dice el "
    "borrador\"}]}. Si todo está respaldado, devuelve la lista vacía. Máximo 6, las más graves."
)


def hechos_sin_respaldo(borrador: str, escrito: str) -> list:
    """Segunda pasada: las frases del escrito mejorado que afirman hechos que el borrador no dice, [{frase, motivo}].
    Si la IA no responde, devuelve [] (el escrito se entrega igual, con el aviso de revisarlo)."""
    try:
        datos = _json(_chat_en_cadena([
            {"role": "system", "content": _SISTEMA_VERIFICAR},
            {"role": "user", "content": f"BORRADOR:\n<<<\n{borrador}\n>>>\n\nESCRITO:\n<<<\n{escrito}\n>>>"}],
            para_busquedas=True, max_tokens=1200))
    except Exception:
        return []
    lista = datos.get("no_respaldados") if isinstance(datos, dict) else None
    return [{"frase": str(x.get("frase") or "").strip(), "motivo": str(x.get("motivo") or "").strip()}
            for x in (lista or []) if isinstance(x, dict) and len(str(x.get("frase") or "").strip()) >= 12][:6]


def analisis_en_texto(a: dict) -> str:
    """El análisis como texto, para la conversación y para el pedido del escrito."""
    partes = "; ".join(f"{p.get('dato', '')}: {p.get('papel', '')}" for p in a.get("partes") or []
                       if isinstance(p, dict))
    puntos = "\n".join(f"- {p}" for p in a.get("puntos") or [] if isinstance(p, str))
    lineas = [("Documento", a.get("documento")), ("Partes", partes), ("Su cliente", a.get("cliente")),
              ("Materia", a.get("materia")), ("Hechos", a.get("hechos")),
              ("Qué pide o qué decidió", a.get("pide_o_decide")), ("En qué se apoya", a.get("fundamentos"))]
    if a.get("derogadas"):
        lineas.append(("Cita normas derogadas (ya no rigen)", "; ".join(a["derogadas"])))
    texto = "\n".join(f"**{k}:** {v}" for k, v in lineas if v)
    return texto + (f"\n**Puntos a favor de su cliente:**\n{puntos}" if puntos else "")
