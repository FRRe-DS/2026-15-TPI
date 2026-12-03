from datetime import datetime
from uuid import UUID

from sqlalchemy import and_, delete, func, or_, select, text, update
from sqlalchemy.dialects.postgresql import insert as insertar_pg
from sqlalchemy.orm import Session

from app.aplicacion.puertos.repositorio_avisos_m4 import RepositorioAvisosM4
from app.dominio.aviso_m4 import AvisoM4, EstadoAviso, TipoAviso
from app.infraestructura.db.modelos import AvisoM4 as AvisoM4Orm

LARGO_MAXIMO_DEL_ERROR = 500
_PENDIENTE = EstadoAviso.PENDIENTE.value


def a_dominio(fila: AvisoM4Orm) -> AvisoM4:
    return AvisoM4(
        id=fila.id_aviso,
        id_evento=fila.id_evento,
        id_conductor=fila.id_conductor,
        tipo=TipoAviso(fila.tipo),
        contenido=dict(fila.contenido),
        ocurrido_en=fila.ocurrido_en,
        estado=EstadoAviso(fila.estado),
        intentos=fila.intentos,
        proximo_intento=fila.proximo_intento,
        ultimo_error=fila.ultimo_error,
    )


def _recortar(error: str | None) -> str | None:
    return None if error is None else error[:LARGO_MAXIMO_DEL_ERROR]


class SqlRepositorioAvisosM4(RepositorioAvisosM4):
    def __init__(self, sesion: Session) -> None:
        self._sesion = sesion

    def encolar(self, aviso: AvisoM4) -> AvisoM4:
        valores = {
            "id_evento": aviso.id_evento,
            "id_conductor": aviso.id_conductor,
            "tipo": aviso.tipo.value,
            "contenido": aviso.contenido,
            "ocurrido_en": aviso.ocurrido_en,
            "proximo_intento": aviso.proximo_intento,
        }
        sentencia = (
            insertar_pg(AvisoM4Orm)
            .values(**valores)
            .on_conflict_do_update(
                index_elements=[AvisoM4Orm.id_conductor, AvisoM4Orm.tipo],
                # Literal para que PostgreSQL infiera siempre el índice parcial;
                # con el parámetro, algunos planes genéricos no lo encontraban.
                index_where=text("estado = 'PENDIENTE'"),
                set_={
                    "id_evento": aviso.id_evento,
                    "contenido": aviso.contenido,
                    "ocurrido_en": aviso.ocurrido_en,
                    "proximo_intento": aviso.proximo_intento,
                    "intentos": 0,
                    "reservado_hasta": None,
                    "ultimo_error": None,
                    "fecha_act": func.now(),
                },
            )
            .returning(AvisoM4Orm)
        )
        fila = self._sesion.scalars(sentencia, execution_options={"populate_existing": True}).one()
        return a_dominio(fila)

    def reclamar(self, *, ahora: datetime, limite: int, reservado_hasta: datetime) -> list[AvisoM4]:
        consulta = (
            select(AvisoM4Orm)
            .where(
                AvisoM4Orm.estado == _PENDIENTE,
                AvisoM4Orm.proximo_intento <= ahora,
                or_(AvisoM4Orm.reservado_hasta.is_(None), AvisoM4Orm.reservado_hasta <= ahora),
            )
            .order_by(AvisoM4Orm.ocurrido_en, AvisoM4Orm.tipo)
            .limit(limite)
            # Lo que otra instancia ya tiene bloqueado se saltea en vez de esperarlo.
            .with_for_update(skip_locked=True)
            .execution_options(populate_existing=True)
        )
        filas = self._sesion.scalars(consulta).all()
        for fila in filas:
            fila.reservado_hasta = reservado_hasta
        self._sesion.flush()
        return [a_dominio(fila) for fila in filas]

    def registrar_resultado(self, aviso: AvisoM4) -> bool:
        sentencia = (
            update(AvisoM4Orm)
            .where(
                AvisoM4Orm.id_aviso == aviso.id,
                AvisoM4Orm.id_evento == aviso.id_evento,
                AvisoM4Orm.estado == _PENDIENTE,
            )
            .values(
                estado=aviso.estado.value,
                intentos=aviso.intentos,
                proximo_intento=aviso.proximo_intento,
                ultimo_error=_recortar(aviso.ultimo_error),
                reservado_hasta=None,
                fecha_act=func.now(),
            )
            .execution_options(synchronize_session=False)
        )
        return self._sesion.execute(sentencia).rowcount == 1

    def purgar_cerrados(self, *, estados_antes_de: datetime, ubicaciones_antes_de: datetime) -> int:
        sentencia = delete(AvisoM4Orm).where(
            AvisoM4Orm.estado != _PENDIENTE,
            or_(
                and_(
                    AvisoM4Orm.tipo == TipoAviso.ESTADO_OPERATIVO.value,
                    AvisoM4Orm.ocurrido_en < estados_antes_de,
                ),
                and_(
                    AvisoM4Orm.tipo == TipoAviso.UBICACION.value,
                    AvisoM4Orm.ocurrido_en < ubicaciones_antes_de,
                ),
            ),
        )
        return self._sesion.execute(sentencia).rowcount

    def listar_por_conductor(self, id_conductor: UUID) -> list[AvisoM4]:
        consulta = (
            select(AvisoM4Orm)
            .where(AvisoM4Orm.id_conductor == id_conductor)
            .order_by(AvisoM4Orm.ocurrido_en, AvisoM4Orm.tipo)
            .execution_options(populate_existing=True)
        )
        return [a_dominio(fila) for fila in self._sesion.scalars(consulta)]
