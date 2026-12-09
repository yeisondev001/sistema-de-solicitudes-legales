"""Revisiones de jurisprudencia/ia.py contra citas inventadas y hechos de la pregunta atribuidos a una fuente.

Los casos 48, 49 y 51 son respuestas reales de Papiniano (diciembre 2026), con el texto real de la fuente
que citaban (recortado). Correr desde la raíz del repo:  python -m unittest discover -s tests
"""

import json
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from jurisprudencia import ia  # noqa: E402

RELLENO = [  # fuentes [1] a [4] que no tienen que ver con la cita
    "Artículo 330.- Agresión sexual agravada. Se sanciona con prisión mayor de diez a veinte años.",
    "Artículo 331.- Violación sexual. Constituye violación todo acto de penetración sexual.",
    "Artículo 332.- Incesto. Se sanciona el incesto con prisión mayor.",
    "Artículo 333.- Circunstancias agravantes de la agresión sexual.",
]

# ── Conversación 48: frase entre comillas que el libro no dice ──
FUENTE_48 = ("Comentario: Código Penal (Ley 74-25), art. 134\n"
             "Artículo 134.- Agresión sexual. Constituye una agresión sexual toda acción sexual cometida con "
             "violencia, constreñimiento, amenaza, sorpresa, engaño o por cualquier otro medio que invalide o anule "
             "la voluntad de la persona. Párrafo I.-")
RESPUESTA_48 = ("El Comentario al artículo 134 del Código Penal (que incorpora la reforma del artículo 333) explica "
                "que la autoridad “puede derivar de una relación de confianza, de dependencia económica o de poder "
                "institucional, sin que sea necesario que cohabiten” [5].")

# ── Conversación 49: los hechos de la pregunta puestos en boca de la sentencia ──
PREGUNTA_49 = ("Haber Sido pareja sentimental de la madre de la víctima sin hogar sin crianza sin cuidado ni "
               "vigilancia. Que te llamen tío darle dinero para meriendas y helados haber durado 3 años con la "
               "madre de la víctima supuestamente ejercía mandatos y influencia")
FUENTE_49 = ("Boletín Judicial, octubre 2021, Segunda Sala, núm. 39, pág. 3757\n"
             "examen global y no detallado de los planteamientos realizados por el recurrente… el recurrente "
             "denunció ante la Corte de Apelación que el tribunal de juicio varió la calificación jurídica del art. "
             "331 … por los artículos 330 y 333 letra D … El tribunal de primera instancia en la sentencia impugnada "
             "establece, que por la autoridad que tenía el imputado sobre el menor se subsume la calificación 333-D, "
             "empero no establece a través de que prueba quedó demostrado dicha autoridad … el menor estaba bajo el "
             "cuidado de una chica, chica está pagada por la madre del menor, la cual no reside en este territorio")
RESPUESTA_49 = ("El caso de la Segunda Sala, núm. 39 del 29 de octubre de 2021, analizó la aplicación del artículo "
                "333 literal d)… considerando como “autoridad” a quien, sin ser familiar directo, ejercía mandatos e "
                "influencia sobre la víctima por su relación sentimental con la madre y la entrega de recursos "
                "(dinero para meriendas y helados) durante tres años [5].\n\n"
                "Según esa sentencia, el imputado actuaba ejerciendo “mandatos e influencia” sobre el menor [5].")

# ── Conversación 51: el artículo 26 citado con otras palabras ──
FUENTE_51 = ("Código Penal (Ley 74-25), art. 26\n"
             "Artículo 26.- Escalas y cuantías de la prisión mayor. Las escalas y cuantías de la pena de prisión "
             "mayor son las siguientes: 1) Prisión de treinta a cuarenta años; 2) Prisión de veinte a treinta años; "
             "3) Prisión de diez a veinte años; 4) Prisión de cinco a diez años.")
RESPUESTA_51 = ("**Lo que dice la ley:** El artículo 26 dispone: “Escalas y cuantías de la prisión mayor son: "
                "1) Prisión de treinta a cuarenta años; …” [1].")


class CitasTextuales(unittest.TestCase):

    def test_48_frase_inventada_pierde_las_comillas_y_se_avisa(self):
        texto, avisos = ia.revisar_citas(RESPUESTA_48, RELLENO + [FUENTE_48], "¿Qué es autoridad en el 333?")
        self.assertNotIn("“", texto)
        self.assertNotIn("”", texto)
        self.assertIn("explica que la autoridad puede derivar de una relación de confianza", texto)
        self.assertEqual(len(avisos), 1)
        self.assertIn("⚠️ **Verifique esta cita:**", avisos[0])
        self.assertIn("la fuente [5]", avisos[0])

    def test_51_articulo_con_otras_palabras(self):
        texto, avisos = ia.revisar_citas(RESPUESTA_51, [FUENTE_51], "¿Cuáles son las escalas de la prisión mayor?")
        self.assertEqual(len(avisos), 1)
        self.assertIn("Verifique esta cita", avisos[0])
        self.assertIn("dispone: Escalas y cuantías", texto)

    def test_51_cita_textual_no_se_toca(self):
        bien = ("El artículo 26 dice que “las escalas y cuantías de la PENA de prision mayor son las siguientes: "
                "1) Prisión de treinta a cuarenta años; … 4) Prisión de cinco a diez años” [1].")
        texto, avisos = ia.revisar_citas(bien, [FUENTE_51], "")
        self.assertEqual(avisos, [])
        self.assertEqual(texto, bien)

    def test_cita_con_comillas_latinas_y_saltos(self):
        bien = "La norma sanciona «toda acción sexual cometida con violencia,\nconstreñimiento, amenaza» [1]."
        self.assertEqual(ia.revisar_citas(bien, [FUENTE_48], "")[1], [])

    def test_vale_si_esta_en_cualquiera_de_las_fuentes_de_la_oracion(self):
        texto = "Ambas exigen «prisión de diez a veinte años» [1][2]."
        self.assertEqual(ia.revisar_citas(texto, [FUENTE_48, FUENTE_51], "")[1], [])

    def test_sin_cita_en_la_oracion_se_usa_la_de_la_linea(self):
        texto = "El libro explica que “basta la dependencia económica de la víctima”. Así lo dice el comentario [1]."
        self.assertEqual(len(ia.revisar_citas(texto, [FUENTE_48], "")[1]), 1)

    def test_comillas_sin_ninguna_fuente_citada_no_se_revisan(self):
        texto = "Usted pregunta por la “autoridad de hecho” del padrastro."
        self.assertEqual(ia.revisar_citas(texto, [FUENTE_48], "")[1], [])

    def test_una_sola_palabra_entre_comillas_es_un_termino(self):
        texto = "La Sala llamó “autoritarismo” a esa conducta [1]."
        self.assertEqual(ia.revisar_citas(texto, [FUENTE_49], "")[1], [])

    def test_no_corta_oraciones_en_abreviaturas(self):
        texto = "La sentencia núm. 39 sobre el art. 331 dice “frase que no está” [1]."
        self.assertEqual(len(ia._oraciones(texto)), 1)


class HechosDeLaPregunta(unittest.TestCase):

    def test_49_helados_y_meriendas_no_son_de_la_sentencia(self):
        texto, avisos = ia.revisar_citas(RESPUESTA_49, RELLENO + [FUENTE_49], PREGUNTA_49)
        hechos = [a for a in avisos if a.startswith("> ⚠️ **Verifique:**")]
        self.assertEqual(len(hechos), 1)
        for palabra in ("«helados»", "«meriendas»", "«dinero»", "«sentimental»", "la fuente [5]"):
            self.assertIn(palabra, hechos[0])
        # «autoridad» sí está en la sentencia, y «víctima» es una palabra de cualquier consulta
        self.assertNotIn("«autoridad»", hechos[0])
        self.assertNotIn("«víctima»", hechos[0])
        # «mandatos e influencia» ya sale en el aviso de la cita: no se repite
        self.assertNotIn("«mandatos»", hechos[0])

    def test_49_sin_la_cita_las_palabras_van_en_el_aviso(self):
        sola = RESPUESTA_49.split("\n\n")[0]
        avisos = ia.revisar_citas(sola, RELLENO + [FUENTE_49], PREGUNTA_49)[1]
        self.assertEqual(len(avisos), 1)
        for palabra in ("«mandatos»", "«influencia»", "«meriendas»", "«helados»"):
            self.assertIn(palabra, avisos[0])

    def test_49_cita_tomada_de_la_pregunta(self):
        texto, avisos = ia.revisar_citas(RESPUESTA_49, RELLENO + [FUENTE_49], PREGUNTA_49)
        self.assertTrue(any("Verifique esta cita" in a and "mandatos e influencia" in a for a in avisos))
        self.assertIn("ejerciendo mandatos e influencia sobre el menor", texto)
        # «autoridad» (una palabra) se queda con sus comillas
        self.assertIn("“autoridad”", texto)

    def test_aplicarlo_a_su_caso_no_es_atribuirlo(self):
        texto = "En su caso, darle dinero para meriendas y helados podría encajar en la autoridad que describe [5]."
        self.assertEqual(ia.revisar_citas(texto, RELLENO + [FUENTE_49], PREGUNTA_49)[1], [])

    def test_decir_que_la_fuente_no_lo_trata(self):
        texto = "La sentencia [5] no menciona dinero, meriendas ni helados."
        self.assertEqual(ia.revisar_citas(texto, RELLENO + [FUENTE_49], PREGUNTA_49)[1], [])

    def test_palabras_que_si_estan_en_la_fuente(self):
        texto = "La Corte valoró que el menor estaba bajo el cuidado de una chica pagada por la madre [5]."
        pregunta = "El menor estaba al cuidado de una chica que pagaba la madre"
        self.assertEqual(ia.revisar_citas(texto, RELLENO + [FUENTE_49], pregunta)[1], [])


class EnLaRespuestaYElEscrito(unittest.TestCase):

    def fuentes(self, *textos):
        return [{"ref": t.split("\n")[0], "texto": t.split("\n", 1)[-1]} for t in textos]

    def test_responder_49(self):
        with mock.patch.object(ia, "_chat_en_cadena", return_value=RESPUESTA_49):
            r = ia.responder(PREGUNTA_49, self.fuentes(*RELLENO, FUENTE_49), lambda f: f["ref"])
        self.assertIn("> ⚠️ **Verifique:**", r["texto"])
        self.assertIn("«helados»", r["texto"])
        self.assertIn("Verifique esta cita", r["texto"])
        self.assertEqual(r["citadas"], [5])

    def test_responder_cuenta_los_mensajes_anteriores_del_abogado(self):
        historial = [{"rol": "usuario", "texto": PREGUNTA_49},
                     {"rol": "papiniano", "texto": "Le explico el artículo 333."}]
        with mock.patch.object(ia, "_chat_en_cadena", return_value=RESPUESTA_49.split("\n\n")[0]):
            r = ia.responder("¿Y qué dijo esa sentencia?", self.fuentes(*RELLENO, FUENTE_49), lambda f: f["ref"],
                             historial)
        self.assertIn("«meriendas»", r["texto"])

    def test_responder_48(self):
        with mock.patch.object(ia, "_chat_en_cadena", return_value=RESPUESTA_48):
            r = ia.responder("¿Qué es autoridad?", self.fuentes(*RELLENO, FUENTE_48), lambda f: f["ref"])
        self.assertIn("⚠️ **Verifique esta cita:**", r["texto"])
        self.assertNotIn("“puede derivar", r["texto"])

    def test_escribir_revisa_el_mensaje_y_las_citas_del_escrito(self):
        datos = {"mensaje": "Listo. Me apoyé en la sentencia [1], que trató la entrega de dinero para meriendas y "
                            "helados.",
                 "escrito": "ESCRITO DE DEFENSA\n\nATENDIDO: A que la Suprema Corte ha juzgado que «la autoridad "
                            "puede derivar de una relación de confianza sin que sea necesario que cohabiten»;\n\n"
                            "ATENDIDO: A que el tribunal de primera instancia «no establece a través de que prueba "
                            "quedó demostrado dicha autoridad»;\n\nY haréis justicia."}
        with mock.patch.object(ia, "_chat_en_cadena", return_value=json.dumps(datos, ensure_ascii=False)):
            r = ia.escribir("Redácteme un escrito de defensa. " + PREGUNTA_49, "", self.fuentes(FUENTE_49),
                            lambda f: f["ref"])
        self.assertIn("«helados»", r["mensaje"])
        self.assertIn("Verifique esta cita del escrito", r["mensaje"])
        self.assertIn("sin que sea necesario que cohabiten", r["mensaje"])
        self.assertNotIn("quedó demostrado dicha autoridad", r["mensaje"])   # esa sí está en la sentencia
        self.assertIn("«la autoridad puede derivar", r["escrito"])           # el escrito no se toca

    def test_reglas_en_las_instrucciones(self):
        for sistema in (ia._SISTEMA, ia._SISTEMA_ESCRITO):
            self.assertIn("alegó una parte", sistema)
            self.assertIn("tal cual", sistema) if sistema is ia._SISTEMA_ESCRITO else None
        self.assertIn("Nunca le atribuyas a una fuente los hechos", ia._SISTEMA)
        self.assertIn("palabras exactas de la fuente", ia._SISTEMA)


if __name__ == "__main__":
    unittest.main()
