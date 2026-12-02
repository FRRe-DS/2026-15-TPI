from datetime import datetime, timedelta
from uuid import UUID

from app.aplicacion.casos_de_uso.encontrado import exigir_conductor, exigir_vehiculo
from app.aplicacion.casos_de_uso.resultados import EstadoDelConductor
from app.aplicacion.puertos.reloj import Reloj
from app.aplicacion.puertos.unidad_de_trabajo import UnidadDeTrabajo
from app.dominio.aviso_m4 import aviso_de_estado_operativo, aviso_de_ubicacion
from app.dominio.conductor import Conductor, EstadoConductor
from app.dominio.disponibilidad import NO_INFORMADO, aplicar_cambio_estado
from app.dominio.errores import DatosInvalidos
from app.dominio.vehiculo import Vehiculo

# Una oferta se acepta antes de vencer y el PATCH a OCUPADO llega enseguida; pasado este margen
# desde su vencimiento no puede ser la del viaje que el conductor acaba de aceptar.
VIGENCIA_DE_LA_OFERTA = timedelta(minutes=10)


class ActualizarEstadoConductor:
    def __init__(
        self,
        uow: UnidadDeTrabajo,
        reloj: Reloj,
        *,
        latitud_simulada: float,
        longitud_simulada: float,
        avisar_a_m4: bool = False,
    ) -> None:
        if latitud_simulada == 0 and longitud_simulada == 0:
            raise ValueError("La ubicacion simulada no puede ser la coordenada 0, 0")
        self._uow = uow
        self._reloj = reloj
        self._latitud_simulada = latitud_simulada
        self._longitud_simulada = longitud_simulada
        self._avisar_a_m4 = avisar_a_m4

    def ejecutar(
        self,
        *,
        id_conductor: UUID,
        estado: EstadoConductor | str | None = None,
        id_vehiculo_activo: UUID | None = NO_INFORMADO,
        latitud: float | None = None,
        longitud: float | None = None,
    ) -> EstadoDelConductor:
        _exigir_pedido_valido(estado, id_vehiculo_activo, latitud, longitud)
        with self._uow:
            conductor = exigir_conductor(self._uow.bloquear_conductor(id_conductor), id_conductor)
            vehiculo_activo = self._buscar_vehiculo_activo(conductor, id_vehiculo_activo)
            ahora = self._reloj.ahora()
            estado_anterior = conductor.estado
            estaba_desconectado = estado_anterior is EstadoConductor.DESCONECTADO
            ubicacion_anterior = conductor.fecha_act_ubic

            aplicar_cambio_estado(
                conductor,
                vehiculo_activo,
                estado=estado,
                id_vehiculo_activo=id_vehiculo_activo,
                ahora=ahora,
            )
            if conductor.estado is not estado_anterior:
                self._actualizar_destino(conductor, estado_anterior, ahora)
            if latitud is not None:
                conductor.fijar_ubicacion(latitud, longitud, ahora)
            elif estaba_desconectado and _salio_de_desconectado(conductor):
                self._asignar_ubicacion_simulada(conductor, ahora)

            if self._avisar_a_m4:
                self._encolar_avisos(conductor, estado_anterior, ubicacion_anterior, ahora)
            self._uow.conductores.guardar(conductor)
            self._uow.commit()
            return EstadoDelConductor.desde_conductor(conductor)

    def _actualizar_destino(
        self, conductor: Conductor, estado_anterior: EstadoConductor, ahora: datetime
    ) -> None:
        """El destino va con el viaje: se toma al ocuparse y se borra al dejar de estarlo.

        M3 no sabe qué oferta aceptó el conductor en M5; usa la más reciente que recibió, si es
        de hace poco: una de hace horas no puede ser la del viaje que acaba de aceptar.
        """
        if conductor.estado is EstadoConductor.OCUPADO:
            oferta = self._uow.solicitudes.ultima_por_conductor(conductor.id)
            if oferta is not None and oferta.vence_en >= ahora - VIGENCIA_DE_LA_OFERTA:
                conductor.fijar_destino(oferta.destino_latitud, oferta.destino_longitud)
            else:
                conductor.borrar_destino()
        elif estado_anterior is EstadoConductor.OCUPADO:
            conductor.borrar_destino()

    def _encolar_avisos(
        self,
        conductor: Conductor,
        estado_anterior: EstadoConductor,
        ubicacion_anterior: datetime | None,
        ahora: datetime,
    ) -> None:
        """Deja en el outbox lo que M4 debe saber; se confirma junto con el cambio."""
        if conductor.estado is not estado_anterior:
            self._uow.avisos_m4.encolar(aviso_de_estado_operativo(conductor, ahora))
        if conductor.fecha_act_ubic is not None and conductor.fecha_act_ubic != ubicacion_anterior:
            self._uow.avisos_m4.encolar(aviso_de_ubicacion(conductor))

    def _buscar_vehiculo_activo(
        self, conductor: Conductor, id_vehiculo_informado: UUID | None
    ) -> Vehiculo | None:
        """Devuelve el vehiculo que quedara activo; uno informado que no es suyo es NoEncontrado."""
        if id_vehiculo_informado is NO_INFORMADO:
            id_vehiculo = conductor.id_vehiculo_activo
            es_pedido_explicito = False
        else:
            id_vehiculo = id_vehiculo_informado
            es_pedido_explicito = True
        if id_vehiculo is None:
            return None
        vehiculo = self._uow.vehiculos.obtener(conductor.id, id_vehiculo)
        if es_pedido_explicito:
            return exigir_vehiculo(vehiculo, conductor.id, id_vehiculo)
        return vehiculo

    def _asignar_ubicacion_simulada(self, conductor: Conductor, ahora: datetime) -> None:
        if conductor.tiene_ubicacion:
            # Conserva el punto de antes, pero con la fecha de ahora: la anterior ya venció para M4.
            conductor.fijar_ubicacion(conductor.latitud, conductor.longitud, ahora)
        else:
            conductor.fijar_ubicacion(self._latitud_simulada, self._longitud_simulada, ahora)


def _salio_de_desconectado(conductor: Conductor) -> bool:
    return conductor.estado is not EstadoConductor.DESCONECTADO


def _exigir_pedido_valido(
    estado: EstadoConductor | str | None,
    id_vehiculo_activo: UUID | None,
    latitud: float | None,
    longitud: float | None,
) -> None:
    if (latitud is None) != (longitud is None):
        raise DatosInvalidos("latitud y longitud se informan juntas")
    es_cuerpo_vacio = (
        estado is None
        and id_vehiculo_activo is NO_INFORMADO
        and latitud is None
        and longitud is None
    )
    if es_cuerpo_vacio:
        raise DatosInvalidos("El pedido debe informar al menos un campo")
