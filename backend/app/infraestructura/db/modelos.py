"""Modelos SQLAlchemy del módulo M3.

El esquema mantiene una base de datos propia por servicio (RNF-05). Los
estados se guardan como texto con restricciones CHECK para que la base sea
la última línea de defensa, además de las validaciones de dominio.
"""

from __future__ import annotations

from datetime import date, datetime
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Identity,
    Index,
    Integer,
    MetaData,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    false,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

ESTADOS_HABILITACION = ("PENDIENTE", "OBSERVADA", "APROBADA", "SUSPENDIDA", "RECHAZADA")
ESTADOS_CONDUCTOR = ("DESCONECTADO", "CONECTADO", "DISPONIBLE", "OCUPADO")
ESTADOS_SOLICITUD = ("PENDIENTE", "VENCIDA")
TIPOS_VEHICULO = ("AUTO", "MOTO")
TIPOS_SERVICIO = ("PASAJEROS", "ENVIOS")
TIPOS_AVISO_M4 = ("ESTADO_OPERATIVO", "UBICACION")
ESTADOS_AVISO_M4 = ("PENDIENTE", "ENVIADO", "DESCARTADO", "FALLIDO")
ACCIONES_HABILITACION = ("ALTA", "APROBAR", "OBSERVAR", "SUSPENDER", "RECHAZAR")
TIPOS_DOCUMENTO_CONDUCTOR = ("LICENCIA",)
TIPOS_DOCUMENTO_VEHICULO = ("SEGURO", "CEDULA_VERDE", "VTV")

_ESTADOS_SQL = ", ".join(f"'{estado}'" for estado in ESTADOS_HABILITACION)
_ESTADOS_CONDUCTOR_SQL = ", ".join(f"'{estado}'" for estado in ESTADOS_CONDUCTOR)
_ESTADOS_SOLICITUD_SQL = ", ".join(f"'{estado}'" for estado in ESTADOS_SOLICITUD)
_TIPOS_DOCUMENTO_CONDUCTOR_SQL = ", ".join(f"'{tipo}'" for tipo in TIPOS_DOCUMENTO_CONDUCTOR)
_TIPOS_DOCUMENTO_VEHICULO_SQL = ", ".join(f"'{tipo}'" for tipo in TIPOS_DOCUMENTO_VEHICULO)
_TIPOS_VEHICULO_SQL = ", ".join(f"'{tipo}'" for tipo in TIPOS_VEHICULO)
_TIPOS_SERVICIO_SQL = ", ".join(f"'{tipo}'" for tipo in TIPOS_SERVICIO)
_TIPOS_AVISO_M4_SQL = ", ".join(f"'{tipo}'" for tipo in TIPOS_AVISO_M4)
_ESTADOS_AVISO_M4_SQL = ", ".join(f"'{estado}'" for estado in ESTADOS_AVISO_M4)
_ACCIONES_SQL = ", ".join(f"'{accion}'" for accion in ACCIONES_HABILITACION)

NAMING_CONVENTION = {
    "ix": "ix_%(table_name)s_%(column_0_name)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class Conductor(Base):
    __tablename__ = "conductor"
    __table_args__ = (
        UniqueConstraint("dni", name="uq_conductor_dni"),
        CheckConstraint(
            f"estado_habilitacion IN ({_ESTADOS_SQL})",
            name="estado_habilitacion",
        ),
        CheckConstraint("dni ~ '^[0-9]{7,8}$'", name="dni_formato"),
        CheckConstraint("length(trim(nombre)) > 0", name="nombre_obligatorio"),
        CheckConstraint("length(trim(apellido)) > 0", name="apellido_obligatorio"),
        CheckConstraint("length(trim(telefono)) > 0", name="telefono_obligatorio"),
        CheckConstraint(
            "email ~ '^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$'", name="email_formato"
        ),
        CheckConstraint(
            "latitud IS NULL OR (latitud >= -90 AND latitud <= 90)", name="latitud_rango"
        ),
        CheckConstraint(
            "longitud IS NULL OR (longitud >= -180 AND longitud <= 180)", name="longitud_rango"
        ),
        CheckConstraint(f"estado IN ({_ESTADOS_CONDUCTOR_SQL})", name="estado"),
        CheckConstraint(
            "(destino_latitud IS NULL AND destino_longitud IS NULL) OR "
            "(destino_latitud IS NOT NULL AND destino_longitud IS NOT NULL "
            "AND destino_latitud BETWEEN -90 AND 90 AND destino_longitud BETWEEN -180 AND 180)",
            name="destino_valido",
        ),
        CheckConstraint("suma_puntajes >= 0", name="suma_puntajes_no_negativa"),
        CheckConstraint("cantidad_calificaciones >= 0", name="cantidad_calificaciones_no_negativa"),
        CheckConstraint(
            "cantidad_calificaciones > 0 OR suma_puntajes = 0", name="puntajes_coherentes"
        ),
        CheckConstraint(
            "cantidad_calificaciones = 0 OR "
            "(suma_puntajes >= cantidad_calificaciones "
            "AND suma_puntajes <= 5 * cantidad_calificaciones)",
            name="promedio_puntajes_rango",
        ),
        Index("ix_conductor_estado_habilitacion", "estado_habilitacion"),
        Index("ix_conductor_estado", "estado"),
        Index("ix_conductor_id_vehiculo_activo", "id_vehiculo_activo"),
        Index("ix_conductor_id_viaje_activo", "id_viaje_activo"),
    )

    id_conductor: Mapped[UUID] = mapped_column(
        Uuid, primary_key=True, server_default=text("gen_random_uuid()")
    )
    dni: Mapped[str] = mapped_column(String(8), nullable=False)
    nombre: Mapped[str] = mapped_column(String(100), nullable=False)
    apellido: Mapped[str] = mapped_column(String(100), nullable=False)
    telefono: Mapped[str] = mapped_column(String(30), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    estado_habilitacion: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=text("'PENDIENTE'"), default="PENDIENTE"
    )
    estado: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=text("'DESCONECTADO'"), default="DESCONECTADO"
    )
    id_vehiculo_activo: Mapped[UUID | None] = mapped_column(
        Uuid,
        ForeignKey(
            "vehiculo.id_vehiculo",
            ondelete="SET NULL",
            name="fk_conductor_vehiculo_activo",
        ),
        nullable=True,
    )
    fecha_ultimo_cambio_estado: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    suma_puntajes: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0"), default=0
    )
    cantidad_calificaciones: Mapped[int] = mapped_column(
        Integer, nullable=False, server_default=text("0"), default=0
    )
    latitud: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitud: Mapped[float | None] = mapped_column(Float, nullable=True)
    fecha_act_ubic: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    destino_latitud: Mapped[float | None] = mapped_column(Float, nullable=True)
    destino_longitud: Mapped[float | None] = mapped_column(Float, nullable=True)
    id_viaje_activo: Mapped[UUID | None] = mapped_column(Uuid, nullable=True)
    solicitud_viaje_activo: Mapped[UUID | None] = mapped_column(Uuid, nullable=True)
    fecha_alta: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    fecha_actualizacion: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    documentos: Mapped[list[DocumentoConductor]] = relationship(
        back_populates="conductor",
        cascade="all, delete-orphan",
        order_by="DocumentoConductor.fecha_vencimiento",
    )
    vehiculos: Mapped[list[Vehiculo]] = relationship(
        back_populates="conductor",
        cascade="all, delete-orphan",
        order_by="Vehiculo.fecha_alta",
        foreign_keys="Vehiculo.id_conductor",
    )
    solicitudes: Mapped[list[Solicitud]] = relationship(
        back_populates="conductor",
        order_by="Solicitud.fecha_alta",
        passive_deletes=True,
    )
    eventos_habilitacion: Mapped[list[HabilitacionEventoConductor]] = relationship(
        back_populates="conductor",
        order_by="HabilitacionEventoConductor.fecha",
        passive_deletes=True,
    )
    calificaciones_recibidas: Mapped[list[Calificacion]] = relationship(
        back_populates="conductor",
        order_by="Calificacion.fecha",
        passive_deletes=True,
    )
    calificaciones_cliente: Mapped[list[CalificacionCliente]] = relationship(
        back_populates="conductor",
        order_by="CalificacionCliente.fecha",
        passive_deletes=True,
    )


class Vehiculo(Base):
    __tablename__ = "vehiculo"
    __table_args__ = (
        UniqueConstraint("patente", name="uq_vehiculo_patente"),
        CheckConstraint(f"tipo IN ({_TIPOS_VEHICULO_SQL})", name="tipo"),
        CheckConstraint(
            f"estado_habilitacion IN ({_ESTADOS_SQL})",
            name="estado_habilitacion",
        ),
        CheckConstraint("anio >= 1900 AND anio <= 2100", name="anio_valido"),
        CheckConstraint("length(trim(marca)) > 0", name="marca_obligatoria"),
        CheckConstraint("length(trim(modelo)) > 0", name="modelo_obligatorio"),
        Index("ix_vehiculo_id_conductor", "id_conductor"),
        Index("ix_vehiculo_estado_habilitacion", "estado_habilitacion"),
    )

    id_vehiculo: Mapped[UUID] = mapped_column(
        Uuid, primary_key=True, server_default=text("gen_random_uuid()")
    )
    id_conductor: Mapped[UUID] = mapped_column(
        Uuid,
        ForeignKey("conductor.id_conductor", ondelete="CASCADE", name="fk_vehiculo_conductor"),
        nullable=False,
    )
    patente: Mapped[str] = mapped_column(String(10), nullable=False)
    marca: Mapped[str] = mapped_column(String(80), nullable=False)
    modelo: Mapped[str] = mapped_column(String(80), nullable=False)
    anio: Mapped[int] = mapped_column(Integer, nullable=False)
    tipo: Mapped[str] = mapped_column(String(10), nullable=False)
    estado_habilitacion: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=text("'PENDIENTE'"), default="PENDIENTE"
    )
    fecha_alta: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    fecha_actualizacion: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    conductor: Mapped[Conductor] = relationship(
        back_populates="vehiculos", foreign_keys=[id_conductor]
    )
    tipos_servicio: Mapped[list[VehiculoTipoServicio]] = relationship(
        back_populates="vehiculo",
        cascade="all, delete-orphan",
        order_by="VehiculoTipoServicio.tipo_servicio",
    )
    documentos: Mapped[list[VehiculoDocumento]] = relationship(
        back_populates="vehiculo",
        order_by="VehiculoDocumento.fecha_registro",
        passive_deletes=True,
    )
    eventos_habilitacion: Mapped[list[HabilitacionEventoVehiculo]] = relationship(
        back_populates="vehiculo",
        order_by="HabilitacionEventoVehiculo.fecha",
        passive_deletes=True,
    )


class VehiculoTipoServicio(Base):
    __tablename__ = "vehiculo_tipo_servicio"
    __table_args__ = (
        UniqueConstraint(
            "id_vehiculo", "tipo_servicio", name="uq_vehiculo_tipo_servicio_vehiculo_tipo"
        ),
        CheckConstraint(f"tipo_servicio IN ({_TIPOS_SERVICIO_SQL})", name="tipo_servicio"),
        Index("ix_vehiculo_tipo_servicio_tipo", "tipo_servicio"),
    )

    id_vehiculo_tipo_servicio: Mapped[UUID] = mapped_column(
        Uuid, primary_key=True, server_default=text("gen_random_uuid()")
    )
    id_vehiculo: Mapped[UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "vehiculo.id_vehiculo",
            ondelete="CASCADE",
            name="fk_vehiculo_tipo_servicio_vehiculo",
        ),
        nullable=False,
    )
    tipo_servicio: Mapped[str] = mapped_column(String(20), nullable=False)
    habilitado: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=false(), default=False
    )

    vehiculo: Mapped[Vehiculo] = relationship(back_populates="tipos_servicio")


class DocumentoConductor(Base):
    __tablename__ = "documento_conductor"
    __table_args__ = (
        CheckConstraint(f"tipo IN ({_TIPOS_DOCUMENTO_CONDUCTOR_SQL})", name="tipo"),
        CheckConstraint("fecha_vencimiento > fecha_emision", name="fechas_coherentes"),
        CheckConstraint("length(trim(numero)) > 0", name="numero_obligatorio"),
        Index("ix_documento_conductor_id_conductor", "id_conductor"),
    )

    id_documento: Mapped[UUID] = mapped_column(
        Uuid, primary_key=True, server_default=text("gen_random_uuid()")
    )
    id_conductor: Mapped[UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "conductor.id_conductor",
            ondelete="CASCADE",
            name="fk_documento_conductor_conductor",
        ),
        nullable=False,
    )
    tipo: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=text("'LICENCIA'"), default="LICENCIA"
    )
    numero: Mapped[str] = mapped_column(String(50), nullable=False)
    categoria: Mapped[str | None] = mapped_column(String(10), nullable=True)
    fecha_emision: Mapped[date] = mapped_column(Date, nullable=False)
    fecha_vencimiento: Mapped[date] = mapped_column(Date, nullable=False)
    url_archivo: Mapped[str] = mapped_column(String(500), nullable=False)
    fecha_registro: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    conductor: Mapped[Conductor] = relationship(back_populates="documentos")


class Solicitud(Base):
    __tablename__ = "solicitud"
    __table_args__ = (
        CheckConstraint(f"estado IN ({_ESTADOS_SOLICITUD_SQL})", name="estado"),
        CheckConstraint("tipo_vehiculo IN ('AUTO', 'MOTO')", name="tipo_vehiculo"),
        CheckConstraint(
            "origen_latitud BETWEEN -90 AND 90 AND origen_longitud BETWEEN -180 AND 180",
            name="origen_rango",
        ),
        CheckConstraint(
            "destino_latitud BETWEEN -90 AND 90 AND destino_longitud BETWEEN -180 AND 180",
            name="destino_rango",
        ),
        Index("ix_solicitud_id_conductor_estado", "id_conductor", "estado"),
    )

    oferta_id: Mapped[UUID] = mapped_column(
        Uuid, primary_key=True, server_default=text("gen_random_uuid()")
    )
    solicitud_id: Mapped[UUID] = mapped_column(Uuid, nullable=False)
    id_conductor: Mapped[UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "conductor.id_conductor",
            ondelete="RESTRICT",
            name="fk_solicitud_conductor",
        ),
        nullable=False,
    )
    tipo_vehiculo: Mapped[str] = mapped_column(String(10), nullable=False)
    origen_latitud: Mapped[float] = mapped_column(Float, nullable=False)
    origen_longitud: Mapped[float] = mapped_column(Float, nullable=False)
    destino_latitud: Mapped[float] = mapped_column(Float, nullable=False)
    destino_longitud: Mapped[float] = mapped_column(Float, nullable=False)
    estado: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=text("'PENDIENTE'"), default="PENDIENTE"
    )
    vence_en: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    fecha_alta: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    conductor: Mapped[Conductor] = relationship(back_populates="solicitudes")


class VehiculoDocumento(Base):
    __tablename__ = "vehiculo_documento"
    __table_args__ = (
        CheckConstraint(f"tipo IN ({_TIPOS_DOCUMENTO_VEHICULO_SQL})", name="tipo"),
        CheckConstraint("fecha_vencimiento > fecha_emision", name="fechas_coherentes"),
        CheckConstraint("length(trim(numero)) > 0", name="numero_obligatorio"),
        Index("ix_vehiculo_documento_id_vehiculo", "id_vehiculo"),
    )

    id_documento: Mapped[UUID] = mapped_column(
        Uuid, primary_key=True, server_default=text("gen_random_uuid()")
    )
    id_vehiculo: Mapped[UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "vehiculo.id_vehiculo",
            ondelete="RESTRICT",
            name="fk_vehiculo_documento_vehiculo",
        ),
        nullable=False,
    )
    tipo: Mapped[str] = mapped_column(String(20), nullable=False)
    numero: Mapped[str] = mapped_column(String(50), nullable=False)
    entidad_emisora: Mapped[str | None] = mapped_column(String(255), nullable=True)
    fecha_emision: Mapped[date] = mapped_column(Date, nullable=False)
    fecha_vencimiento: Mapped[date] = mapped_column(Date, nullable=False)
    url_archivo: Mapped[str] = mapped_column(String(500), nullable=False)
    fecha_registro: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    vehiculo: Mapped[Vehiculo] = relationship(back_populates="documentos")


class HabilitacionEventoConductor(Base):
    __tablename__ = "habilitacion_evento_conductor"
    __table_args__ = (
        CheckConstraint(
            f"estado_anterior IS NULL OR estado_anterior IN ({_ESTADOS_SQL})",
            name="estado_anterior",
        ),
        CheckConstraint(f"estado_nuevo IN ({_ESTADOS_SQL})", name="estado_nuevo"),
        CheckConstraint(f"accion IN ({_ACCIONES_SQL})", name="accion"),
        CheckConstraint("length(trim(motivo)) > 0", name="motivo_requerido"),
        Index("ix_habilitacion_evento_conductor_id_conductor", "id_conductor"),
    )

    id_evento: Mapped[UUID] = mapped_column(
        Uuid, primary_key=True, server_default=text("gen_random_uuid()")
    )
    secuencia: Mapped[int] = mapped_column(BigInteger, Identity(always=True), nullable=False)
    id_conductor: Mapped[UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "conductor.id_conductor",
            ondelete="RESTRICT",
            name="fk_habilitacion_evento_conductor_conductor",
        ),
        nullable=False,
    )
    estado_anterior: Mapped[str | None] = mapped_column(String(20), nullable=True)
    estado_nuevo: Mapped[str] = mapped_column(String(20), nullable=False)
    accion: Mapped[str] = mapped_column(String(20), nullable=False)
    motivo: Mapped[str] = mapped_column(String(500), nullable=False)
    id_operador: Mapped[UUID | None] = mapped_column(Uuid, nullable=True)
    fecha: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    conductor: Mapped[Conductor] = relationship(back_populates="eventos_habilitacion")


class HabilitacionEventoVehiculo(Base):
    __tablename__ = "habilitacion_evento_vehiculo"
    __table_args__ = (
        CheckConstraint(
            f"estado_anterior IS NULL OR estado_anterior IN ({_ESTADOS_SQL})",
            name="estado_anterior",
        ),
        CheckConstraint(f"estado_nuevo IN ({_ESTADOS_SQL})", name="estado_nuevo"),
        CheckConstraint(f"accion IN ({_ACCIONES_SQL})", name="accion"),
        CheckConstraint("length(trim(motivo)) > 0", name="motivo_requerido"),
        Index("ix_habilitacion_evento_vehiculo_id_vehiculo", "id_vehiculo"),
    )

    id_evento: Mapped[UUID] = mapped_column(
        Uuid, primary_key=True, server_default=text("gen_random_uuid()")
    )
    secuencia: Mapped[int] = mapped_column(BigInteger, Identity(always=True), nullable=False)
    id_vehiculo: Mapped[UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "vehiculo.id_vehiculo",
            ondelete="RESTRICT",
            name="fk_habilitacion_evento_vehiculo_vehiculo",
        ),
        nullable=False,
    )
    estado_anterior: Mapped[str | None] = mapped_column(String(20), nullable=True)
    estado_nuevo: Mapped[str] = mapped_column(String(20), nullable=False)
    accion: Mapped[str] = mapped_column(String(20), nullable=False)
    motivo: Mapped[str] = mapped_column(String(500), nullable=False)
    id_operador: Mapped[UUID | None] = mapped_column(Uuid, nullable=True)
    fecha: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    vehiculo: Mapped[Vehiculo] = relationship(back_populates="eventos_habilitacion")


class Calificacion(Base):
    __tablename__ = "calificacion"
    __table_args__ = (
        CheckConstraint("puntaje BETWEEN 1 AND 5", name="puntaje"),
        UniqueConstraint("id_viaje", name="uq_calificacion_id_viaje"),
        Index("ix_calificacion_id_conductor", "id_conductor"),
    )

    id: Mapped[UUID] = mapped_column(
        Uuid, primary_key=True, server_default=text("gen_random_uuid()")
    )
    id_conductor: Mapped[UUID] = mapped_column(
        Uuid,
        ForeignKey("conductor.id_conductor", ondelete="CASCADE", name="fk_calificacion_conductor"),
        nullable=False,
    )
    id_viaje: Mapped[UUID] = mapped_column(Uuid, nullable=False)
    puntaje: Mapped[int] = mapped_column(Integer, nullable=False)
    fecha: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    conductor: Mapped[Conductor] = relationship(back_populates="calificaciones_recibidas")


class CalificacionCliente(Base):
    __tablename__ = "calificacion_cliente"
    __table_args__ = (
        CheckConstraint("puntaje_cli BETWEEN 1 AND 5", name="puntaje_cli"),
        CheckConstraint(
            "comentario_cli IS NULL OR char_length(comentario_cli) <= 500",
            name="comentario_cli_longitud",
        ),
        UniqueConstraint(
            "id_conductor", "id_viaje", name="uq_calificacion_cliente_conductor_viaje"
        ),
        Index("ix_calificacion_cliente_id_conductor", "id_conductor"),
    )

    id_calificacion_cliente: Mapped[UUID] = mapped_column(
        Uuid, primary_key=True, server_default=text("gen_random_uuid()")
    )
    id_conductor: Mapped[UUID] = mapped_column(
        Uuid,
        ForeignKey(
            "conductor.id_conductor",
            ondelete="CASCADE",
            name="fk_calificacion_cliente_conductor",
        ),
        nullable=False,
    )
    id_viaje: Mapped[UUID] = mapped_column(Uuid, nullable=False)
    id_cliente: Mapped[UUID] = mapped_column(Uuid, nullable=False)
    puntaje_cli: Mapped[int] = mapped_column(Integer, nullable=False)
    comentario_cli: Mapped[str | None] = mapped_column(Text, nullable=True)
    fecha: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    conductor: Mapped[Conductor] = relationship(back_populates="calificaciones_cliente")


class AvisoM4(Base):
    """Outbox de avisos a M4: un pendiente por conductor y tipo, más el historial de cerrados."""

    __tablename__ = "aviso_m4"
    __table_args__ = (
        CheckConstraint(f"tipo IN ({_TIPOS_AVISO_M4_SQL})", name="tipo"),
        CheckConstraint(f"estado IN ({_ESTADOS_AVISO_M4_SQL})", name="estado"),
        CheckConstraint("intentos >= 0", name="intentos"),
        Index(
            "uq_aviso_m4_pendiente",
            "id_conductor",
            "tipo",
            unique=True,
            postgresql_where=text("estado = 'PENDIENTE'"),
        ),
        Index(
            "ix_aviso_m4_proximo_intento",
            "proximo_intento",
            postgresql_where=text("estado = 'PENDIENTE'"),
        ),
        Index("ix_aviso_m4_id_conductor", "id_conductor"),
    )

    id_aviso: Mapped[UUID] = mapped_column(
        Uuid, primary_key=True, server_default=text("gen_random_uuid()")
    )
    # Es el `event_id` que ve M4; cambia cuando un aviso nuevo reemplaza al pendiente.
    id_evento: Mapped[UUID] = mapped_column(Uuid, nullable=False)
    id_conductor: Mapped[UUID] = mapped_column(
        Uuid,
        ForeignKey("conductor.id_conductor", ondelete="RESTRICT", name="fk_aviso_m4_conductor"),
        nullable=False,
    )
    tipo: Mapped[str] = mapped_column(String(20), nullable=False)
    estado: Mapped[str] = mapped_column(
        String(12), nullable=False, server_default=text("'PENDIENTE'")
    )
    contenido: Mapped[dict] = mapped_column(JSONB, nullable=False)
    ocurrido_en: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    intentos: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("0"))
    proximo_intento: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    reservado_hasta: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ultimo_error: Mapped[str | None] = mapped_column(String(500))
    fecha_alta: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    fecha_act: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class EventoViajeM6(Base):
    """Registro de eventos de viaje M6 procesados para deduplicación por event_id."""

    __tablename__ = "evento_viaje_m6"
    __table_args__ = (
        UniqueConstraint("event_id", name="uq_evento_viaje_m6_event_id"),
        Index("ix_evento_viaje_m6_trip_id", "trip_id"),
        Index("ix_evento_viaje_m6_driver_id", "driver_id"),
    )

    id_evento_procesado: Mapped[UUID] = mapped_column(
        Uuid, primary_key=True, server_default=text("gen_random_uuid()")
    )
    event_id: Mapped[UUID] = mapped_column(Uuid, nullable=False)
    tipo: Mapped[str] = mapped_column(String(40), nullable=False)
    trip_id: Mapped[UUID] = mapped_column(Uuid, nullable=False)
    request_id: Mapped[UUID | None] = mapped_column(Uuid, nullable=True)
    driver_id: Mapped[UUID] = mapped_column(Uuid, nullable=False)
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
    ocurrido_en: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    procesado_en: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
