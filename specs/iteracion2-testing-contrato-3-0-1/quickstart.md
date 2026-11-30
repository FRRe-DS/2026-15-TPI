# Validación: Cierre de la verificación del contrato 3.0.1

Comandos para ejecutar las pruebas de esta funcionalidad en local y reproducir CI.

## Requisitos

- Python 3.12 y `uv`.
- Docker Desktop encendido para integración (Testcontainers) y E2E (Compose).
- `dev` con el contrato `3.0.1`, migraciones `0002`–`0004` y seed.

```powershell
cd backend
uv sync --all-groups
```

## Contrato (Acción 1)

No requiere Docker.

```powershell
cd backend
uv run pytest tests/contrato -q
uv run pytest tests/api/test_paridad_rutas.py tests/api/test_main.py -q
```

Validar el YAML directamente:

```powershell
uv run python -c "import yaml; from openapi_spec_validator import validate; validate(yaml.safe_load(open('../docs/contract/openapi.yaml', encoding='utf-8'))); print('OpenAPI 3.0.1 válido')"
```

Resultado esperado: 19 operaciones, sin `POST /solicitudes` ni `POST /solicitudes/{id_solicitud}`, versión `3.0.1` y catálogo de errores completo.

## Integración HTTP → PostgreSQL (Acción 2)

Requiere Docker. Cada sesión levanta un contenedor PostgreSQL efímero y aplica las migraciones.

```powershell
cd backend
uv run pytest tests/integracion/solicitudes tests/integracion/calificaciones -q
```

Resultado esperado: lote persistido completo o rollback total, reenvío idempotente, conflictos `409`, calificaciones con totales actualizados una vez y promedio con dos decimales.

## Concurrencia (Acción 3)

Requiere Docker.

```powershell
cd backend
uv run pytest tests/integracion/concurrencia -q
```

Resultado esperado: una sola fila por clave, totales actualizados una vez y ningún cambio de estado perdido. Repetir dos veces para comprobar determinismo:

```powershell
uv run pytest tests/integracion/concurrencia -q --count=2
```

> Si `pytest-repeat` no está disponible, ejecutar el comando dos veces a mano.

## E2E con Keycloak (Acción 4)

Requiere el Compose levantado y las variables del `.env` raíz.

```powershell
copy .env.example .env
# Completar KEYCLOAK_M3_CLIENT_SECRET, M3_OPERADOR_PASSWORD,
# M3_CONDUCTOR_PASSWORD y M3_SERVICIO_PASSWORD.
docker compose --env-file .env up -d --build
docker compose --env-file .env ps
```

Ejecutar:

```powershell
cd backend
uv run pytest tests/e2e -q
```

Resultado esperado: tokens reales para `servicio`, `conductor` y `operador`; camino feliz de lote, calificación y `OCUPADO`; `403` en las escrituras no permitidas. Sin tests omitidos.

Bajar el entorno:

```powershell
docker compose --env-file .env down -v
```

## Fuera de esta suite: frontend

El ajuste de la pantalla `/solicitudes` y del cliente de API corresponde al grupo Frontend. Testing no ejecuta `npm` en esta funcionalidad. La API que la app usará después del ajuste (`PATCH /estado` con `OCUPADO`) queda cubierta por la integración PostgreSQL y el E2E.

## Suite completa como en CI

```powershell
cd backend
uv run ruff check .
uv run ruff format --check .
uv run pytest --ignore=tests/e2e --strict-config --strict-markers `
  --cov=app --cov-report=term-missing --cov-fail-under=65 -rs
```

En CI, los jobs `contrato`, `test` y `entorno` ejecutan estas suites. No se agregan jobs nuevos.

## Resultados esperados

| Acción | Comando | Resultado |
|---|---|---|
| Contrato | `pytest tests/contrato` | 19 operaciones exactas, versión 3.0.1, ejemplos y catálogo completos |
| Paridad | `pytest tests/api/test_paridad_rutas.py` | 19 pares y rutas retiradas en 404 |
| Integración | `pytest tests/integracion/solicitudes tests/integracion/calificaciones` | Persistencia, idempotencia y conflictos correctos |
| Concurrencia | `pytest tests/integracion/concurrencia` | Sin duplicados ni cambios perdidos |
| E2E | `pytest tests/e2e` | Camino feliz y `403` por rol con tokens reales |

## Problemas frecuentes

- **Docker apagado**: integración y E2E se omiten. Encender Docker Desktop; en CI un skip hace fallar el job.
- **Keycloak rechaza el password grant**: revisar que las contraseñas del `.env` coincidan con las del realm y que el cliente `m3-api` tenga el secreto correcto.
- **PostgreSQL con datos de una corrida anterior**: bajar el Compose con `down -v` antes de repetir el E2E.
- **Rate limiting**: usar tokens autenticados; el límite anónimo es 60 por ventana.
- **UUID hardcodeados**: leer las constantes de `infra/seed/cargar_datos.py`.
