// G1A: conexión con el proveedor de video. El backend entrega una sala de Jitsi
// (`POST /casos/{id}/citas/{idCita}/sala`), la misma que abre el cliente desde la app móvil.
//
// Jitsi se abre en otra pestaña en lugar de incrustarlo: meet.jit.si corta a los 5 minutos
// las llamadas incrustadas en otros sitios. Esta pantalla queda como panel de la reunión
// (cronómetro, resumen y "Finalizar").
import { ErrorApi } from '@/api/errores'
import { USAR_MOCKS } from '@/api/mocks'
import type { AccesoSala } from '../types/agenda.types'

/** Estados de G1A que dependen de la conexión (los demás los maneja la pantalla). */
export type EstadoConexion = 'esperando_cliente' | 'conectando' | 'activa' | 'interrumpida'

export interface ConexionVideollamada {
  desconectar: () => void
  /** Solo en datos de prueba: simula que se cae la red. */
  simularCorte?: () => void
  /** URL de la sala externa (Jitsi), para volver a abrirla si se cerró la pestaña. */
  urlSala?: string
}

/** Abre la sala de Jitsi en otra pestaña. Devuelve false si el navegador bloqueó la ventana. */
export function abrirSalaJitsi(url: string): boolean {
  const ventana = window.open(url, '_blank', 'noopener,noreferrer')
  return ventana !== null
}

export async function conectarVideollamada(acceso: AccesoSala, onEstado: (estado: EstadoConexion) => void): Promise<ConexionVideollamada> {
  if (import.meta.env.DEV && USAR_MOCKS) {
    const { conectarVideollamadaMock } = await import('./videollamada.mock')
    return conectarVideollamadaMock(acceso, onEstado)
  }

  if (acceso.proveedor === 'jitsi' && /^https:\/\//i.test(acceso.sala)) {
    onEstado('conectando')
    abrirSalaJitsi(acceso.sala)
    // Si el navegador bloqueó la pestaña, la pantalla muestra el botón para abrirla.
    onEstado('activa')
    return { desconectar: () => {}, urlSala: acceso.sala }
  }

  throw new ErrorApi('desconocido')
}
