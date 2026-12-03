import json
from uuid import UUID

from app.dominio.evento_viaje_m6 import TipoEventoViajeM6
from app.infraestructura.m6.consumidor import parsear_evento_m6


def test_parsea_event_envelope_m6_con_payload():
    cuerpo = json.dumps(
        {
            "eventId": "11111111-1111-1111-1111-111111111111",
            "eventType": "TripCreated",
            "eventVersion": 1,
            "occurredAt": "2026-10-08T12:00:00Z",
            "tripId": "22222222-2222-2222-2222-222222222222",
            "correlationId": "corr-1",
            "payload": {
                "requestId": "33333333-3333-3333-3333-333333333333",
                "clientId": "44444444-4444-4444-4444-444444444444",
                "driverId": "55555555-5555-5555-5555-555555555555",
                "vehicleId": "66666666-6666-6666-6666-666666666666",
                "vehicleType": "AUTO",
                "reservationId": None,
            },
        }
    ).encode()

    evento = parsear_evento_m6(cuerpo, routing_key="trip.created")

    assert evento.event_id == UUID("11111111-1111-1111-1111-111111111111")
    assert evento.tipo is TipoEventoViajeM6.TRIP_CREATED
    assert evento.trip_id == UUID("22222222-2222-2222-2222-222222222222")
    assert evento.request_id == UUID("33333333-3333-3333-3333-333333333333")
    assert evento.driver_id == UUID("55555555-5555-5555-5555-555555555555")
    assert evento.vehicle_type == "AUTO"


def test_parsea_trip_cancelled_payload():
    cuerpo = json.dumps(
        {
            "eventId": "11111111-1111-1111-1111-111111111112",
            "eventType": "TripCancelled",
            "eventVersion": 1,
            "occurredAt": "2026-10-08T12:10:00Z",
            "tripId": "22222222-2222-2222-2222-222222222223",
            "payload": {
                "requestId": "33333333-3333-3333-3333-333333333334",
                "clientId": "44444444-4444-4444-4444-444444444445",
                "driverId": "55555555-5555-5555-5555-555555555556",
                "cancelledBy": "CLIENT",
                "reason": "OTHER",
                "previousState": "PENDING_ARRIVAL",
                "requiresRedispatch": True,
                "secondsSinceCreation": 120,
            },
        }
    ).encode()

    evento = parsear_evento_m6(cuerpo, routing_key="trip.cancelled")

    assert evento.tipo is TipoEventoViajeM6.TRIP_CANCELLED
    assert evento.driver_id == UUID("55555555-5555-5555-5555-555555555556")
