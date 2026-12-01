import { useEffect, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  estadoTiempoReal,
  iniciarTiempoReal,
  obtenerConexion,
  suscribirEstadoTiempoReal,
  type EstadoTiempoReal,
} from '@/api/tiempoReal'
import { CLAVE_CUENTA, CLAVES_AFECTADAS_POR_AVISOS } from '@/features/dashboard/hooks/useCuentaAbogado'

// ---------------- "Escribiendo…" por conversación ----------------

/** Cuánto dura el aviso si no llega otro (el otro lado lo reenvía cada pocos segundos). */
const DURACION_ESCRIBIENDO_MS = 4000

const escribiendo = new Map<string, { nombre: string; hasta: number }>()
const oyentesEscribiendo = new Set<() => void>()

function avisarEscribiendo() {
  for (const oyente of oyentesEscribiendo) oyente()
}

function marcarEscribiendo(idCaso: string, nombre: string | null) {
  if (nombre === null) escribiendo.delete(idCaso)
  else {
    escribiendo.set(idCaso, { nombre, hasta: Date.now() + DURACION_ESCRIBIENDO_MS })
    window.setTimeout(avisarEscribiendo, DURACION_ESCRIBIENDO_MS + 50)
  }
  avisarEscribiendo()
}

/** Nombre de quien escribe en la conversación (id del caso), o null. */
export function useEscribiendo(idCaso: string): string | null {
  return useSyncExternalStore(
    (oyente) => {
      oyentesEscribiendo.add(oyente)
      return () => oyentesEscribiendo.delete(oyente)
    },
    () => {
      const actual = escribiendo.get(idCaso)
      return actual && actual.hasta > Date.now() ? actual.nombre : null
    },
  )
}

/** 'conectado' | 'conectando' | 'desconectado' (para ajustar la consulta de respaldo). */
export function useEstadoTiempoReal(): EstadoTiempoReal {
  return useSyncExternalStore(suscribirEstadoTiempoReal, estadoTiempoReal)
}

// ---------------- Conexión y eventos ----------------

const CLAVE_CHAT = ['conversaciones'] as const

/**
 * Se monta una vez en `AppLayout`: conecta con el hub y, cuando llega un evento,
 * vuelve a consultar solo lo que cambió (chat, campana, listados).
 */
export function useTiempoReal(): void {
  const queryClient = useQueryClient()

  useEffect(() => {
    const conexion = obtenerConexion()

    const alMensajeNuevo = (mensaje: { idCaso: number }) => {
      marcarEscribiendo(String(mensaje.idCaso), null)
      void queryClient.invalidateQueries({ queryKey: CLAVE_CHAT })
      void queryClient.invalidateQueries({ queryKey: CLAVE_CUENTA })
    }
    const alMensajesLeidos = () => {
      void queryClient.invalidateQueries({ queryKey: CLAVE_CHAT })
    }
    const alEscribiendo = (evento: { idCaso: number; nombre: string }) => {
      marcarEscribiendo(String(evento.idCaso), evento.nombre)
    }
    const alNotificacion = () => {
      void queryClient.invalidateQueries({ queryKey: CLAVE_CUENTA })
      for (const clave of CLAVES_AFECTADAS_POR_AVISOS) {
        void queryClient.invalidateQueries({ queryKey: clave })
      }
    }

    conexion.on('MensajeNuevo', alMensajeNuevo)
    conexion.on('MensajesLeidos', alMensajesLeidos)
    conexion.on('Escribiendo', alEscribiendo)
    conexion.on('NotificacionNueva', alNotificacion)

    // Los avisos que llegaron sin conexión se pierden: al reconectar se vuelve a consultar.
    let seHabiaConectado = estadoTiempoReal() === 'conectado'
    let anterior = estadoTiempoReal()
    const dejarDeEscuchar = suscribirEstadoTiempoReal(() => {
      const actual = estadoTiempoReal()
      if (actual === 'conectado' && anterior !== 'conectado') {
        if (seHabiaConectado) alNotificacion()
        seHabiaConectado = true
      }
      anterior = actual
    })
    void iniciarTiempoReal()

    return () => {
      dejarDeEscuchar()
      conexion.off('MensajeNuevo', alMensajeNuevo)
      conexion.off('MensajesLeidos', alMensajesLeidos)
      conexion.off('Escribiendo', alEscribiendo)
      conexion.off('NotificacionNueva', alNotificacion)
    }
  }, [queryClient])
}
