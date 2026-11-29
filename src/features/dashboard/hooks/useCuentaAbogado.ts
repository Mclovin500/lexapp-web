import { useEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ErrorApi } from '@/api/errores'
import { obtenerCuenta } from '../services/cuenta.service'
import type { CuentaAbogado } from '../types/cuenta.types'

export const CLAVE_CUENTA = ['abogado', 'cuenta'] as const

/** Cada cuánto se revisan avisos nuevos (cambios hechos por el cliente desde la app móvil). */
const INTERVALO_AVISOS_MS = 30_000

/**
 * Listados que el cliente puede cambiar desde la app móvil (rechazar o aceptar
 * propuestas, enviar solicitudes, pagar, agendar, escribir). Se vuelven a consultar
 * cuando llega un aviso nuevo, sin esperar los 5 minutos de caché.
 */
export const CLAVES_AFECTADAS_POR_AVISOS = [
  ['propuestas'],
  ['solicitudes'],
  ['expedientes'], // incluye documentos del expediente
  ['clientes'],
  ['honorarios'],
  ['reuniones'],
  ['conversaciones'],
  ['dashboard', 'resumen'],
  ['notificaciones'],
] as const

/** Datos del Header y contadores del Sidebar. Se invalida al leer notificaciones o rechazar solicitudes. */
export function useCuentaAbogado() {
  const queryClient = useQueryClient()
  const consulta = useQuery<CuentaAbogado, ErrorApi>({
    queryKey: CLAVE_CUENTA,
    queryFn: obtenerCuenta,
    staleTime: 30_000,
    refetchInterval: INTERVALO_AVISOS_MS,
    retry: false,
  })

  // Si subió el número de avisos sin leer, algo cambió del lado del cliente.
  const avisosPrevios = useRef<number | null>(null)
  const avisos = consulta.data?.contadores.notificacionesSinLeer
  useEffect(() => {
    if (avisos === undefined) return
    const previos = avisosPrevios.current
    avisosPrevios.current = avisos
    if (previos === null || avisos <= previos) return
    for (const clave of CLAVES_AFECTADAS_POR_AVISOS) {
      void queryClient.invalidateQueries({ queryKey: clave })
    }
  }, [avisos, queryClient])

  return consulta
}
