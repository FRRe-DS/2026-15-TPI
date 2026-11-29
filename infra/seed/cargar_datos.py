"""Carga determinista e idempotente de datos de demostración de M3.

El script puede ejecutarse todas las veces que sea necesario: identifica cada
registro por su clave natural (DNI, patente, número de licencia, oferta, viaje
o evento) y sólo inserta o reconcilia lo que falta. Todos los IDs son UUID
deterministas derivados de los IDs históricos con `id_uuid_legacy`.

Uso:
    DATABASE_URL=postgresql+psycopg://... python infra/seed/cargar_datos.py
"""

from __future__ import annotations

import sys
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

# Permite ejecutar el script directamente desde el repositorio.
BACKEND_DIR = Path(__file__).resolve().parents[2] / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.infraestructura.db.ids import id_uuid_legacy  # noqa: E402
from app.infraestructura.db.modelos import (  # noqa: E402
    Calificacion,
    CalificacionCliente,
    Conductor,
    DocumentoConductor,
    HabilitacionEventoConductor,
    HabilitacionEventoVehiculo,
    Solicitud,
    Vehiculo,
    VehiculoDocumento,
    VehiculoTipoServicio,
)
from app.infraestructura.db.sesion import crear_engine, crear_sessionmaker  # noqa: E402

FECHA_BASE = datetime(2026, 1, 15, 12, 0, tzinfo=UTC)
FECHA_VIGENTE = date(2035, 12, 31)
FECHA_VENCIDA = date(2020, 12, 31)
FECHA_EMISION = date(2024, 1, 1)
FECHA_EMISION_VENCIDA = date(2016, 1, 1)
SOLICITUD_VIGENTE_HASTA = datetime(2035, 12, 31, 23, 59, tzinfo=UTC)
SOLICITUD_VENCIDA_DESDE = datetime(2020, 12, 31, 23, 59, tzinfo=UTC)
ID_OPERADOR_SEED = id_uuid_legacy("operador", 101)
DNI_CONDUCTOR_PRUEBA = "30111222"
ID_CONDUCTOR_PRUEBA = id_uuid_legacy("conductor", 1)

CONDUCTORES: tuple[dict[str, Any], ...] = (
    {
        "id_conductor": id_uuid_legacy("conductor", 1),
        "dni": "30111222",
        "nombre": "Ana",
        "apellido": "Pérez",
        "telefono": "+5493624000001",
        "email": "ana.perez@m3.local",
        "estado_habilitacion": "APROBADA",
        "estado": "CONECTADO",
        "fecha_ultimo_cambio_estado": FECHA_BASE,
        "suma_puntajes": 20,
        "cantidad_calificaciones": 4,
        "latitud": -31.6107,
        "longitud": -60.6973,
        "fecha_act_ubic": FECHA_BASE,
    },
    {
        "id_conductor": id_uuid_legacy("conductor", 2),
        "dni": "28444555",
        "nombre": "Bruno",
        "apellido": "Gómez",
        "telefono": "+5493624000002",
        "email": "bruno.gomez@m3.local",
        "estado_habilitacion": "APROBADA",
        "estado": "DISPONIBLE",
        "fecha_ultimo_cambio_estado": FECHA_BASE,
        "suma_puntajes": 0,
        "cantidad_calificaciones": 0,
        "latitud": -32.9468,
        "longitud": -60.6393,
        "fecha_act_ubic": FECHA_BASE,
    },
    {
        "id_conductor": id_uuid_legacy("conductor", 3),
        "dni": "35777888",
        "nombre": "Carla",
        "apellido": "Díaz",
        "telefono": "+5493624000003",
        "email": "carla.diaz@m3.local",
        "estado_habilitacion": "PENDIENTE",
        "estado": "DESCONECTADO",
        "fecha_ultimo_cambio_estado": None,
        "suma_puntajes": 0,
        "cantidad_calificaciones": 0,
        "latitud": None,
        "longitud": None,
        "fecha_act_ubic": None,
    },
    {
        "id_conductor": id_uuid_legacy("conductor", 4),
        "dni": "40123456",
        "nombre": "Diego",
        "apellido": "Sosa",
        "telefono": "+5493624000004",
        "email": "diego.sosa@m3.local",
        "estado_habilitacion": "APROBADA",
        "estado": "OCUPADO",
        "fecha_ultimo_cambio_estado": FECHA_BASE,
        "suma_puntajes": 12,
        "cantidad_calificaciones": 3,
        "latitud": -31.7333,
        "longitud": -60.5297,
        "fecha_act_ubic": FECHA_BASE,
    },
)

VEHICULO_ACTIVO: dict[str, str] = {
    "30111222": "AB123CD",
    "28444555": "MOTO77",
    "40123456": "AC999ZZ",
}

VEHICULOS: tuple[dict[str, Any], ...] = (
    {
        "id_vehiculo": id_uuid_legacy("vehiculo", 1),
        "dni_conductor": "30111222",
        "patente": "AB123CD",
        "marca": "Toyota",
        "modelo": "Corolla",
        "anio": 2022,
        "tipo": "AUTO",
        "estado_habilitacion": "APROBADA",
        "tipos_servicio": ((1, "PASAJEROS", True), (2, "ENVIOS", True)),
    },
    {
        "id_vehiculo": id_uuid_legacy("vehiculo", 2),
        "dni_conductor": "28444555",
        "patente": "MOTO77",
        "marca": "Honda",
        "modelo": "CB 190",
        "anio": 2021,
        "tipo": "MOTO",
        "estado_habilitacion": "APROBADA",
        "tipos_servicio": ((3, "PASAJEROS", True),),
    },
    {
        "id_vehiculo": id_uuid_legacy("vehiculo", 3),
        "dni_conductor": "35777888",
        "patente": "AC456EF",
        "marca": "Fiat",
        "modelo": "Cronos",
        "anio": 2023,
        "tipo": "AUTO",
        "estado_habilitacion": "PENDIENTE",
        "tipos_servicio": ((4, "PASAJEROS", False), (5, "ENVIOS", False)),
    },
    {
        "id_vehiculo": id_uuid_legacy("vehiculo", 4),
        "dni_conductor": "40123456",
        "patente": "AC999ZZ",
        "marca": "Volkswagen",
        "modelo": "Vento",
        "anio": 2020,
        "tipo": "AUTO",
        "estado_habilitacion": "APROBADA",
        "tipos_servicio": ((6, "PASAJEROS", True), (7, "ENVIOS", True)),
    },
)

DOCUMENTOS: tuple[dict[str, Any], ...] = (
    {
        "id_documento": id_uuid_legacy("documento_conductor", 1),
        "dni_conductor": "30111222",
        "numero": "LIC-30111222",
        "categoria": "B1",
        "fecha_emision": FECHA_EMISION,
        "fecha_vencimiento": FECHA_VIGENTE,
        "url_archivo": "https://documentos.m3.local/licencias/30111222.pdf",
    },
    {
        "id_documento": id_uuid_legacy("documento_conductor", 2),
        "dni_conductor": "28444555",
        "numero": "LIC-28444555",
        "categoria": "A2",
        "fecha_emision": FECHA_EMISION,
        "fecha_vencimiento": FECHA_VIGENTE,
        "url_archivo": "https://documentos.m3.local/licencias/28444555.pdf",
    },
    {
        "id_documento": id_uuid_legacy("documento_conductor", 3),
        "dni_conductor": "35777888",
        "numero": "LIC-35777888",
        "categoria": "B1",
        "fecha_emision": FECHA_EMISION_VENCIDA,
        "fecha_vencimiento": FECHA_VENCIDA,
        "url_archivo": "https://documentos.m3.local/licencias/35777888.pdf",
    },
    {
        "id_documento": id_uuid_legacy("documento_conductor", 4),
        "dni_conductor": "40123456",
        "numero": "LIC-40123456",
        "categoria": "B1",
        "fecha_emision": FECHA_EMISION,
        "fecha_vencimiento": FECHA_VIGENTE,
        "url_archivo": "https://documentos.m3.local/licencias/40123456.pdf",
    },
)

DOCUMENTOS_VEHICULO: tuple[dict[str, Any], ...] = (
    {
        "id_documento": id_uuid_legacy("vehiculo_documento", 1),
        "patente": "AB123CD",
        "tipo": "SEGURO",
        "numero": "SEG-AB123CD",
        "entidad_emisora": "La Segunda",
        "fecha_emision": FECHA_EMISION,
        "fecha_vencimiento": FECHA_VIGENTE,
        "url_archivo": "https://documentos.m3.local/vehiculos/AB123CD-seguro.pdf",
    },
    {
        "id_documento": id_uuid_legacy("vehiculo_documento", 2),
        "patente": "AB123CD",
        "tipo": "VTV",
        "numero": "VTV-AB123CD",
        "entidad_emisora": "Municipalidad de Santa Fe",
        "fecha_emision": FECHA_EMISION_VENCIDA,
        "fecha_vencimiento": FECHA_VENCIDA,
        "url_archivo": "https://documentos.m3.local/vehiculos/AB123CD-vtv.pdf",
    },
    {
        "id_documento": id_uuid_legacy("vehiculo_documento", 3),
        "patente": "MOTO77",
        "tipo": "SEGURO",
        "numero": "SEG-MOTO77",
        "entidad_emisora": "Río Negro",
        "fecha_emision": FECHA_EMISION,
        "fecha_vencimiento": FECHA_VIGENTE,
        "url_archivo": "https://documentos.m3.local/vehiculos/MOTO77-seguro.pdf",
    },
)

SOLICITUDES: tuple[dict[str, Any], ...] = (
    {
        "oferta_id": id_uuid_legacy("viaje", 1001),
        "solicitud_id": id_uuid_legacy("solicitud", 1001),
        "dni_conductor": "30111222",
        "tipo_vehiculo": "AUTO",
        "origen_latitud": -31.6107,
        "origen_longitud": -60.6973,
        "destino_latitud": -31.7333,
        "destino_longitud": -60.5297,
        "estado": "PENDIENTE",
        "vence_en": SOLICITUD_VIGENTE_HASTA,
        "fecha_alta": FECHA_BASE - timedelta(hours=1),
    },
    {
        "oferta_id": id_uuid_legacy("viaje", 1002),
        "solicitud_id": id_uuid_legacy("solicitud", 1002),
        "dni_conductor": "30111222",
        "tipo_vehiculo": "MOTO",
        "origen_latitud": -31.6107,
        "origen_longitud": -60.6973,
        "destino_latitud": -32.9468,
        "destino_longitud": -60.6393,
        "estado": "PENDIENTE",
        "vence_en": SOLICITUD_VENCIDA_DESDE,
        "fecha_alta": FECHA_BASE - timedelta(days=2),
    },
    {
        "oferta_id": id_uuid_legacy("viaje", 1003),
        "solicitud_id": id_uuid_legacy("solicitud", 1003),
        "dni_conductor": "40123456",
        "tipo_vehiculo": "AUTO",
        "origen_latitud": -31.7333,
        "origen_longitud": -60.5297,
        "destino_latitud": -31.6107,
        "destino_longitud": -60.6973,
        "estado": "PENDIENTE",
        "vence_en": FECHA_BASE + timedelta(days=1),
        "fecha_alta": FECHA_BASE - timedelta(minutes=30),
    },
    {
        "oferta_id": id_uuid_legacy("viaje", 1004),
        "solicitud_id": id_uuid_legacy("solicitud", 1004),
        "dni_conductor": "28444555",
        "tipo_vehiculo": "MOTO",
        "origen_latitud": -32.9468,
        "origen_longitud": -60.6393,
        "destino_latitud": -31.6107,
        "destino_longitud": -60.6973,
        "estado": "PENDIENTE",
        "vence_en": FECHA_BASE + timedelta(hours=2),
        "fecha_alta": FECHA_BASE - timedelta(minutes=15),
    },
    {
        "oferta_id": id_uuid_legacy("viaje", 1005),
        "solicitud_id": id_uuid_legacy("solicitud", 1005),
        "dni_conductor": "35777888",
        "tipo_vehiculo": "AUTO",
        "origen_latitud": -31.6107,
        "origen_longitud": -60.6973,
        "destino_latitud": -31.7333,
        "destino_longitud": -60.5297,
        "estado": "PENDIENTE",
        "vence_en": FECHA_BASE - timedelta(days=1),
        "fecha_alta": FECHA_BASE - timedelta(days=2),
    },
)

CALIFICACIONES: tuple[dict[str, Any], ...] = (
    {
        "id": id_uuid_legacy("calificacion", 1),
        "dni_conductor": "30111222",
        "id_viaje": id_uuid_legacy("viaje", 1001),
        "puntaje": 5,
        "fecha": FECHA_BASE - timedelta(days=8),
    },
    {
        "id": id_uuid_legacy("calificacion", 2),
        "dni_conductor": "30111222",
        "id_viaje": id_uuid_legacy("viaje", 1002),
        "puntaje": 5,
        "fecha": FECHA_BASE - timedelta(days=7),
    },
    {
        "id": id_uuid_legacy("calificacion", 3),
        "dni_conductor": "30111222",
        "id_viaje": id_uuid_legacy("viaje", 1003),
        "puntaje": 5,
        "fecha": FECHA_BASE - timedelta(days=6),
    },
    {
        "id": id_uuid_legacy("calificacion", 4),
        "dni_conductor": "30111222",
        "id_viaje": id_uuid_legacy("viaje", 1006),
        "puntaje": 5,
        "fecha": FECHA_BASE - timedelta(days=5),
    },
    {
        "id": id_uuid_legacy("calificacion", 5),
        "dni_conductor": "40123456",
        "id_viaje": id_uuid_legacy("viaje", 1007),
        "puntaje": 4,
        "fecha": FECHA_BASE - timedelta(days=4),
    },
    {
        "id": id_uuid_legacy("calificacion", 6),
        "dni_conductor": "40123456",
        "id_viaje": id_uuid_legacy("viaje", 1008),
        "puntaje": 4,
        "fecha": FECHA_BASE - timedelta(days=3),
    },
    {
        "id": id_uuid_legacy("calificacion", 7),
        "dni_conductor": "40123456",
        "id_viaje": id_uuid_legacy("viaje", 1009),
        "puntaje": 4,
        "fecha": FECHA_BASE - timedelta(days=2),
    },
)

CALIFICACIONES_CLIENTE: tuple[dict[str, Any], ...] = (
    {
        "id_calificacion_cliente": id_uuid_legacy("calificacion_cliente", 1),
        "dni_conductor": "30111222",
        "id_viaje": id_uuid_legacy("viaje", 1001),
        "id_cliente": id_uuid_legacy("cliente", 2001),
        "puntaje_cli": 5,
        "comentario_cli": "Puntual y amable.",
        "fecha": FECHA_BASE - timedelta(days=8),
    },
    {
        "id_calificacion_cliente": id_uuid_legacy("calificacion_cliente", 2),
        "dni_conductor": "30111222",
        "id_viaje": id_uuid_legacy("viaje", 1002),
        "id_cliente": id_uuid_legacy("cliente", 2002),
        "puntaje_cli": 4,
        "comentario_cli": None,
        "fecha": FECHA_BASE - timedelta(days=7),
    },
    {
        "id_calificacion_cliente": id_uuid_legacy("calificacion_cliente", 3),
        "dni_conductor": "40123456",
        "id_viaje": id_uuid_legacy("viaje", 1007),
        "id_cliente": id_uuid_legacy("cliente", 2003),
        "puntaje_cli": 4,
        "comentario_cli": "Viaje tranquilo.",
        "fecha": FECHA_BASE - timedelta(days=4),
    },
)

EVENTOS_CONDUCTOR: tuple[dict[str, Any], ...] = (
    {
        "id_evento": id_uuid_legacy("habilitacion_evento_conductor", 1),
        "dni_conductor": "30111222",
        "estado_anterior": None,
        "estado_nuevo": "PENDIENTE",
        "accion": "ALTA",
        "motivo": "Alta inicial registrada por el sistema.",
        "id_operador": None,
    },
    {
        "id_evento": id_uuid_legacy("habilitacion_evento_conductor", 2),
        "dni_conductor": "30111222",
        "estado_anterior": "PENDIENTE",
        "estado_nuevo": "APROBADA",
        "accion": "APROBAR",
        "motivo": "Documentación completa y licencia vigente.",
        "id_operador": ID_OPERADOR_SEED,
    },
    {
        "id_evento": id_uuid_legacy("habilitacion_evento_conductor", 3),
        "dni_conductor": "28444555",
        "estado_anterior": None,
        "estado_nuevo": "PENDIENTE",
        "accion": "ALTA",
        "motivo": "Alta inicial registrada por el sistema.",
        "id_operador": None,
    },
    {
        "id_evento": id_uuid_legacy("habilitacion_evento_conductor", 4),
        "dni_conductor": "28444555",
        "estado_anterior": "PENDIENTE",
        "estado_nuevo": "OBSERVADA",
        "accion": "OBSERVAR",
        "motivo": "Licencia de conducir vencida.",
        "id_operador": ID_OPERADOR_SEED,
    },
    {
        "id_evento": id_uuid_legacy("habilitacion_evento_conductor", 5),
        "dni_conductor": "28444555",
        "estado_anterior": "OBSERVADA",
        "estado_nuevo": "APROBADA",
        "accion": "APROBAR",
        "motivo": "Licencia renovada y documentación verificada.",
        "id_operador": ID_OPERADOR_SEED,
    },
    {
        "id_evento": id_uuid_legacy("habilitacion_evento_conductor", 6),
        "dni_conductor": "35777888",
        "estado_anterior": None,
        "estado_nuevo": "PENDIENTE",
        "accion": "ALTA",
        "motivo": "Alta inicial registrada por el sistema.",
        "id_operador": None,
    },
    {
        "id_evento": id_uuid_legacy("habilitacion_evento_conductor", 7),
        "dni_conductor": "40123456",
        "estado_anterior": None,
        "estado_nuevo": "PENDIENTE",
        "accion": "ALTA",
        "motivo": "Alta inicial registrada por el sistema.",
        "id_operador": None,
    },
    {
        "id_evento": id_uuid_legacy("habilitacion_evento_conductor", 8),
        "dni_conductor": "40123456",
        "estado_anterior": "PENDIENTE",
        "estado_nuevo": "APROBADA",
        "accion": "APROBAR",
        "motivo": "Documentación verificada.",
        "id_operador": ID_OPERADOR_SEED,
    },
)

EVENTOS_VEHICULO: tuple[dict[str, Any], ...] = (
    {
        "id_evento": id_uuid_legacy("habilitacion_evento_vehiculo", 1),
        "patente": "AB123CD",
        "estado_anterior": None,
        "estado_nuevo": "PENDIENTE",
        "accion": "ALTA",
        "motivo": "Alta inicial registrada por el sistema.",
        "id_operador": None,
    },
    {
        "id_evento": id_uuid_legacy("habilitacion_evento_vehiculo", 2),
        "patente": "AB123CD",
        "estado_anterior": "PENDIENTE",
        "estado_nuevo": "APROBADA",
        "accion": "APROBAR",
        "motivo": "Documentación del vehículo verificada.",
        "id_operador": ID_OPERADOR_SEED,
    },
    {
        "id_evento": id_uuid_legacy("habilitacion_evento_vehiculo", 3),
        "patente": "MOTO77",
        "estado_anterior": None,
        "estado_nuevo": "PENDIENTE",
        "accion": "ALTA",
        "motivo": "Alta inicial registrada por el sistema.",
        "id_operador": None,
    },
    {
        "id_evento": id_uuid_legacy("habilitacion_evento_vehiculo", 4),
        "patente": "MOTO77",
        "estado_anterior": "PENDIENTE",
        "estado_nuevo": "APROBADA",
        "accion": "APROBAR",
        "motivo": "Documentación del vehículo verificada.",
        "id_operador": ID_OPERADOR_SEED,
    },
    {
        "id_evento": id_uuid_legacy("habilitacion_evento_vehiculo", 5),
        "patente": "AC456EF",
        "estado_anterior": None,
        "estado_nuevo": "PENDIENTE",
        "accion": "ALTA",
        "motivo": "Alta inicial registrada por el sistema.",
        "id_operador": None,
    },
    {
        "id_evento": id_uuid_legacy("habilitacion_evento_vehiculo", 6),
        "patente": "AC999ZZ",
        "estado_anterior": None,
        "estado_nuevo": "PENDIENTE",
        "accion": "ALTA",
        "motivo": "Alta inicial registrada por el sistema.",
        "id_operador": None,
    },
    {
        "id_evento": id_uuid_legacy("habilitacion_evento_vehiculo", 7),
        "patente": "AC999ZZ",
        "estado_anterior": "PENDIENTE",
        "estado_nuevo": "APROBADA",
        "accion": "APROBAR",
        "motivo": "Documentación del vehículo verificada.",
        "id_operador": ID_OPERADOR_SEED,
    },
)


def _crear_o_actualizar(
    session: Session,
    modelo: type,
    datos: dict[str, Any],
    filtro: dict[str, Any],
    id_primario: str,
) -> Any:
    condiciones = [getattr(modelo, campo) == valor for campo, valor in filtro.items()]
    entidad = session.scalar(select(modelo).where(*condiciones))
    if entidad is None:
        entidad = modelo(**datos)
        session.add(entidad)
    else:
        for campo, valor in datos.items():
            if campo != id_primario:
                setattr(entidad, campo, valor)
    session.flush()
    return entidad


def _upsert_conductor(session: Session, datos: dict[str, Any]) -> Conductor:
    return _crear_o_actualizar(
        session, Conductor, datos, {"dni": datos["dni"]}, "id_conductor"
    )


def _upsert_vehiculo(
    session: Session, datos: dict[str, Any], conductores: dict[str, Conductor]
) -> Vehiculo:
    base = {k: v for k, v in datos.items() if k != "tipos_servicio"}
    base["id_conductor"] = conductores[base.pop("dni_conductor")].id_conductor
    vehiculo = _crear_o_actualizar(
        session, Vehiculo, base, {"patente": base["patente"]}, "id_vehiculo"
    )

    existentes = {
        item.tipo_servicio: item
        for item in session.scalars(
            select(VehiculoTipoServicio).where(
                VehiculoTipoServicio.id_vehiculo == vehiculo.id_vehiculo
            )
        )
    }
    for id_antiguo, tipo_servicio, habilitado in datos["tipos_servicio"]:
        item = existentes.get(tipo_servicio)
        if item is None:
            session.add(
                VehiculoTipoServicio(
                    id_vehiculo_tipo_servicio=id_uuid_legacy(
                        "vehiculo_tipo_servicio", id_antiguo
                    ),
                    id_vehiculo=vehiculo.id_vehiculo,
                    tipo_servicio=tipo_servicio,
                    habilitado=habilitado,
                )
            )
        else:
            item.habilitado = habilitado
    session.flush()
    return vehiculo


def _upsert_documento(
    session: Session, datos: dict[str, Any], conductores: dict[str, Conductor]
) -> DocumentoConductor:
    base = dict(datos)
    dni = base.pop("dni_conductor")
    base["id_conductor"] = conductores[dni].id_conductor
    return _crear_o_actualizar(
        session,
        DocumentoConductor,
        base,
        {
            "id_conductor": base["id_conductor"],
            "tipo": "LICENCIA",
            "numero": base["numero"],
        },
        "id_documento",
    )


def _upsert_documento_vehiculo(
    session: Session, datos: dict[str, Any], vehiculos: dict[str, Vehiculo]
) -> VehiculoDocumento:
    base = dict(datos)
    patente = base.pop("patente")
    base["id_vehiculo"] = vehiculos[patente].id_vehiculo
    return _crear_o_actualizar(
        session,
        VehiculoDocumento,
        base,
        {
            "id_vehiculo": base["id_vehiculo"],
            "tipo": base["tipo"],
            "numero": base["numero"],
        },
        "id_documento",
    )


def _upsert_solicitud(
    session: Session, datos: dict[str, Any], conductores: dict[str, Conductor]
) -> Solicitud:
    base = dict(datos)
    dni = base.pop("dni_conductor")
    base["id_conductor"] = conductores[dni].id_conductor
    return _crear_o_actualizar(
        session, Solicitud, base, {"oferta_id": base["oferta_id"]}, "oferta_id"
    )


def _upsert_calificacion(
    session: Session, datos: dict[str, Any], conductores: dict[str, Conductor]
) -> Calificacion:
    base = dict(datos)
    dni = base.pop("dni_conductor")
    base["id_conductor"] = conductores[dni].id_conductor
    return _crear_o_actualizar(
        session, Calificacion, base, {"id_viaje": base["id_viaje"]}, "id"
    )


def _upsert_calificacion_cliente(
    session: Session, datos: dict[str, Any], conductores: dict[str, Conductor]
) -> CalificacionCliente:
    base = dict(datos)
    dni = base.pop("dni_conductor")
    base["id_conductor"] = conductores[dni].id_conductor
    return _crear_o_actualizar(
        session,
        CalificacionCliente,
        base,
        {"id_conductor": base["id_conductor"], "id_viaje": base["id_viaje"]},
        "id_calificacion_cliente",
    )


def _asignar_vehiculo_activo(
    session: Session,
    conductores: dict[str, Conductor],
    vehiculos: dict[str, Vehiculo],
) -> None:
    for dni, conductor in conductores.items():
        patente = VEHICULO_ACTIVO.get(dni)
        conductor.id_vehiculo_activo = (
            vehiculos[patente].id_vehiculo if patente is not None else None
        )
    session.flush()


def _asegurar_evento_conductor(
    session: Session, datos: dict[str, Any], conductores: dict[str, Conductor]
) -> None:
    id_conductor = conductores[datos["dni_conductor"]].id_conductor
    existe = session.scalar(
        select(HabilitacionEventoConductor.id_evento).where(
            HabilitacionEventoConductor.id_conductor == id_conductor,
            HabilitacionEventoConductor.accion == datos["accion"],
            HabilitacionEventoConductor.estado_nuevo == datos["estado_nuevo"],
        )
    )
    if existe is None:
        session.add(
            HabilitacionEventoConductor(
                id_evento=datos["id_evento"],
                id_conductor=id_conductor,
                estado_anterior=datos["estado_anterior"],
                estado_nuevo=datos["estado_nuevo"],
                accion=datos["accion"],
                motivo=datos["motivo"],
                id_operador=datos["id_operador"],
                fecha=FECHA_BASE,
            )
        )


def _asegurar_evento_vehiculo(
    session: Session, datos: dict[str, Any], vehiculos: dict[str, Vehiculo]
) -> None:
    id_vehiculo = vehiculos[datos["patente"]].id_vehiculo
    existe = session.scalar(
        select(HabilitacionEventoVehiculo.id_evento).where(
            HabilitacionEventoVehiculo.id_vehiculo == id_vehiculo,
            HabilitacionEventoVehiculo.accion == datos["accion"],
            HabilitacionEventoVehiculo.estado_nuevo == datos["estado_nuevo"],
        )
    )
    if existe is None:
        session.add(
            HabilitacionEventoVehiculo(
                id_evento=datos["id_evento"],
                id_vehiculo=id_vehiculo,
                estado_anterior=datos["estado_anterior"],
                estado_nuevo=datos["estado_nuevo"],
                accion=datos["accion"],
                motivo=datos["motivo"],
                id_operador=datos["id_operador"],
                fecha=FECHA_BASE,
            )
        )


def _contar(session: Session, modelo: type) -> int:
    return session.scalar(select(func.count()).select_from(modelo)) or 0


def cargar_datos(database_url: str | None = None) -> dict[str, int]:
    """Carga (o reconcilia) los datos de demostración y devuelve los totales."""

    engine = crear_engine(database_url)
    factory = crear_sessionmaker(engine)
    try:
        with factory.begin() as session:
            conductores = {datos["dni"]: _upsert_conductor(session, datos) for datos in CONDUCTORES}
            vehiculos = {
                datos["patente"]: _upsert_vehiculo(session, datos, conductores)
                for datos in VEHICULOS
            }
            _asignar_vehiculo_activo(session, conductores, vehiculos)
            for datos in DOCUMENTOS:
                _upsert_documento(session, datos, conductores)
            for datos in DOCUMENTOS_VEHICULO:
                _upsert_documento_vehiculo(session, datos, vehiculos)
            for datos in SOLICITUDES:
                _upsert_solicitud(session, datos, conductores)
            for datos in CALIFICACIONES:
                _upsert_calificacion(session, datos, conductores)
            for datos in CALIFICACIONES_CLIENTE:
                _upsert_calificacion_cliente(session, datos, conductores)
            for datos in EVENTOS_CONDUCTOR:
                _asegurar_evento_conductor(session, datos, conductores)
            for datos in EVENTOS_VEHICULO:
                _asegurar_evento_vehiculo(session, datos, vehiculos)
            session.flush()

            return {
                "conductores": _contar(session, Conductor),
                "vehiculos": _contar(session, Vehiculo),
                "documentos": _contar(session, DocumentoConductor),
                "documentos_vehiculo": _contar(session, VehiculoDocumento),
                "solicitudes": _contar(session, Solicitud),
                "calificaciones": _contar(session, Calificacion),
                "calificaciones_cliente": _contar(session, CalificacionCliente),
                "eventos_conductor": _contar(session, HabilitacionEventoConductor),
                "eventos_vehiculo": _contar(session, HabilitacionEventoVehiculo),
            }
    finally:
        engine.dispose()


if __name__ == "__main__":
    resumen = cargar_datos()
    print("Seed M3 aplicado:", resumen)
