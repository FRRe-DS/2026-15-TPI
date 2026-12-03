// Capa de demo: dibuja en el mapa de M4 las posiciones que M4 recibió de M3.
// Es de solo lectura (no envía heartbeats) y se agrega al compilar la imagen.
import { useEffect, useRef, useState } from 'react'
import { divIcon } from 'leaflet'
import { Marker, Polyline, Tooltip, useMap } from 'react-leaflet'

const CONDUCTOR_DEMO = 'a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001'
const INTERVALO_MS = 2000
const PUNTOS_ESTELA = 60

interface Posicion {
  id: string
  lat: number
  lon: number
  estado: string
}

const COLOR: Record<string, string> = {
  Disponible: '#15803d',
  Ocupado: '#b91c1c',
}

function icono(estado: string, principal: boolean) {
  const lado = principal ? 22 : 14
  const color = COLOR[estado] ?? '#6b7280'
  return divIcon({
    className: '',
    html: `<div style="width:${lado}px;height:${lado}px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 0 0 2px ${color}"></div>`,
    iconSize: [lado, lado],
    iconAnchor: [lado / 2, lado / 2],
  })
}

export function ConductorEnVivo() {
  const mapa = useMap()
  const [posiciones, setPosiciones] = useState<Posicion[]>([])
  const [estela, setEstela] = useState<[number, number][]>([])
  const centrado = useRef(false)

  useEffect(() => {
    let activo = true
    async function consultar() {
      try {
        const respuesta = await fetch('/demo/posiciones', { cache: 'no-store' })
        if (!respuesta.ok || !activo) return
        const datos = (await respuesta.json()) as Posicion[]
        if (!activo) return
        setPosiciones(datos)
        const demo = datos.find((p) => p.id === CONDUCTOR_DEMO)
        if (!demo) return
        const punto: [number, number] = [demo.lat, demo.lon]
        setEstela((previa) => [...previa, punto].slice(-PUNTOS_ESTELA))
        if (!centrado.current || !mapa.getBounds().pad(-0.15).contains(punto)) {
          centrado.current = true
          mapa.panTo(punto)
        }
      } catch {
        // M4 o el lector no responden: se reintenta en el próximo ciclo.
      }
    }
    void consultar()
    const reloj = window.setInterval(() => void consultar(), INTERVALO_MS)
    return () => {
      activo = false
      window.clearInterval(reloj)
    }
  }, [mapa])

  return (
    <>
      <Polyline positions={estela} pathOptions={{ color: '#1d4ed8', weight: 3, opacity: 0.6 }} />
      {posiciones.map((p) => {
        const principal = p.id === CONDUCTOR_DEMO
        return (
          <Marker key={p.id} position={[p.lat, p.lon]} icon={icono(p.estado, principal)}>
            <Tooltip direction="top" offset={[0, -12]} permanent={principal}>
              {principal ? 'conductor.m3 (desde M3)' : `Conductor …${p.id.slice(-4)}`} · {p.estado}
            </Tooltip>
          </Marker>
        )
      })}
    </>
  )
}
