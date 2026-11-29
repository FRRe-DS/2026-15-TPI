from datetime import UTC, date, datetime
from uuid import uuid4

import pytest
from app.api.esquemas.conductor import ConductorCreate, EstadoOperativo, conductor_desde_detalle
from app.api.esquemas.documento import DocumentoConductorCreate, DocumentoVehiculoCreate
from app.api.esquemas.documento import DocumentoVehiculo as DocumentoVehiculoRespuesta
from app.api.esquemas.estado import EstadoConductor as EstadoConductorRespuesta
from app.api.esquemas.estado import (
    EstadoConductorRequest,
    UbicacionConductor,
)
from app.api.esquemas.estado import EstadoOperativo as EstadoOperativoEstado
from app.api.esquemas.habilitacion import (
    HabilitacionAccionRequest,
    HabilitacionEvento,
)
from app.api.esquemas.solicitud import (
    EstadoSolicitud as EstadoSolicitudEsquema,
)
from app.api.esquemas.solicitud import (
    LoteOfertas,
    OfertaDelLote,
    ResultadoLoteOfertas,
    ofertas_del_lote,
    resultado_desde_dominio,
    solicitud_desde_dominio,
)
from app.api.esquemas.solicitud import (
    Solicitud as SolicitudRespuesta,
)
from app.api.esquemas.vehiculo import TipoServicioHabilitado, VehiculoCreate
from app.api.esquemas.vehiculo import Vehiculo as VehiculoRespuesta
from app.aplicacion.casos_de_uso.resultados import ConductorDetalle
from app.aplicacion.casos_de_uso.resultados import ResultadoLoteOfertas as ResultadoDominio
from app.dominio.conductor import Conductor, EstadoConductor
from app.dominio.solicitud import Solicitud as SolicitudDominio
from app.dominio.vehiculo import TipoVehiculo
from pydantic import ValidationError

ID_CONDUCTOR = uuid4()
ID_VEHICULO = uuid4()


@pytest.mark.parametrize("dni", ["1234567", "12345678"])
def test_dni_valido(dni: str) -> None:
    conductor = ConductorCreate(
        dni=dni,
        nombre="Ana",
        apellido="Pérez",
        telefono="3415550000",
        email="ana@example.com",
    )

    assert conductor.dni == dni


@pytest.mark.parametrize("dni", ["123456", "123456789", "1234567a", ""])
def test_dni_invalido(dni: str) -> None:
    with pytest.raises(ValidationError):
        ConductorCreate(
            dni=dni,
            nombre="Ana",
            apellido="Pérez",
            telefono="3415550000",
            email="ana@example.com",
        )


@pytest.mark.parametrize("email", ["sin-arroba", "a@b", "a b@c.com"])
def test_email_invalido(email: str) -> None:
    with pytest.raises(ValidationError):
        ConductorCreate(
            dni="12345678",
            nombre="Ana",
            apellido="Pérez",
            telefono="3415550000",
            email=email,
        )


@pytest.mark.parametrize(
    ("estado_dominio", "estado_esperado"),
    [
        (EstadoConductor.DESCONECTADO, EstadoOperativo.DESCONECTADO),
        (EstadoConductor.CONECTADO, EstadoOperativo.CONECTADO),
        (EstadoConductor.DISPONIBLE, EstadoOperativo.DISPONIBLE),
        (EstadoConductor.OCUPADO, EstadoOperativo.OCUPADO),
    ],
)
def test_estado_operativo_del_conductor_se_deriva_de_su_estado_actual(
    estado_dominio: EstadoConductor,
    estado_esperado: EstadoOperativo,
) -> None:
    conductor = Conductor.crear(
        dni="12345678",
        nombre="Ana",
        apellido="Pérez",
        telefono="3415550000",
        email="ana@example.com",
    )
    conductor.id = ID_CONDUCTOR
    conductor.estado = estado_dominio

    respuesta = conductor_desde_detalle(
        ConductorDetalle(conductor=conductor, documentos=[], vehiculos=[])
    )

    assert respuesta.estado == estado_esperado
    assert "conectado" not in respuesta.model_dump()
    assert "disponible" not in respuesta.model_dump()


def _detalle_de(**cambios):
    conductor = Conductor.crear(
        dni="12345678",
        nombre="Ana",
        apellido="Pérez",
        telefono="3415550000",
        email="ana@example.com",
    )
    conductor.id = ID_CONDUCTOR
    for campo, valor in cambios.items():
        setattr(conductor, campo, valor)
    return ConductorDetalle(conductor=conductor, documentos=[], vehiculos=[])


def test_el_conductor_sin_calificaciones_no_tiene_puntaje() -> None:
    respuesta = conductor_desde_detalle(_detalle_de())

    assert respuesta.puntaje_promedio is None
    assert respuesta.cantidad_calificaciones == 0
    assert respuesta.id_vehiculo_activo is None


def test_el_puntaje_promedio_y_la_cantidad_salen_del_dominio() -> None:
    respuesta = conductor_desde_detalle(_detalle_de(suma_puntajes=14, cantidad_calificaciones=3))

    assert respuesta.puntaje_promedio == pytest.approx(4.67)
    assert respuesta.cantidad_calificaciones == 3


def test_el_vehiculo_activo_sale_del_dominio() -> None:
    respuesta = conductor_desde_detalle(_detalle_de(id_vehiculo_activo=ID_VEHICULO))

    assert respuesta.id_vehiculo_activo == ID_VEHICULO


def test_el_alta_devuelve_conductor_sin_ubicacion_ni_vehiculo_activo() -> None:
    from app.api.esquemas.conductor import conductor_creado

    creado = conductor_creado(_detalle_de())

    assert creado.estado == EstadoOperativo.DESCONECTADO
    assert creado.puntaje_promedio is None
    assert creado.cantidad_calificaciones == 0
    datos = creado.model_dump()
    assert not {"latitud", "longitud", "fecha_act_ubic", "id_vehiculo_activo"} & datos.keys()


@pytest.mark.parametrize("puntaje", [0.9, 5.1])
def test_el_puntaje_promedio_se_acota_de_1_a_5(puntaje: float) -> None:
    from app.api.esquemas.conductor import Conductor as ConductorRespuesta

    with pytest.raises(ValidationError):
        ConductorRespuesta(
            id=ID_CONDUCTOR,
            dni="12345678",
            nombre="Ana",
            apellido="Pérez",
            telefono="3415550000",
            email="ana@example.com",
            documentos=[],
            vehiculos=[],
            habilitacion="PENDIENTE",
            estado="DESCONECTADO",
            puntaje_promedio=puntaje,
        )


def test_nombre_obligatorio() -> None:
    with pytest.raises(ValidationError):
        ConductorCreate(
            dni="12345678",
            nombre="",
            apellido="Pérez",
            telefono="3415550000",
            email="ana@example.com",
        )


@pytest.mark.parametrize("motivo", ["", None])
def test_motivo_de_habilitacion_obligatorio(motivo: str | None) -> None:
    with pytest.raises(ValidationError):
        HabilitacionAccionRequest(accion="APROBAR", motivo=motivo)


def test_accion_de_alta_no_se_acepta_en_la_solicitud() -> None:
    with pytest.raises(ValidationError):
        HabilitacionAccionRequest(accion="ALTA", motivo="Prueba")


def test_evento_acepta_alta_sin_estado_anterior() -> None:
    from datetime import UTC, datetime

    from app.api.esquemas.habilitacion import AccionHabilitacion, EstadoHabilitacion

    evento = HabilitacionEvento(
        accion=AccionHabilitacion.ALTA,
        estado_nuevo=EstadoHabilitacion.PENDIENTE,
        motivo="Alta del conductor",
        fecha=datetime.now(UTC),
    )

    assert evento.estado_anterior is None
    assert evento.id_operador is None


def _vehiculo(**cambios: object) -> dict[str, object]:
    datos: dict[str, object] = {
        "tipo": "AUTO",
        "patente": "AB123CD",
        "marca": "Toyota",
        "modelo": "Corolla",
        "anio": 2020,
        "tipos_serv": ["PASAJEROS"],
    }
    datos.update(cambios)
    return datos


def test_vehiculo_valido() -> None:
    vehiculo = VehiculoCreate(**_vehiculo())

    assert vehiculo.tipos_serv[0].value == "PASAJEROS"


@pytest.mark.parametrize(
    "tipos_serv",
    [[], ["PASAJEROS", "PASAJEROS"]],
    ids=["vacio", "repetido"],
)
def test_vehiculo_exige_tipos_de_servicio_unicos(
    tipos_serv: list[str],
) -> None:
    with pytest.raises(ValidationError):
        VehiculoCreate(**_vehiculo(tipos_serv=tipos_serv))


@pytest.mark.parametrize("anio", [1899, 2101])
def test_anio_fuera_de_rango(anio: int) -> None:
    with pytest.raises(ValidationError):
        VehiculoCreate(**_vehiculo(anio=anio))


def test_documento_valido() -> None:
    documento = DocumentoConductorCreate(
        numero="LIC-1",
        fecha_emision=date(2020, 1, 1),
        fecha_vencimiento=date(2030, 1, 1),
        url_archivo="https://archivos.example/licencia.pdf",
    )

    assert documento.tipo == "LICENCIA"


@pytest.mark.parametrize(
    "cambios",
    [
        {"url_archivo": "no-es-una-url"},
        {"fecha_emision": "2020-13-01"},
        {"numero": ""},
    ],
    ids=["url-invalida", "fecha-invalida", "numero-vacio"],
)
def test_documento_invalido(cambios: dict[str, str]) -> None:
    datos: dict[str, object] = {
        "numero": "LIC-1",
        "fecha_emision": date(2020, 1, 1),
        "fecha_vencimiento": date(2030, 1, 1),
        "url_archivo": "https://archivos.example/licencia.pdf",
    }
    datos.update(cambios)

    with pytest.raises(ValidationError):
        DocumentoConductorCreate(**datos)


def test_esquema_de_conductor_expone_restricciones_del_contrato() -> None:
    propiedades = ConductorCreate.model_json_schema()["properties"]

    assert propiedades["dni"]["pattern"] == "^[0-9]{7,8}$"
    assert propiedades["nombre"]["maxLength"] == 100
    assert propiedades["email"]["format"] == "email"


def test_esquema_de_habilitacion_expone_motivo_no_vacio() -> None:
    propiedades = HabilitacionAccionRequest.model_json_schema()["properties"]

    assert propiedades["motivo"]["minLength"] == 1
    assert propiedades["motivo"]["maxLength"] == 500


def test_esquema_de_vehiculo_expone_tipos_serv_unicos() -> None:
    propiedades = VehiculoCreate.model_json_schema()["properties"]

    assert propiedades["tipos_serv"]["minItems"] == 1
    assert propiedades["tipos_serv"]["uniqueItems"] is True
    assert propiedades["anio"]["minimum"] == 1900
    assert propiedades["anio"]["maximum"] == 2100


def test_esquema_de_documento_expone_formatos() -> None:
    propiedades = DocumentoConductorCreate.model_json_schema()["properties"]

    assert propiedades["fecha_emision"]["format"] == "date"
    assert propiedades["fecha_vencimiento"]["format"] == "date"
    assert propiedades["url_archivo"]["format"] == "uri"


def test_estado_operativo_tiene_los_cuatro_estados() -> None:
    assert {estado.value for estado in EstadoOperativoEstado} == {
        "DESCONECTADO",
        "CONECTADO",
        "DISPONIBLE",
        "OCUPADO",
    }


def test_estado_conductor_no_incluye_la_ubicacion() -> None:
    respuesta = EstadoConductorRespuesta(
        id_conductor=ID_CONDUCTOR,
        estado="DISPONIBLE",
        actualizado="2026-11-02T01:30:00Z",
    )

    assert respuesta.id_vehiculo_activo is None
    assert set(EstadoConductorRespuesta.model_fields) == {
        "id_conductor",
        "estado",
        "id_vehiculo_activo",
        "actualizado",
    }


def test_ubicacion_conductor_admite_los_tres_campos_nulos() -> None:
    ubicacion = UbicacionConductor(
        id_conductor=ID_CONDUCTOR, latitud=None, longitud=None, fecha_act_ubic=None
    )

    assert ubicacion.latitud is None
    assert ubicacion.longitud is None
    assert ubicacion.fecha_act_ubic is None


def test_estado_request_exige_al_menos_un_campo() -> None:
    with pytest.raises(ValidationError):
        EstadoConductorRequest()


@pytest.mark.parametrize("estado", ["DESCONECTADO", "CONECTADO", "DISPONIBLE", "OCUPADO"])
def test_estado_request_admite_los_estados_pedibles(estado: str) -> None:
    assert EstadoConductorRequest(estado=estado).estado.value == estado


def test_estado_request_admite_solo_el_vehiculo_activo_incluso_nulo() -> None:
    pedido = EstadoConductorRequest(id_vehiculo_activo=None)

    assert "id_vehiculo_activo" in pedido.model_fields_set
    assert pedido.id_vehiculo_activo is None


@pytest.mark.parametrize(
    "datos",
    [{"latitud": -27.4}, {"longitud": -58.9}],
    ids=["solo-latitud", "solo-longitud"],
)
def test_estado_request_exige_latitud_y_longitud_juntas(datos: dict) -> None:
    with pytest.raises(ValidationError):
        EstadoConductorRequest(**datos)


@pytest.mark.parametrize(
    "datos",
    [
        {"latitud": 91, "longitud": 0},
        {"latitud": -91, "longitud": 0},
        {"latitud": 0, "longitud": 181},
        {"latitud": 0, "longitud": -181},
    ],
)
def test_estado_request_rechaza_coordenadas_fuera_de_rango(datos: dict) -> None:
    with pytest.raises(ValidationError):
        EstadoConductorRequest(**datos)


@pytest.mark.parametrize(
    "datos",
    [{"estado": None}, {"latitud": None, "longitud": None}],
    ids=["estado-nulo", "coordenadas-nulas"],
)
def test_estado_request_no_admite_nulos_en_estado_ni_en_coordenadas(datos: dict) -> None:
    with pytest.raises(ValidationError):
        EstadoConductorRequest(**datos)


SOLICITUD_ID = uuid4()
OFERTA_ID = uuid4()
ID_CONDUCTOR_OFERTADO = uuid4()
VENCE = datetime(2026, 10, 3, 18, 45, 30, tzinfo=UTC)


def solicitud_de_dominio(**cambios) -> SolicitudDominio:
    datos = {
        "id": OFERTA_ID,
        "solicitud_id": SOLICITUD_ID,
        "id_conductor": ID_CONDUCTOR_OFERTADO,
        "tipo_vehiculo": TipoVehiculo.AUTO,
        "origen_latitud": -34.6037,
        "origen_longitud": -58.3816,
        "destino_latitud": -34.6038,
        "destino_longitud": -58.3817,
        "vence_en": VENCE,
    }
    datos.update(cambios)
    return SolicitudDominio(**datos)


def lote_valido(**cambios) -> dict:
    datos = {
        "solicitud_id": SOLICITUD_ID,
        "origen_latitud": -34.6037,
        "origen_longitud": -58.3816,
        "destino_latitud": -34.6038,
        "destino_longitud": -58.3817,
        "tipo_vehiculo": "AUTO",
        "ofertas": [{"oferta_id": OFERTA_ID, "conductor_id": ID_CONDUCTOR_OFERTADO}],
        "vence_en": "2026-10-03T18:45:30Z",
    }
    datos.update(cambios)
    return datos


def test_solicitud_tiene_los_campos_del_contrato() -> None:
    assert set(SolicitudRespuesta.model_fields) == {
        "oferta_id",
        "solicitud_id",
        "id_conductor",
        "tipo_vehiculo",
        "origen_latitud",
        "origen_longitud",
        "destino_latitud",
        "destino_longitud",
        "estado",
        "vence_en",
    }


def test_estado_solicitud_tiene_solo_pendiente_y_vencida() -> None:
    assert {estado.value for estado in EstadoSolicitudEsquema} == {"PENDIENTE", "VENCIDA"}


def test_solicitud_desde_dominio_expone_los_uuids_y_la_oferta() -> None:
    respuesta = solicitud_desde_dominio(solicitud_de_dominio())

    assert respuesta.oferta_id == OFERTA_ID
    assert respuesta.solicitud_id == SOLICITUD_ID
    assert respuesta.id_conductor == ID_CONDUCTOR_OFERTADO
    assert respuesta.tipo_vehiculo.value == "AUTO"
    assert respuesta.estado is EstadoSolicitudEsquema.PENDIENTE
    assert respuesta.vence_en == VENCE


def test_lote_valido_y_conversion_de_ofertas() -> None:
    lote = LoteOfertas(**lote_valido())

    assert lote.solicitud_id == SOLICITUD_ID
    assert lote.vence_en == VENCE
    assert ofertas_del_lote(lote)[0].oferta_id == OFERTA_ID
    assert ofertas_del_lote(lote)[0].conductor_id == ID_CONDUCTOR_OFERTADO


@pytest.mark.parametrize(
    "cambio",
    [
        {"solicitud_id": "no-uuid"},
        {"ofertas": [{"oferta_id": "no-uuid", "conductor_id": str(ID_CONDUCTOR_OFERTADO)}]},
        {"ofertas": []},
        {"ofertas": [{"oferta_id": str(uuid4()), "conductor_id": str(uuid4())}] * 51},
        {"origen_latitud": 91},
        {"origen_longitud": -181},
        {"destino_latitud": 91},
        {"destino_longitud": 181},
        {"vence_en": "2026-10-03T18:45:30"},
    ],
    ids=[
        "solicitud-id",
        "oferta-id",
        "sin-ofertas",
        "demasiadas-ofertas",
        "latitud",
        "longitud",
        "destino-latitud",
        "destino-longitud",
        "vence-sin-zona",
    ],
)
def test_lote_rechaza_datos_fuera_del_contrato(cambio: dict) -> None:
    with pytest.raises(ValidationError):
        LoteOfertas(**lote_valido(**cambio))


def test_oferta_del_lote_exige_los_dos_uuids() -> None:
    with pytest.raises(ValidationError):
        OfertaDelLote(oferta_id=str(OFERTA_ID), conductor_id="no-uuid")


def test_resultado_del_lote_us_uuids_y_cuenta_ofertas() -> None:
    resultado = resultado_desde_dominio(
        ResultadoDominio(solicitud_id=SOLICITUD_ID, ofertas_recibidas=2)
    )

    assert resultado.solicitud_id == SOLICITUD_ID
    assert resultado.ofertas_recibidas == 2
    with pytest.raises(ValidationError):
        ResultadoLoteOfertas(solicitud_id=SOLICITUD_ID, ofertas_recibidas=0)


def test_tipo_servicio_habilitado_tiene_tipo_y_habilitado() -> None:
    servicio = TipoServicioHabilitado(tipo="ENVIOS", habilitado=False)

    assert servicio.tipo.value == "ENVIOS"
    assert servicio.habilitado is False
    assert set(TipoServicioHabilitado.model_fields) == {"tipo", "habilitado"}


DOCUMENTO_VEHICULO = {
    "tipo": "SEGURO",
    "numero": "POL-1",
    "fecha_emision": "2026-01-01",
    "fecha_vencimiento": "2027-01-01",
    "url_archivo": "https://archivos.example/seguro.pdf",
}


@pytest.mark.parametrize("tipo", ["SEGURO", "CEDULA_VERDE", "VTV"])
def test_documento_vehiculo_admite_los_tres_tipos(tipo: str) -> None:
    documento = DocumentoVehiculoCreate(**{**DOCUMENTO_VEHICULO, "tipo": tipo})

    assert documento.tipo.value == tipo
    assert documento.entidad_emisora is None


@pytest.mark.parametrize(
    "cambios",
    [
        {"tipo": "LICENCIA"},
        {"numero": ""},
        {"url_archivo": "no-es-una-url"},
        {"url_archivo": "ftp://archivos.example/seguro.pdf"},
        {"url_archivo": "javascript:alert(1)"},
        {"entidad_emisora": "x" * 256},
    ],
    ids=["tipo", "numero", "url", "url-ftp", "url-javascript", "entidad-demasiado-larga"],
)
def test_documento_vehiculo_rechaza_datos_invalidos(cambios: dict) -> None:
    with pytest.raises(ValidationError):
        DocumentoVehiculoCreate(**{**DOCUMENTO_VEHICULO, **cambios})


def test_documento_vehiculo_exige_los_campos_obligatorios() -> None:
    with pytest.raises(ValidationError):
        DocumentoVehiculoCreate(tipo="SEGURO")


def test_documento_vehiculo_de_respuesta_suma_id_vehiculo_y_estado() -> None:
    documento = DocumentoVehiculoRespuesta(
        **DOCUMENTO_VEHICULO, id_vehiculo=ID_VEHICULO, estado="VENCIDO"
    )

    assert documento.id_vehiculo == ID_VEHICULO
    assert documento.estado.value == "VENCIDO"


def test_vehiculo_incluye_los_documentos_con_su_estado() -> None:
    vehiculo = VehiculoRespuesta(
        id=ID_VEHICULO,
        id_conductor=ID_CONDUCTOR,
        tipo="AUTO",
        patente="AB123CD",
        marca="Toyota",
        modelo="Corolla",
        anio=2020,
        tipos_serv=[{"tipo": "PASAJEROS", "habilitado": True}],
        documentos=[{**DOCUMENTO_VEHICULO, "id_vehiculo": ID_VEHICULO, "estado": "VIGENTE"}],
        habilitacion="APROBADA",
    )

    assert vehiculo.documentos[0].estado.value == "VIGENTE"
    assert vehiculo.documentos[0].id_vehiculo == ID_VEHICULO


def test_la_respuesta_no_revalida_el_esquema_de_la_url_ya_guardada() -> None:
    # Un documento guardado antes de restringir a http y https no debe romper las lecturas.
    from datetime import date

    from app.api.esquemas.documento import documento_desde_dominio
    from app.dominio.documento import Documento, EstadoDocumento, TipoDocumento

    documento = Documento(
        tipo=TipoDocumento.LICENCIA,
        numero="LIC-1",
        categoria="B1",
        fecha_emision=date(2020, 1, 1),
        fecha_vencimiento=date(2030, 1, 1),
        url_archivo="ftp://archivos.example/licencia.pdf",
        id=uuid4(),
    )

    respuesta = documento_desde_dominio(ID_CONDUCTOR, documento, EstadoDocumento.VIGENTE)

    assert str(respuesta.url_archivo) == "ftp://archivos.example/licencia.pdf"


@pytest.mark.parametrize(("suma", "cantidad"), [(1, 8), (16, 3), (-1, 2)])
def test_un_puntaje_inconsistente_se_informa_como_nulo_y_se_registra(
    suma: int, cantidad: int, caplog: pytest.LogCaptureFixture
) -> None:
    # Un dato corrupto de un conductor no debe hacer fallar la lectura de los demás.
    detalle = _detalle_de(suma_puntajes=suma, cantidad_calificaciones=cantidad)

    with caplog.at_level("WARNING"):
        respuesta = conductor_desde_detalle(detalle)

    assert respuesta.puntaje_promedio is None
    assert respuesta.cantidad_calificaciones == cantidad
    assert "puntaje" in caplog.text.lower()
