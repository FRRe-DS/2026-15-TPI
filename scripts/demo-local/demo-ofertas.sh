#!/usr/bin/env bash
# SOLO DEMO LOCAL: crea ofertas en las bases de M5/M6 y actualiza M3 por SQL.
# No usar contra entornos compartidos.
#
# Ofertas de demostración para conductor.m3.
#
# Uso:
#   ./scripts/demo-ofertas.sh seed     # crea 3 ofertas pendientes
#   ./scripts/demo-ofertas.sh reset    # borra las ofertas demo y deja DISPONIBLE
#   ./scripts/demo-ofertas.sh status   # muestra el estado actual
#
# Requiere los contenedores m5_mysql, m5_redis, m3-postgres-1 y, si está
# levantado, m6db. No imprime contraseñas.

set -euo pipefail

M5_MYSQL="${M5_MYSQL:-m5_mysql}"
M5_REDIS="${M5_REDIS:-m5_redis}"
M3_PG="${M3_PG:-m3-postgres-1}"
M6_PG="${M6_PG:-m6db}"

CONDUCTOR="a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0001"
CLIENTE="00000000-0000-4000-8000-000000000001"
VEHICULO="365655d8-335f-4b7f-ad14-dd7d1c2b6cf8"

# oferta|solicitud|tipo|origen_lat|origen_lon|destino_lat|destino_lon|origen|destino
DEMOS=(
  "9001|9101|AUTO|-27.4511|-58.9867|-27.4600|-58.9700|Centro|Aeropuerto"
  "9002|9102|MOTO|-27.4550|-58.9900|-27.4480|-58.9800|Plaza 25 de Mayo|Terminal"
  "9003|9103|AUTO|-27.4600|-58.9950|-27.4400|-58.9600|Costanera|Universidad"
)

log() { printf '%s\n' "$*"; }

M3_USER=""
M3_DB=""

cargar_m3() {
  M3_USER="$(docker exec "$M3_PG" printenv POSTGRES_USER)"
  M3_DB="$(docker exec "$M3_PG" printenv M3_DB_NAME)"
}

requerir() {
  for contenedor in "$@"; do
    if ! docker inspect -f '{{.State.Running}}' "$contenedor" 2>/dev/null | grep -q true; then
      log "ERROR: el contenedor $contenedor no está corriendo."
      exit 1
    fi
  done
}

guarda_redis() {
  local oferta="$1" segundos="$2"
  docker exec "$M5_REDIS" redis-cli SET "oferta:activa:${oferta}" 1 EX "$segundos" >/dev/null
}

borra_redis() {
  local oferta="$1"
  docker exec "$M5_REDIS" redis-cli DEL "oferta:activa:${oferta}" >/dev/null
}

solicitudes_demo_sql() {
  local lista="" item n s
  for item in "${DEMOS[@]}"; do
    IFS='|' read -r n s _ <<<"$item"
    lista+="'00000000-0000-4000-8000-$(printf '%012d' "$s")',"
  done
  printf '%s' "${lista%,}"
}

limpia_m6() {
  if ! docker inspect -f '{{.State.Running}}' "$M6_PG" 2>/dev/null | grep -q true; then
    return 0
  fi
  local solicitudes
  solicitudes="$(solicitudes_demo_sql)"
  docker exec -i "$M6_PG" psql -v ON_ERROR_STOP=1 -U m6 -d m6 >/dev/null <<SQL
DELETE FROM idempotency_keys k
USING trips t
WHERE t.request_id IN (${solicitudes})
  AND k.key LIKE '%' || t.id::text || '%';

DELETE FROM trip_event_history
WHERE trip_id IN (SELECT id FROM trips WHERE request_id IN (${solicitudes}));

DELETE FROM trips WHERE request_id IN (${solicitudes});
SQL
}

deja_disponible() {
  docker exec -i "$M3_PG" psql -v ON_ERROR_STOP=1 -U "$M3_USER" -d "$M3_DB" >/dev/null <<SQL
UPDATE conductor
SET estado = 'DISPONIBLE',
    destino_latitud = NULL,
    destino_longitud = NULL,
    id_viaje_activo = NULL,
    solicitud_viaje_activo = NULL,
    fecha_ultimo_cambio_estado = now()
WHERE id_conductor = '${CONDUCTOR}';
SQL
}

seed() {
  requerir "$M5_MYSQL" "$M5_REDIS" "$M3_PG"
  cargar_m3
  limpia_m6

  local item n s tipo olat olon dlat dlon origen destino
  local oferta solicitud json

  for item in "${DEMOS[@]}"; do
    IFS='|' read -r n s tipo olat olon dlat dlon origen destino <<<"$item"
    oferta="00000000-0000-4000-8000-$(printf '%012d' "$n")"
    solicitud="00000000-0000-4000-8000-$(printf '%012d' "$s")"

    json="{\"requestId\":\"${solicitud}\",\"clientId\":\"${CLIENTE}\",\"driverId\":\"${CONDUCTOR}\",\"vehicleId\":\"${VEHICULO}\",\"vehicleType\":\"${tipo}\",\"originLatitude\":${olat},\"originLongitude\":${olon},\"destinationLatitude\":${dlat},\"destinationLongitude\":${dlon},\"originAddress\":\"${origen}\",\"destinationAddress\":\"${destino}\"}"

    borra_redis "$oferta"

    docker exec -i "$M5_MYSQL" sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"' >/dev/null <<SQL
DELETE FROM ofertas WHERE oferta_id = '${oferta}';
DELETE FROM eventos_despacho WHERE solicitud_id = '${solicitud}';
DELETE FROM eventos_notificacion WHERE solicitud_id = '${solicitud}';
DELETE FROM historial_despacho WHERE id_solicitud = '${solicitud}';
DELETE FROM solicitudes WHERE solicitud_id = '${solicitud}';

INSERT INTO solicitudes (
  solicitud_id, cliente_id, cliente_email,
  origen_latitud, origen_longitud, destino_latitud, destino_longitud,
  tipo_vehiculo, estado, fecha_creacion, conductor_id, viaje_id, cuerpo_viaje_m6
) VALUES (
  '${solicitud}', '${CLIENTE}', 'demo@example.com',
  ${olat}, ${olon}, ${dlat}, ${dlon},
  '${tipo}', 'pendiente', UTC_TIMESTAMP() - INTERVAL 1 MINUTE, NULL, NULL, '${json}'
);

INSERT INTO ofertas (
  oferta_id, solicitud_id, conductor_id, estado, creada_en, vence_en
) VALUES (
  '${oferta}', '${solicitud}', '${CONDUCTOR}', 'pendiente',
  UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 24 HOUR
);
SQL

    docker exec -i "$M3_PG" psql -v ON_ERROR_STOP=1 -U "$M3_USER" -d "$M3_DB" >/dev/null <<SQL
DELETE FROM solicitud WHERE oferta_id = '${oferta}';
INSERT INTO solicitud (
  oferta_id, solicitud_id, id_conductor, tipo_vehiculo,
  origen_latitud, origen_longitud, destino_latitud, destino_longitud,
  estado, vence_en, fecha_alta
) VALUES (
  '${oferta}', '${solicitud}', '${CONDUCTOR}', '${tipo}',
  ${olat}, ${olon}, ${dlat}, ${dlon},
  'PENDIENTE', now() + interval '24 hours', now() - interval '5 minutes'
);
SQL

    guarda_redis "$oferta" 86400
    log "OK  oferta ${oferta}  solicitud ${solicitud}  ${tipo}  ${origen} -> ${destino}"
  done

  deja_disponible
  log ""
  log "3 ofertas pendientes creadas. Conductor ${CONDUCTOR} en DISPONIBLE."
  log "Para borrarlas: ./scripts/demo-ofertas.sh reset"
}

reset() {
  requerir "$M5_MYSQL" "$M5_REDIS" "$M3_PG"
  cargar_m3
  limpia_m6

  local item n s oferta solicitud
  for item in "${DEMOS[@]}"; do
    IFS='|' read -r n s _ <<<"$item"
    oferta="00000000-0000-4000-8000-$(printf '%012d' "$n")"
    solicitud="00000000-0000-4000-8000-$(printf '%012d' "$s")"

    docker exec -i "$M5_MYSQL" sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE"' >/dev/null <<SQL
DELETE FROM ofertas WHERE oferta_id = '${oferta}';
DELETE FROM eventos_despacho WHERE solicitud_id = '${solicitud}';
DELETE FROM eventos_notificacion WHERE solicitud_id = '${solicitud}';
DELETE FROM historial_despacho WHERE id_solicitud = '${solicitud}';
DELETE FROM solicitudes WHERE solicitud_id = '${solicitud}';
SQL

    docker exec -i "$M3_PG" psql -v ON_ERROR_STOP=1 -U "$M3_USER" -d "$M3_DB" >/dev/null <<SQL
DELETE FROM solicitud WHERE oferta_id = '${oferta}';
SQL

    borra_redis "$oferta"
    log "BORRADA oferta ${oferta}"
  done

  deja_disponible
  log ""
  log "Ofertas demo eliminadas. Conductor ${CONDUCTOR} en DISPONIBLE."
}

status() {
  requerir "$M5_MYSQL" "$M5_REDIS" "$M3_PG"
  cargar_m3
  log "== M5 ofertas demo =="
  docker exec -i "$M5_MYSQL" sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE" -t' <<'SQL'
SELECT oferta_id, solicitud_id, estado, vence_en
FROM ofertas
WHERE oferta_id LIKE '00000000-0000-4000-8000-00000000900%'
ORDER BY oferta_id;
SQL
  log "== M3 solicitudes demo =="
  docker exec -i "$M3_PG" psql -U "$M3_USER" -d "$M3_DB" -c \
    "SELECT oferta_id, solicitud_id, estado, vence_en FROM solicitud WHERE oferta_id IN ('00000000-0000-4000-8000-000000009001','00000000-0000-4000-8000-000000009002','00000000-0000-4000-8000-000000009003') ORDER BY oferta_id;"
  log "== Conductor =="
  docker exec -i "$M3_PG" psql -U "$M3_USER" -d "$M3_DB" -c \
    "SELECT id_conductor, estado FROM conductor WHERE id_conductor = '${CONDUCTOR}';"
}

case "${1:-}" in
  seed) seed ;;
  reset) reset ;;
  status) status ;;
  *)
    log "Uso: $0 {seed|reset|status}"
    exit 2
    ;;
esac
