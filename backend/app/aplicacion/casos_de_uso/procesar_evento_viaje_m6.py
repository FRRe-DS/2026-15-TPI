"""Procesa eventos de viaje publicados por M6.

Idempotencia: se deduplica por eventId. El efecto y el registro del evento deben
persistirse en la misma transacci?n.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.aplicacion.puertos.reloj import Reloj
from app.aplicacion.puertos.unidad_de_trabajo import UnidadDeTrabajo
from app.dominio.aviso_m4 import aviso_de_estado_operativo, aviso_de_ubicacion
from app.dominio.conductor import EstadoConductor
from app.dominio.disponibilidad import aplicar_cambio_estado
from app.dominio.evento_viaje_m6 import EventoViajeM6, TipoEventoViajeM6


@dataclass(frozen=True)
class ResultadoEventoViajeM6:
    aplicado: bool
    duplicado: bool
    ignorado: bool


class ProcesarEventoViajeM6:
    def __init__(
        self,
        uow: UnidadDeTrabajo,
        reloj: Reloj,
        *,
        latitud_simulada: float | None = None,
        longitud_simulada: float | None = None,
    ) -> None:
        self._uow = uow
        self._reloj = reloj
        self._latitud_simulada = latitud_simulada
        self._longitud_simulada = longitud_simulada

    def ejecutar(self, evento: EventoViajeM6) -> ResultadoEventoViajeM6:
        with self._uow:
            if self._uow.eventos_m6.ya_procesado(evento.event_id):
                return ResultadoEventoViajeM6(aplicado=False, duplicado=True, ignorado=True)

            registrado = self._uow.eventos_m6.registrar(evento)
            if not registrado:
                self._uow.rollback()
                return ResultadoEventoViajeM6(aplicado=False, duplicado=True, ignorado=True)

            conductor = self._uow.bloquear_conductor(evento.driver_id)
            aplicado = False
            ignorado = True
            if conductor is not None:
                aplicado, ignorado = self._aplicar(conductor, evento)

            self._uow.commit()
            return ResultadoEventoViajeM6(aplicado=aplicado, duplicado=False, ignorado=ignorado)

    def _aplicar(self, conductor, evento: EventoViajeM6) -> tuple[bool, bool]:
        ahora = self._reloj.ahora()

        if evento.tipo is TipoEventoViajeM6.TRIP_CREATED:
            conductor.asignar_viaje_activo(evento.trip_id, evento.request_id)
            if (
                not conductor.tiene_ubicacion
                and self._latitud_simulada is not None
                and self._longitud_simulada is not None
            ):
                conductor.fijar_ubicacion(self._latitud_simulada, self._longitud_simulada, ahora)
                self._uow.avisos_m4.encolar(aviso_de_ubicacion(conductor))
            self._uow.conductores.guardar(conductor)
            return True, False

        if evento.tipo in {TipoEventoViajeM6.TRIP_COMPLETED, TipoEventoViajeM6.TRIP_CANCELLED}:
            if conductor.id_viaje_activo != evento.trip_id:
                return False, True

            conductor.limpiar_viaje_activo()
            conductor.borrar_destino()

            if conductor.estado is EstadoConductor.OCUPADO:
                vehiculo_activo = (
                    self._uow.vehiculos.obtener(conductor.id, conductor.id_vehiculo_activo)
                    if conductor.id_vehiculo_activo
                    else None
                )
                try:
                    cambio = aplicar_cambio_estado(
                        conductor,
                        vehiculo_activo,
                        estado=EstadoConductor.DISPONIBLE,
                        ahora=ahora,
                    )
                except Exception:
                    # Si no cumple requisitos para DISPONIBLE, lo dejamos CONECTADO.
                    conductor.estado = EstadoConductor.CONECTADO
                    conductor.fecha_ultimo_cambio_estado = ahora
                    cambio = True
                if cambio:
                    self._uow.avisos_m4.encolar(aviso_de_estado_operativo(conductor, ahora))

            self._uow.conductores.guardar(conductor)
            return True, False

        return False, True
