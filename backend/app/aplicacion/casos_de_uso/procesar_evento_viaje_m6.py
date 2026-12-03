"""Procesa eventos de viaje publicados por M6.

Idempotencia: se deduplica por eventId. El efecto y el registro del evento deben
persistirse en la misma transacci?n.
"""

from __future__ import annotations

from dataclasses import dataclass

from app.aplicacion.puertos.reloj import Reloj
from app.aplicacion.puertos.unidad_de_trabajo import UnidadDeTrabajo
from app.dominio.aviso_m4 import aviso_de_estado_operativo, aviso_de_ubicacion
from app.dominio.disponibilidad import liberar_tras_viaje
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
        avisar_a_m4: bool = False,
    ) -> None:
        self._uow = uow
        self._reloj = reloj
        self._latitud_simulada = latitud_simulada
        self._longitud_simulada = longitud_simulada
        self._avisar_a_m4 = avisar_a_m4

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
                if self._avisar_a_m4:
                    self._uow.avisos_m4.encolar(aviso_de_ubicacion(conductor))
            self._uow.conductores.guardar(conductor)
            return True, False

        if evento.tipo in {TipoEventoViajeM6.TRIP_COMPLETED, TipoEventoViajeM6.TRIP_CANCELLED}:
            if conductor.id_viaje_activo != evento.trip_id:
                return False, True

            conductor.limpiar_viaje_activo()
            conductor.borrar_destino()

            vehiculo_activo = (
                None
                if conductor.id_vehiculo_activo is None
                else self._uow.vehiculos.obtener(conductor.id, conductor.id_vehiculo_activo)
            )
            cambio = liberar_tras_viaje(conductor, vehiculo_activo, ahora=ahora)
            if cambio and self._avisar_a_m4:
                self._uow.avisos_m4.encolar(aviso_de_estado_operativo(conductor, ahora))

            self._uow.conductores.guardar(conductor)
            return True, False

        return False, True
