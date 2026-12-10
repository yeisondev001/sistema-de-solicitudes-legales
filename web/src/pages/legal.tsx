import { useEffect } from 'react'
import { useTitulo } from '@/lib/titulo'
import { CabeceraPublica, PiePublico } from '@/components/publico'
import { NOMBRE_APP } from '@/lib/tema'

/*
  Las páginas legales del pie (Polar las pide para aprobar la tienda). Polar es el vendedor de registro
  (merchant of record): cobra, factura, aplica los impuestos de venta y reembolsa; por eso aquí no va empresa,
  solo el nombre del servicio. Las debe revisar un abogado antes de cobrar.
*/

const CORREO = 'soportepapiniano@gmail.com'
const ACTUALIZADO = '20 de noviembre de 2026'

type Pagina = 'terminos' | 'privacidad' | 'reembolso' | 'contacto'

const PAGINAS: Record<Pagina, { titulo: string; cuerpo: React.ReactNode }> = {
  terminos: {
    titulo: 'Términos de servicio',
    cuerpo: (
      <>
        <p>
          Estos términos regulan el uso de {NOMBRE_APP}, un programa en línea para abogados de la República Dominicana.
          Al crear una cuenta o usar el servicio, usted los acepta.
        </p>
        <h2>1. Qué es el servicio</h2>
        <p>
          {NOMBRE_APP} es una herramienta de apoyo: busca en sentencias publicadas en el Boletín Judicial, en leyes y en
          los documentos que usted sube, y un asistente de inteligencia artificial resume lo encontrado con sus citas.{' '}
          <strong>No es asesoría legal ni sustituye el criterio del abogado.</strong> Las respuestas pueden tener errores:
          usted debe verificar cada cita en la fuente oficial antes de usarla.
        </p>
        <p>
          Las guías del blog y las calculadoras gratis son información general: un análisis de lo que dicen la ley y la
          jurisprudencia, no una opinión jurídica sobre un caso concreto.
        </p>
        <h2>2. Su cuenta</h2>
        <p>
          La cuenta es personal. Usted cuida su acceso y es responsable de lo que se haga con ella. Puede entrar con su
          cuenta de Google o con usuario y contraseña.
        </p>
        <h2>3. Prueba gratis, planes y pagos</h2>
        <p>
          La prueba gratis dura los días indicados en la página de planes. Cada plan, y también la prueba, tiene un
          máximo de consultas por día y de escritos por mes; la app le avisa cuando llega. Los planes pagos se cobran
          por adelantado, cada mes o cada año según elija, a través de Polar, que es el vendedor: procesa el
          pago, le envía el recibo y aplica los impuestos que correspondan. El plan Buffet es para hasta diez
          abogados. Puede cancelar cuando quiera: el acceso sigue hasta el final del período pagado.
        </p>
        <h2>4. Uso aceptable</h2>
        <p>
          No use el servicio para fines ilegales, para copiar o revender su contenido de forma masiva, ni para intentar
          entrar a cuentas o datos de otras personas. No escriba en las consultas datos personales de sus clientes que no
          sean necesarios.
        </p>
        <h2>5. Sus documentos</h2>
        <p>
          Los documentos que usted sube siguen siendo suyos. Solo usted los ve, y se usan únicamente para buscarlos
          cuando usted consulta. Puede quitarlos cuando quiera desde la Biblioteca.
        </p>
        <h2>6. Contenido de terceros</h2>
        <p>
          Las sentencias y leyes provienen de publicaciones oficiales. Algunas obras comentadas se citan con su autoría y
          bajo su propia licencia.
        </p>
        <h2>7. Responsabilidad</h2>
        <p>
          El servicio se ofrece tal como está. {NOMBRE_APP} no responde por decisiones tomadas solo con base en las
          respuestas del asistente, ni por interrupciones del servicio ajenas a su control.
        </p>
        <h2>8. Cambios y ley aplicable</h2>
        <p>
          Estos términos pueden cambiar; los cambios importantes se avisarán por correo o en la app. Se rigen por las leyes
          de la República Dominicana.
        </p>
      </>
    ),
  },
  privacidad: {
    titulo: 'Política de privacidad',
    cuerpo: (
      <>
        <p>
          En {NOMBRE_APP} tratamos sus datos personales conforme a la Ley 172-13 sobre protección integral de los datos
          personales de la República Dominicana. Aquí explicamos qué datos usamos y para qué.
        </p>
        <h2>Qué datos guardamos</h2>
        <ul>
          <li>Su nombre y correo (de su cuenta de Google o los que usted escribe al crear la cuenta).</li>
          <li>
            Por qué medio llegó cuando creó la cuenta (por ejemplo, Instagram o Google), para saber qué canales
            funcionan. Solo el nombre del medio.
          </li>
          <li>Sus conversaciones con el asistente, para que pueda volver a abrirlas.</li>
          <li>Los documentos que usted sube a su biblioteca.</li>
          <li>
            Sus expedientes y su agenda: el nombre del cliente, el asunto, el número, el tribunal, la contraparte, las
            fechas y las notas que usted escribe. Estos datos no se le envían a la inteligencia artificial.
          </li>
          <li>
            Si conecta su Google Calendar: el permiso que Google nos da para poner su agenda en el calendario
            «Papiniano» de su cuenta, y cuál es ese calendario (ver «Su agenda en su calendario»).
          </li>
          <li>Cuántas consultas hace por día (para el límite de su plan).</li>
          <li>Si aceptó recibir novedades y promociones por correo, y la fecha en que lo aceptó o lo quitó.</li>
          <li>Si aceptó las cookies de publicidad (Meta), y la fecha en que lo aceptó o lo quitó.</li>
          <li>Los datos del pago los guarda Polar; nosotros no vemos su tarjeta.</li>
        </ul>
        <h2>Para qué los usamos</h2>
        <p>
          Para darle el servicio: entrar a su cuenta, responder sus consultas, guardar su trabajo y cobrar su plan. No
          vendemos sus datos ni los compartimos con otros para publicidad.
        </p>
        <h2>Novedades y promociones</h2>
        <p>
          Solo si usted lo acepta (la casilla al entrar o «Recibir promociones» en su cuenta), le enviamos a su correo
          novedades y promociones de {NOMBRE_APP}. Puede dejar de recibirlas cuando quiera: desde su cuenta, con el enlace
          «darse de baja» que trae cada correo o escribiendo a {CORREO}. Para enviarlas usamos un servicio de correo que
          solo recibe su nombre y su correo.
        </p>
        <h2>Con quién se comparten</h2>
        <p>
          Para funcionar, el servicio usa proveedores que procesan datos por cuenta nuestra: el servidor y la base de datos
          (en Estados Unidos), Cloudflare para proteger la página contra ataques y contar las visitas a las páginas públicas
          (sin cookies y sin datos de quién visita), Sentry para avisarnos cuando algo falla (solo el error y la pantalla
          donde ocurrió, nunca lo que usted escribe o sube), Microsoft Clarity en las páginas públicas si usted lo
          acepta (ver «Cookies»), Meta (el Pixel de Instagram y Facebook) si usted lo acepta, para medir qué anuncios traen cuentas y pagos (ver «Cookies»), los servicios de inteligencia artificial que leen la consulta y las fuentes encontradas para
          redactar la respuesta, Google para la entrada con su cuenta (y, si usted lo conecta, para poner su agenda en su
          Google Calendar) y Polar para los pagos. Por eso le pedimos
          no escribir en las consultas datos personales de sus clientes.
        </p>
        <h2>Si trabaja en una oficina (plan Buffet)</h2>
        <p>
          El dueño de la oficina ve su nombre, su correo, cuándo usó {NOMBRE_APP} por última vez y cuántas consultas hizo
          en el mes. Nunca ve lo que usted pregunta, sus conversaciones, sus documentos ni sus escritos. Los modelos que
          usted decida compartir los ven los abogados de su oficina. Los expedientes y la agenda son de la oficina: los
          ven y los cambian todos sus abogados. Si sale de la oficina, todo lo suyo sigue en su cuenta, y los expedientes
          y la agenda se quedan en la oficina.
        </p>
        <h2>Su agenda en su calendario</h2>
        <p>
          Solo si usted lo pide desde la Agenda, sus fechas aparecen en el calendario de su celular o su computadora. Allá
          se ve lo que usted anotó en cada fecha: el título, el día y la hora, el lugar, el cliente y el asunto del
          expediente, las notas y, en una oficina, quién la lleva.
        </p>
        <p>
          <b>Con el enlace</b> (iPhone, Outlook u otro calendario): su calendario lee la agenda desde un enlace secreto
          suyo. Quien tenga ese enlace ve su agenda: no lo comparta. Si lo compartió por error, en la Agenda puede
          cambiarlo y el anterior deja de funcionar.
        </p>
        <p>
          <b>Con Google Calendar:</b> al conectarlo, Google le pide permiso para que {NOMBRE_APP} cree en su cuenta un
          calendario aparte, llamado «Papiniano», y ponga, cambie y borre las fechas de su agenda solo en ese calendario.
          Es el único permiso que pedimos: {NOMBRE_APP} no ve, no lee y no cambia sus otros calendarios ni sus otras
          citas. Guardamos el permiso que Google nos da y cuál es ese calendario, solo para mantener al día sus fechas
          allá. Eso no se usa para nada más: no se vende, no se comparte, no se usa para publicidad ni para entrenar
          inteligencia artificial. Puede desconectarlo cuando quiera desde la Agenda («Desconectar»): se borra el
          calendario «Papiniano» de su Google y el permiso; sus fechas siguen en {NOMBRE_APP}. También puede quitar el
          permiso desde su cuenta de Google, en «Seguridad» → «Conexiones con apps y servicios de terceros».
        </p>
        <p>
          El uso que hace {NOMBRE_APP} de la información que recibe de las API de Google, y su transferencia a cualquier
          otra aplicación, cumple la{' '}
          <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">
            Política de Datos del Usuario de los Servicios de API de Google
          </a>
          , incluidos los requisitos de Uso Limitado.
        </p>
        <h2>Cookies</h2>
        <p>
          Dentro de la app usamos una sola cookie, la que mantiene abierta su sesión. En las páginas públicas (la portada,
          las calculadoras, el blog y la entrada), y solo si usted lo acepta en el aviso, usamos Microsoft Clarity para
          ver de forma anónima cómo se navegan (clics y desplazamiento) y mejorarlas. Clarity pone sus propias cookies y
          tapa lo que usted escribe. No se usa cuando usted tiene la sesión abierta. También, solo si usted lo acepta,
          usamos el Pixel de Meta (Instagram y Facebook) para saber qué anuncios traen cuentas y pagos: manda a Meta las páginas
          públicas que visita y cuándo crea su cuenta o paga. Guardamos en su cuenta si aceptó estas cookies de
          publicidad y la fecha. Si las aceptó, cuando usted paga compartimos con Meta su correo cifrado (SHA-256), el
          número de su cuenta también cifrado y el valor del pago, solo para medir anuncios. Si no las aceptó, no se
          manda nada de su pago. Nunca mandamos sus consultas, casos, expedientes ni escritos. Puede cambiar su respuesta
          cuando quiera en «Preferencias de cookies», al pie de la página, o en «Cookies de publicidad» en el menú de su
          cuenta.
        </p>
        <h2>Sus derechos</h2>
        <p>
          Puede pedir ver, corregir o borrar sus datos, o cerrar su cuenta, escribiendo a {CORREO}. Las conversaciones y
          documentos los puede borrar usted mismo desde la app.
        </p>
      </>
    ),
  },
  reembolso: {
    titulo: 'Política de reembolso',
    cuerpo: (
      <>
        <p>
          Antes de pagar, puede usar {NOMBRE_APP} gratis durante la prueba, sin tarjeta, para ver si le sirve.
        </p>
        <h2>Cancelar</h2>
        <p>
          Puede cancelar su plan cuando quiera desde su cuenta. No se cobra el mes siguiente y conserva el acceso hasta el
          final del período que ya pagó.
        </p>
        <h2>Reembolsos</h2>
        <p>
          Si el servicio no le funcionó como esperaba, puede pedir el reembolso de su primer pago dentro de los 7 días
          siguientes, escribiendo a {CORREO}. Los pagos de meses siguientes no se reembolsan, salvo que el servicio haya
          estado sin funcionar por causa nuestra.
        </p>
        <p>Los reembolsos los procesa Polar al mismo medio de pago, en el plazo que indique su banco.</p>
      </>
    ),
  },
  contacto: {
    titulo: 'Contacto',
    cuerpo: (
      <>
        <p>¿Preguntas, el plan Buffet para varios abogados, o algo que no funciona? Escríbanos:</p>
        <p>
          Correo: <a href={`mailto:${CORREO}`}>{CORREO}</a>
        </p>
        <p>Respondemos en días laborables.</p>
      </>
    ),
  },
}

/** Una página legal pública, con la cabecera y el pie de la recepción */
export default function Legal({ pagina }: { pagina: Pagina }) {
  const { titulo, cuerpo } = PAGINAS[pagina]
  useTitulo(`${titulo} · ${NOMBRE_APP}`)
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [titulo])

  return (
    <div className="min-h-dvh bg-background text-ink">
      <CabeceraPublica />
      <main className="mx-auto max-w-[760px] px-5 py-10 md:py-14">
        <h1 className="mb-2 font-heading text-[2.2rem] leading-tight font-medium">{titulo}</h1>
        {pagina !== 'contacto' && <p className="mb-8 text-[0.9rem] text-ink-soft">Última actualización: {ACTUALIZADO}</p>}
        <div className="lectura max-w-none [&_h2]:mt-8 [&_h2]:font-heading [&_h2]:text-[1.3rem]">{cuerpo}</div>
      </main>
      <PiePublico />
    </div>
  )
}
