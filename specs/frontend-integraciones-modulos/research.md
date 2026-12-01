# Investigación: cierre de integraciones del frontend de M3

**Fecha**: 2026-11-30

## Estado del repositorio y Spec Kit

- La app actual está en `frontend/`; usa Next.js, sesión de conductor en servidor, cliente M3, `USE_MOCK` y Vitest.
- La PR #143 contiene el flujo de demo login → disponible → oferta → viaje y ubicación; esto valida UX simulada, no el contrato real de M5/M6.
- `docs/contract/openapi.yaml` en el checkout es M3 3.0.1. Las tareas T733–T740 de Iteración 2 esperan una API anterior y nombran `POST /solicitudes/{id}`, que ya no existe.
- Spec Kit CLI `specify-cli` 1.4.5 está instalado con `uv tool` (Python 3.11.18); el repositorio se inicializó con la integración Copilot y scripts Bash.
- `.specify/` y `.github/skills/speckit-*` contienen el scaffolding y los comandos locales del proyecto. La constitución de Spec Kit refleja `docs/constitucion.md` sin enmendarla.
- Se generaron las tareas desde `specs/frontend-integraciones-modulos/` fijando `SPECIFY_FEATURE_DIRECTORY`, porque la rama actual corresponde a la PR de demo anterior y no al nombre de esta funcionalidad.

## Evidencia de contratos

- M4 1.0.0 identifica a M3 como consumidor de las escrituras de estado y ubicación; ubicación requiere timestamp UTC y M4 aplica TTL de 30 s.
- M5 1.5.0 define respuesta de oferta con IDs de M3, resultado únicamente `{repetida}`, y documenta al servicio M3 como caller. El `tripId` se expone en lectura de solicitud para roles distintos del conductor según la descripción actual.
- M6 1.0.0 define JWT de M1 con rol `DRIVER`, llegada, inicio con `verificationToken`, finalización con `distanceKm` y cancelación con motivo.
- M3 3.0.1 ya documenta que el frontend responde en M5 y que M3 almacena ofertas; el contrato exige las transiciones `OCUPADO` y `DISPONIBLE` desde la app.

Los detalles de rutas, cuerpos y errores están en [contracts/operaciones.md](./contracts/operaciones.md). Los archivos fuente consultados estaban en `~/Downloads`; no se copiaron como contratos canónicos del repo.

## Decisiones para el diseño

1. Todas las credenciales se mantienen server-side; Next actúa como BFF y valida sesión/pertenencia antes de una llamada a M5.
2. No se invoca M4 desde el navegador. El puente M3→M4 pertenece al backend M3 y se trata como dependencia verificable.
3. M2 no es un destino directo de la app; el perfil/calificación se consume por M3.
4. No se inicia trabajo real de M6 hasta acordar la credencial M1.
5. No se abre un viaje con un ID arbitrario ni con “el más reciente” cuando no puede demostrarse la relación con la oferta aceptada.
6. La UI web necesita definir entrada de QR y fuente de distancia antes de poder cumplir las operaciones M6 en modo real.

## No resuelto

Solicitar confirmación de M1/M3/M4/M5/M6 sobre identidad, permiso de respuesta, correlación de viaje y puente de ubicación. El usuario indicó que Brisa sugirió consultar a Santi; el repositorio permite identificar al colaborador GitHub `SantDella`, pero no se dispone de una conversación/app-session asociada para enviarle una pregunta privada. No publicar una pregunta en un issue sin decisión del usuario.
