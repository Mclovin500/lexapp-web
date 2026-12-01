import { USAR_MOCKS } from './mocks'

/**
 * Despierta el backend al abrir la web: el plan gratuito de Render se apaga sin uso y tarda
 * cerca de un minuto en responder. Si falla, cada pantalla muestra su propio error.
 */
export function despertarServidor(): void {
  if (import.meta.env.DEV && USAR_MOCKS) return
  void fetch(`${import.meta.env.VITE_API_URL}/salud`).catch(() => {})
}
