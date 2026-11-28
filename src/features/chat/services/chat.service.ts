// H1: chat sobre `/api/casos/{id}/mensajes` (CasosController). Cada caso es una conversación:
// el id de la conversación es el id del caso. Los adjuntos se suben con
// `POST /casos/{id}/mensajes/adjunto` y se abren con un enlace firmado. Aún no hay
// conversaciones sin caso.
import { api } from '@/api/cliente'
import { ENDPOINTS } from '@/api/endpoints'
import { aErrorApi, ErrorApi } from '@/api/errores'
import { USAR_MOCKS } from '@/api/mocks'
import {
  folioExpediente,
  listarCasosApi,
  listarMensajesApi,
  normalizarTexto,
  obtenerIdUsuarioActual,
  type CasoResumenApi,
  type MensajeChatApi,
} from '@/features/expedientes/services/casos.api'
import type {
  ConversacionResumen,
  FiltroConversaciones,
  Mensaje,
  PeticionAbrirConversacion,
  PeticionMensaje,
  RespuestaConversaciones,
  RespuestaMensajes,
} from '../types/chat.types'

/** Tipo MIME aproximado por la extensión (el backend solo acepta PDF, JPG y PNG). */
function tipoDeArchivo(nombre: string | null): string {
  const extension = nombre?.split('.').pop()?.toLowerCase() ?? ''
  if (extension === 'pdf') return 'application/pdf'
  if (extension === 'png') return 'image/png'
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg'
  return 'application/octet-stream'
}

function aMensaje(m: MensajeChatApi, idUsuario: number): Mensaje {
  return {
    id: String(m.idMensaje),
    autor: m.idRemitente === idUsuario ? 'abogado' : 'cliente',
    texto: m.mensajeTexto,
    fecha: m.fechaHora,
    adjunto: m.archivoUrl ? { id: String(m.idMensaje), nombre: m.archivoNombre ?? 'Archivo', tipoArchivo: tipoDeArchivo(m.archivoNombre), tamanoBytes: 0 } : null,
    leido: m.leido,
  }
}

function aConversacion(caso: CasoResumenApi, mensajes: Mensaje[]): ConversacionResumen {
  const ultimo = mensajes.at(-1)
  return {
    id: String(caso.idCaso),
    cliente: { id: String(caso.idCliente), nombre: caso.nombreCliente, organizacion: null, enDirectorio: true },
    expediente: { id: String(caso.idCaso), folio: folioExpediente(caso.idCaso), asunto: caso.titulo },
    ultimoMensaje: ultimo ? { texto: ultimo.texto, fecha: ultimo.fecha, autor: ultimo.autor } : null,
    noLeidos: mensajes.filter((m) => m.autor === 'cliente' && !m.leido).length,
  }
}

async function mensajesDe(idCaso: string, idUsuario: number): Promise<Mensaje[]> {
  return (await listarMensajesApi(idCaso)).map((m) => aMensaje(m, idUsuario)).sort((a, b) => a.fecha.localeCompare(b.fecha))
}

export async function listarConversaciones(filtro: FiltroConversaciones, busqueda: string): Promise<RespuestaConversaciones> {
  if (import.meta.env.DEV && USAR_MOCKS) {
    const { listarConversacionesMock } = await import('./chat.mock')
    return listarConversacionesMock(filtro, busqueda)
  }

  const [casos, idUsuario] = await Promise.all([listarCasosApi(), obtenerIdUsuarioActual()])
  const conversaciones = await Promise.all(casos.map(async (caso) => aConversacion(caso, await mensajesDe(String(caso.idCaso), idUsuario))))

  const texto = normalizarTexto(busqueda.trim())
  const base = conversaciones
    .filter((c) => !texto || normalizarTexto(`${c.cliente.nombre} ${c.expediente?.folio ?? ''} ${c.expediente?.asunto ?? ''}`).includes(texto))
    .sort((a, b) => (b.ultimoMensaje?.fecha ?? '').localeCompare(a.ultimoMensaje?.fecha ?? ''))

  return {
    conversaciones: filtro === 'no_leidas' ? base.filter((c) => c.noLeidos > 0) : base,
    totales: { todas: base.length, no_leidas: base.filter((c) => c.noLeidos > 0).length },
  }
}

/** Busca el caso del cliente (el indicado o el más reciente). Sin caso no hay chat todavía. */
export async function abrirConversacion(peticion: PeticionAbrirConversacion): Promise<{ id: string }> {
  if (import.meta.env.DEV && USAR_MOCKS) {
    const { abrirConversacionMock } = await import('./chat.mock')
    return abrirConversacionMock(peticion)
  }

  const casos = (await listarCasosApi())
    .filter((c) => String(c.idCliente) === peticion.clienteId)
    .sort((a, b) => b.fechaCreacion.localeCompare(a.fechaCreacion))
  const caso = peticion.expedienteId ? casos.find((c) => String(c.idCaso) === peticion.expedienteId) : casos[0]
  if (!caso) throw new ErrorApi('no_encontrado', undefined, 'El chat se habilita cuando el cliente tiene un expediente contigo.')
  return { id: String(caso.idCaso) }
}

export async function obtenerMensajes(id: string): Promise<RespuestaMensajes> {
  if (import.meta.env.DEV && USAR_MOCKS) {
    const { obtenerMensajesMock } = await import('./chat.mock')
    return obtenerMensajesMock(id)
  }

  const [casos, idUsuario] = await Promise.all([listarCasosApi(), obtenerIdUsuarioActual()])
  const caso = casos.find((c) => String(c.idCaso) === id)
  if (!caso) throw new ErrorApi('no_encontrado')
  const mensajes = await mensajesDe(id, idUsuario)
  return { conversacion: aConversacion(caso, mensajes), mensajes }
}

/** `PATCH /casos/{id}/mensajes/marcar-leidos`: marca como leídos los mensajes recibidos en el caso. */
export async function marcarConversacionLeida(id: string): Promise<void> {
  if (import.meta.env.DEV && USAR_MOCKS) {
    const { marcarConversacionLeidaMock } = await import('./chat.mock')
    return marcarConversacionLeidaMock(id)
  }

  try {
    await api.patch(ENDPOINTS.casos.marcarMensajesLeidos(id))
  } catch (error: unknown) {
    throw aErrorApi(error)
  }
}

/** `POST /casos/{id}/mensajes` con `{ mensajeTexto }`; con archivo, `POST /casos/{id}/mensajes/adjunto` (multipart). */
export async function enviarMensaje(id: string, peticion: PeticionMensaje): Promise<Mensaje> {
  if (import.meta.env.DEV && USAR_MOCKS) {
    const { enviarMensajeMock } = await import('./chat.mock')
    return enviarMensajeMock(id, peticion)
  }

  try {
    const envio = peticion.archivo
      ? (() => {
          const datos = new FormData()
          datos.append('archivo', peticion.archivo)
          if (peticion.texto.trim()) datos.append('mensajeTexto', peticion.texto.trim())
          return api.post<MensajeChatApi>(ENDPOINTS.casos.adjuntoMensaje(id), datos)
        })()
      : api.post<MensajeChatApi>(ENDPOINTS.casos.mensajes(id), { mensajeTexto: peticion.texto, tipoMensaje: 'texto' })
    const [respuesta, idUsuario] = await Promise.all([envio, obtenerIdUsuarioActual()])
    return aMensaje(respuesta.data, idUsuario)
  } catch (error: unknown) {
    throw aErrorApi(error)
  }
}

/**
 * `GET /casos/{id}/mensajes/{idMensaje}/adjunto`: enlace firmado de 10 min. Se devuelve el de
 * descarga (Content-Disposition: attachment) para que el navegador baje el archivo sin salir del chat.
 */
export async function obtenerUrlAdjunto(id: string, adjuntoId: string): Promise<{ url: string; expiraEn: string }> {
  if (import.meta.env.DEV && USAR_MOCKS) {
    const { obtenerUrlAdjuntoMock } = await import('./chat.mock')
    return obtenerUrlAdjuntoMock(id, adjuntoId)
  }
  try {
    const { data } = await api.get<{ url: string; urlDescarga: string; expiraEn: string }>(
      ENDPOINTS.casos.urlAdjuntoMensaje(id, adjuntoId),
    )
    return { url: data.urlDescarga || data.url, expiraEn: data.expiraEn }
  } catch (error: unknown) {
    throw aErrorApi(error)
  }
}
