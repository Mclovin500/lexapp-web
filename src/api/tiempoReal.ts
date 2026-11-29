// Conexión en tiempo real con el backend (SignalR, `/api/hubs/lexapp`).
// Eventos que llegan: "MensajeNuevo", "MensajesLeidos", "Escribiendo" y "NotificacionNueva".
// Los mensajes se siguen enviando por la API REST; el hub solo avisa para no tener que recargar.
// Si la conexión se cae, la app sigue funcionando con la consulta periódica de respaldo.
import { HubConnection, HubConnectionBuilder, HubConnectionState, LogLevel } from '@microsoft/signalr'
import { leerToken } from './token'

export type EstadoTiempoReal = 'desconectado' | 'conectando' | 'conectado'

const REINTENTO_MS = 5000

let conexion: HubConnection | null = null
let estado: EstadoTiempoReal = 'desconectado'
let reintento: number | null = null
const oyentes = new Set<() => void>()

function fijarEstado(nuevo: EstadoTiempoReal) {
  estado = nuevo
  for (const oyente of oyentes) oyente()
}

export function estadoTiempoReal(): EstadoTiempoReal {
  return estado
}

/** Para `useSyncExternalStore`. */
export function suscribirEstadoTiempoReal(oyente: () => void): () => void {
  oyentes.add(oyente)
  return () => oyentes.delete(oyente)
}

export function obtenerConexion(): HubConnection {
  if (!conexion) {
    conexion = new HubConnectionBuilder()
      .withUrl(`${import.meta.env.VITE_API_URL}/hubs/lexapp`, {
        // Se lee en cada (re)conexión, así usa siempre el token vigente.
        accessTokenFactory: () => leerToken() ?? '',
      })
      .withAutomaticReconnect()
      .configureLogging(LogLevel.Warning)
      .build()
    conexion.onreconnecting(() => fijarEstado('conectando'))
    conexion.onreconnected(() => fijarEstado('conectado'))
    conexion.onclose(() => {
      fijarEstado('desconectado')
      programarReintento()
    })
  }
  return conexion
}

function programarReintento() {
  if (reintento !== null || !leerToken()) return
  reintento = window.setTimeout(() => {
    reintento = null
    void iniciarTiempoReal()
  }, REINTENTO_MS)
}

/** Conecta si hay sesión. Si falla (backend apagado, sin red), reintenta cada 5 s. */
export async function iniciarTiempoReal(): Promise<void> {
  const c = obtenerConexion()
  if (c.state !== HubConnectionState.Disconnected || !leerToken()) return
  fijarEstado('conectando')
  try {
    await c.start()
    fijarEstado('conectado')
  } catch {
    fijarEstado('desconectado')
    programarReintento()
  }
}

/** Al cerrar sesión: corta la conexión y cancela los reintentos. */
export async function detenerTiempoReal(): Promise<void> {
  if (reintento !== null) {
    window.clearTimeout(reintento)
    reintento = null
  }
  const c = conexion
  conexion = null
  if (c) await c.stop().catch(() => {})
  fijarEstado('desconectado')
}

/** Avisa al otro participante del caso que estoy escribiendo (no hace nada sin conexión). */
export function enviarEscribiendo(idCaso: string): void {
  const c = conexion
  if (c?.state === HubConnectionState.Connected && /^\d+$/.test(idCaso)) {
    void c.invoke('Escribiendo', Number(idCaso)).catch(() => {})
  }
}
