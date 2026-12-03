# **Estrategia de Testing y Aseguramiento de Calidad — Módulo M3**

**Módulo M3 — Conductores y Vehículos \| Grupo 15**

**Versión del Contrato OpenAPI:** v3.0.1

**Fecha de actualización:** Diciembre 2026

## **Índice**

* [1\. Pirámide de Pruebas y Enfoque de Calidad](#bookmark=id.1ae2zwtkxz2p)  
  * [1.1 Distribución de Niveles de Prueba](#bookmark=id.85r3g0m8rvyi)  
  * [1.2 Diagrama UML de Arquitectura de Testing](#bookmark=id.x06xjrtu5a0)  
* [2\. Pruebas Unitarias del Dominio (pytest)](#bookmark=id.w2q59ww8jtrd)  
  * [2.1 Reglas de Elegibilidad y Vigencia Documental](#bookmark=id.xxoqp9gwnhi5)  
  * [2.2 Invariantes de Objetos de Valor y Máquinas de Estado](#bookmark=id.qu2d3leq1lb9)  
* [3\. Pruebas de Integración con Infraestructura Real](#bookmark=id.jz8dztdumy3j)  
  * [3.1 Persistencia Geoespacial (PostgreSQL \+ PostGIS)](#bookmark=id.pipvm3hebmgy)  
  * [3.2 Concurrencia y Bloqueo Pesimista (FOR UPDATE)](#bookmark=id.smcjytufvgk6)  
  * [3.3 Rate Limiting y Fail-Closed (Redis \+ Lua)](#bookmark=id.porv3ka4g169)  
* [4\. Contract Testing (OpenAPI v3.0.1)](#bookmark=id.440bw442413z)  
  * [4.1 Validación de Esquemas y Códigos de Estado](#bookmark=id.bnviw9fyt1vn)  
  * [4.2 Idempotencia y Procesamiento en Lote (M4 / M6)](#bookmark=id.8l7xwcg9i2wg)  
* [5\. Pruebas de Seguridad y Autorización (JWT / RBAC)](#bookmark=id.el7rhnrrx65b)  
* [6\. Pruebas End-to-End (E2E) del Frontend y BFF](#bookmark=id.ehdm9tiab4v)  
* [7\. Automatización en CI/CD y Métricas de Cobertura](#bookmark=id.ainubna2omzo)

## **1\. Pirámide de Pruebas y Enfoque de Calidad**

### **1.1 Distribución de Niveles de Prueba**

La estrategia de aseguramiento de calidad (QA) de M3 aprovecha el aislamiento de la **Arquitectura Hexagonal** para ejecutar una batería rápida, determinista y reproducible sin depender de *mocks* frágiles en la capa de infraestructura:

| Nivel de Prueba | Ubicación en el Repo | Dependencias | Tiempo Objetivo | Propósito Principal |
| :---- | :---- | :---- | :---- | :---- |
| **1\. Unitarias (Dominio y Aplicación)** | backend/tests/unit/ | Ninguna (100% en memoria) | ![][image1] | Validar las 7 reglas de elegibilidad, máquinas de estado, Value Objects y casos de uso con repositorios *in-memory*. |
| **2\. Integración (DB \+ Redis)** | backend/tests/integration/ | PostgreSQL 16 \+ PostGIS \+ Redis 7 | ![][image2] | Verificar consultas espaciales ST\_DWithin, índices únicos parciales, locks FOR UPDATE y scripts Lua de Redis. |
| **3\. API y Contrato (OpenAPI v3.0.1)** | backend/tests/api/ | httpx.AsyncClient \+ FastAPI ASGI | ![][image2] | Validar esquemas JSON, códigos HTTP (200, 201, 401, 403, 409, 422, 429, 503), RBAC e idempotencia. |
| **4\. Frontend / E2E** | frontend/tests/ | Next.js \+ Proxy BFF | ![][image2] | Verificar flujos de sesión con cookies HttpOnly, carga documental y panel de auditoría administrativa. |

### **1.2 Diagrama UML de Arquitectura de Testing**

**Recurso visual para exposición:** `diagramas/m3-arquitectura-testing.png`

![Arquitectura de testing — Módulo M3](diagramas/m3-arquitectura-testing.png)

*(Nota: El diagrama ilustra cómo los tests unitarios inyectan adaptadores en memoria sobre los puertos de app/aplicacion/puertos/, mientras que los tests de integración y contrato ejercitan el stack real PostGIS \+ Redis dentro de transacciones aisladas con rollback automático).*

## **2\. Pruebas Unitarias del Dominio (pytest)**

### **2.1 Reglas de Elegibilidad y Vigencia Documental**

El motor EvaluadorElegibilidad (app/dominio/servicios\_dominio.py) es testeado exhaustivamente mediante parametrización (@pytest.mark.parametrize) cubriendo tanto caminos felices como cada condición de borde:

* **Licencia de conducir:** Licencia inexistente, estado pendiente o rechazado, y licencia vencida en la fecha exacta de evaluación (fecha\_vencimiento \<= hoy).  
* **Vehículo activo:** Conductor sin vehículos registrados, o con vehículos registrados donde ninguno tiene es\_activo \= True, o con vehículo activo no aprobado.  
* **Documentación vehicular:** Falta o vencimiento de cédula verde, VTV/RTO o habilitación municipal.  
* **Póliza de seguro:** Ausencia de póliza vigente o fecha de inicio futura (fecha\_inicio \> hoy).  
* **Calificación mínima operativa:** Verificación del umbral mínimo de reputación requerido para mantenerse habilitado.

### **2.2 Invariantes de Objetos de Valor y Máquinas de Estado**

* **Value Objects (objetos\_valor.py)**:  
  * Coordenada: Rechazo de latitudes fuera de ![][image3] y longitudes fuera de ![][image4].  
  * Patente: Normalización automática (mayúsculas, eliminación de guiones/espacios) y validación de formatos Mercosur (AA123BB) y anteriores (AAA123).  
* **Transiciones de Estado Operativo**:  
  * Verificación de la máquina de estados del conductor: un conductor con habilitado \= False no puede transicionar a disponible ni en\_viaje (lanza ConflictoEstado).

## **3\. Pruebas de Integración con Infraestructura Real**

### **3.1 Persistencia Geoespacial (PostgreSQL \+ PostGIS)**

Para evitar falsos positivos derivados de simular SQL con SQLite, las pruebas de integración corren contra una instancia real de **PostgreSQL 16 \+ PostGIS 3.4**:

* **Aislamiento transaccional:** Cada test abre una transacción externa con SAVEPOINT y ejecuta rollback() al finalizar, garantizando cero contaminación entre pruebas.  
* **Precisión geodésica (ST\_DWithin):** Se insertan conductores con coordenadas conocidas (ej. Plaza 25 de Mayo y puntos a ![][image5], ![][image6] y ![][image7] en Resistencia, Chaco) verificando que GET /conductores/elegibles filtre exactamente dentro del radio solicitado y devuelva resultados ordenados por distancia ascendente.  
* **Unicidad parcial:** Intento de activar un segundo vehículo para el mismo conductor sin desactivar el primero, verificando que la restricción uq\_vehiculo\_activo\_por\_conductor impida duplicados.

### **3.2 Concurrencia y Bloqueo Pesimista (FOR UPDATE)**

Se ejecutan pruebas asíncronas concurrentes (asyncio.gather) simulando dos peticiones simultáneas sobre el mismo conductor\_id (por ejemplo, M4 intentando asignar un viaje mientras un ADMIN inhabilita al conductor):

* Se comprueba que el bloqueo SELECT ... FOR UPDATE serialice ambas operaciones y que el resultado final mantenga consistencia estricta sin *race conditions*.

### **3.3 Rate Limiting y Fail-Closed (Redis \+ Lua)**

* **Ventana deslizante:** Envío de ![][image8] solicitudes consecutivas dentro de la ventana temporal configurada, validando las respuestas 200 OK hasta el límite ![][image9] y 429 Too Many Requests (con cabecera Retry-After) en la petición ![][image8].  
* **Pseudonimización:** Inspección directa de claves en Redis (KEYS m3:ratelimit:\*) confirmando que no existen IPs ni usuario\_id en texto plano, sino digests HMAC-SHA256.  
* **Simulación de caída de Redis (Fail-Closed):** Cierre temporal del cliente Redis durante la prueba verificando que los endpoints protegidos respondan **503 Service Unavailable**.

## **4\. Contract Testing (OpenAPI v3.0.1)**

### **4.1 Validación de Esquemas y Códigos de Estado**

Dado que M3 es consumido por múltiples equipos (M2, M4, M5, M6 y el Frontend BFF), la suite valida automáticamente que las respuestas de FastAPI respeten el contrato publicado en docs/contract/openapi.yaml (v3.0.1):

* Tipos de datos estrictos (UUID v4, fechas ISO-8601 UTC, decimales de calificación).  
* Formato homogéneo de errores de dominio (detail, codigo\_error, request\_id) ante códigos 400, 401, 403, 404, 409 y 422\.  
* Rechazo automático (422 Unprocessable Entity) de campos no declarados en los payloads de entrada (extra="forbid").

### **4.2 Idempotencia y Procesamiento en Lote (M4 / M6)**

* **Calificaciones idempotentes (POST /conductores/{id}/calificaciones):** Envío duplicado de una calificación con el mismo viaje\_id verificando que el segundo llamado retorne éxito idempotente sin recalcular ni duplicar el impacto en calificacion\_promedio ni total\_viajes\_calificados.  
* **Consultas en lote (POST /conductores/ofertas/lote):** Verificación de respuesta determinista ante listas con IDs válidos, IDs inhabilitados e IDs inexistentes sin fallar toda la petición.

## **5\. Pruebas de Seguridad y Autorización (JWT / RBAC)**

La suite de seguridad (backend/tests/api/test\_seguridad\_rbac.py) verifica sistemáticamente la matriz de permisos:

1. **Tokens inválidos:** Ausencia de cabecera Authorization, firma adulterada, algoritmo no permitido (none) y token expirado (exp en el pasado) ![][image10] 401 Unauthorized.  
2. **Escalada vertical de privilegios:** Token con rol CONDUCTOR intentando invocar POST /conductores/{id}/habilitacion o PATCH /documentos/{id}/verificar ![][image10] 403 Forbidden.  
3. **Escalada horizontal (BOLA / IDOR):** Conductor A intentando consultar o modificar perfil, vehículos o ubicación del Conductor B ![][image10] 403 Forbidden.

## **6\. Pruebas End-to-End (E2E) del Frontend y BFF**

En el subproyecto frontend/ se validan los flujos críticos de interfaz y del intermediario BFF (/api/proxy/\[...path\]):

* **Gestión de sesión segura:** Verificación de que el token JWT viaja exclusivamente en cookies HttpOnly y nunca queda expuesto en localStorage ni en el árbol DOM.  
* **Flujo completo de alta y habilitación:** Registro de conductor ![][image10] carga de licencia y vehículo ![][image10] aprobación por perfil ADMIN ![][image10] habilitación efectiva y cambio de estado a disponible.

## **7\. Automatización en CI/CD y Métricas de Cobertura**

Cada *Pull Request* y *push* hacia las ramas principales dispara el pipeline de verificación en **GitHub Actions** (.github/workflows/deploy-azure.yml y workflows de CI):

* **Servicios efímeros en CI:** Levanta contenedores de servicio postgis/postgis:16-3.4 y redis:7-alpine antes de ejecutar la suite.  
* **Análisis estático y calidad de código:** Ejecución de ruff (linting y formato), mypy (chequeo estático de tipos) y verificación de sincronización del contrato openapi.yaml.  
* **Umbral de cobertura (pytest-cov):** Se exige una cobertura mínima global superior al **85%** y del **95%+ en app/dominio/**, bloqueando el despliegue a Azure Container Apps ante cualquier regresión.

[image1]: <data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAASCAYAAAApH5ymAAAAw0lEQVR4XmNgGAWjYBSMgsEBZGRk9OTl5bcD8XVZWVk3dPmBBMxAR3kD8XEgtgLx0RUMCBAXF+cGOihZTk7uGRAvQpcfUCAtLS0MdNxLIO4DYkl0+YEAjMBQ2gXEt4DpKwLIZ0VXMKBAQUFBABhSD4CO82MYLGkMHUhJSakDHbkOlOaADk1Clx80AJTmgHgqENeA0iK6/KABwJAsg2aUuUCsiC4/2ACoLDwOdPQZUJkI4qMrGBQAlE6BjlwIxA3ocrQCABAzIGh2GpQMAAAAAElFTkSuQmCC>

[image2]: <data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADEAAAASCAYAAADypDaEAAAAxklEQVR4XmNgGAWjYBSMglEw0EBGRkZPXl5+OxBfl5WVdUOXH+yAGehwbyA+DsRWID66gkELxMXFuYGOTpaTk3sGxIvQ5Qc9kJaWFgZ64CUQ9wGxJLr8YAWMwNDeBcS3gOk9AshnRVcw6IGCgoIAMMQfAD3gxzCU0jw6kJKSUgd6ZB0oDwA9k4QuP6QAKA8A8VQgrgHlDXT5IQWAMVIGzdxzgVgRXX4oAlBdcRzosTOgOgPER1cwZAAo3wA9shCIG9DlBhIAANKUIGhyIqynAAAAAElFTkSuQmCC>

[image3]: <data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAE4AAAAWCAYAAABud6qHAAADyUlEQVR4Xu1YS2tTQRSe0gYUn4mpaZpkEkQXLkSwqAiiIFUQ7MIqKNTXzh8gWhQp7nTdZVXEVYtFcFFRsAuxC8EuBLEuquIDUVxUsWA34uP7es/cTA9J2tjGW2o/OMw9Z86ZOfPded1rzCIWEQny+Xyakslk1kCt0/X/AepTqdRaIIXnmK4sC5D2xlrbg/JsoVBYousXOjDm1Rj/FcgopEXXlwWcb2rbbME3iBexhSXUel0viGWz2Q300xXVgm2grYypMGMkpx1cXaZETuDhTqTENTU1FZDcO7YLeQV5on1gOwAZgwzA9zrKvng8vkr7TQeQlUDsLfaFdp6ifAnbbu3HnFD3HNIDGaKf9rFREpdOp/Nob9QjIQb9BvbPrO8H249cLnfKyJ4KfZh+9Pf9KoF9IGaQ/YmpDs/nQeBX348zjaSB0KViqod+mWT6fpERh3bWIelPJEXZW2B/2NjYuNzT7/r7KWxtsP1G2V2MLA/4xSHDjIF0ODuXIWe7LFvDPtk3fMeK0YEfbCPNzc1JZ4uSuBbId0oJ+xiS3UidA9V9ulif4EpwBAnZbdoOWyt1Ky+TtmJ0QKjkGhI1X4mbwNLcKnqn7tPFChncvCtiOuIg7dT9dovR4UycEhslcW6p/vLtJMxPEmW37rNa4qy3VFGednbupdA/QDrFr5X5/BPiuPfIm5uR+LH6cBD9PpPnIGhDzDXdJxO2VRBH6MNB9D7Ef7ZCJva6/SSI7fqxNSEO+nHI+xnKaz+WkOvIOOtRPoZ0UMds2Cztz3qpOvA6Av9eyWWEfTEnEsZ6v10/ribEzQWYGG/kfJbkwxNMBjelTy5n2CYgQ8lkcoVfNxO4z0WSLuRPHkS2zOHAPtif23fFNzriEonESve2HZB0O/q45HQ874QM4n61zLO56wjvcnXOXgm8l8F/L8r1zuZeAB4bqNviXjgeBprwEHnrri3iGx1xSPwCCTAyeDwfsuqUJWD7Cd8jnv6I4vZGd/9iWxxgGOiBL0Tqb1MHCdvQxhfIOd+PxML20RQv15MXZdi3+36REsfDAHhhg0+bARssvxPaDz4XId9Q15UPli5v9uHMMcGyO0OCrbq8Oshh8MAGn1D97IvtmhJfH7DvgfTiZR2F31X6GjWzbZTEEVyCaPMkktznL0cN7Hk5+B0mcabER7eggQPVRg8x9LMLpB+Ufa4smE+lvCInbi7Bf2ScTdpeCywo4pDbMUiXttcCf0NcP5bLvPsDzOuL/qtSI0z+AQYH96olzl1m+0qt/YUO+e3EA+YZ9spNul7jDyURWAGBAXosAAAAAElFTkSuQmCC>

[image4]: <data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGIAAAAWCAYAAAA7FknZAAAEoUlEQVR4Xu2ZXYhVVRTHz2UcMJLyTs7HnY9zprAHBTU/ChRJECnEiqhAQfwAHwzxTVBGfBBERHwQ8SEwYpQIQSPtQSQQEYMe6kGQhglzoAZfGhGZAYUUHX//uWvbbt9z75wr41wv3j8s9t1rrb3P2vu/zv44N4oaaKCBFLS1tbUnSVJQSbU5tDeQHa2trbM0lxKqudBeEXEc30D6kWMdHR29ob2B7Oju7l7LPJ6AiHMiJbRXBA3PV90oIzo7O3taWlpeC/UOvb29swl6CeXM0OahCZ/l7e3tbVG1WVaKHON9K1R60LNcRjeFRg/N+KxQ/KFB4BlLq57T50GElrmenp4jBPuA/j8O7WROC/ozehvx+YbyPnIY/SuB3yr0f1qWXaMcoN93fZ+MyNHXXL359DMaGgX1i+0P5IqehfyD/0fR/8nP4bce/R2LW6vJ1XAlqTkRylr6e2QT+4hgx+MUItD9hPRFlnU2SRrUV1RnmO492t9Fd8iaNcdFQu5aPRPoZ4HiQMYsnnuhD/rFej7lClO5Cb9H+Ynn9zm6h+i2qp7P51+nfgn9oPMR4loT4WCbljIrlQj0I0zQ275Ofpqsrq6uRZTzqN9BfkPyzoelbg71gbjy8pKKpLjk/F2GCMV6LgoOK/ie0kSTYK9SrkEeI99HliyCF+vTOOM6ImJcWQQZC02lDDygNmqrNuYzUXftXL/aFJ0uKyoRocm1WE+5PY2EeIP6r8ge89njfPy2rl8lkNPVExGDNtHjEHCccht+t/i9THY3aPWRRgT27f/1lg1uwtKI0PIT21KKjPI7T/kdclHLj3xEgOzliEC/xunqhgiy5x30wzZwybVCoZA4ewYiJrK0GngTVkIEyGHb6ZGhuI/6h4cMRDwd55QQoaOkdZ5JopRj3mREoDuLXOVZHZTz5WcyCEnd002EEgPbX9j22/hHXUyxHSCmnQg6XYduCBnOIpo4vz9hEiJ0lh/yj3zUd+P7wPz3x9NMBLrfkf7INmuNCd8fLIZ/keXxdBMxFahEBLo3kYO+zvSrbdAX1MYmoRwRIbmTwpuwEiL0XPQrA3UTukM2hu0i336XI2Kp09UFEQoS/We+TvDaXLAj7Bi+AzqyOh9dFNENYZvnt82CSkSgu5X2ZitW+YsIndQ0HsXnfwlwsfpxvjBEaONNirdTEbEpMGtp0qVovX6bTtnXh/+g27TdSUZ6r12fdFbXBVLne12oJpYPp09BzvaBEfzvR8G+pj6QG7pYOp1u//hfRn8isiWL+i4932IXdMnsR267dkJcayIsq5U1JRJ7bwb1fXHxcvQzg9pLeRPdL8GnAt0tdmjikC+Qr+33Zs9H8WvZUF+py1VSfBPS4lGmTywndmgQodqnTifFo+sYzz8SfHbRxB9WHNg2UP6I3wiy2vOpPRHVQOdzBvMBg9iYFJeaktOXYBerLfLVGxDaBdofLEdEFcgpEXjOp+rL/hZIhT5mKm58349S/jqoKyKmEozhWyPzhcDLTMTJyPv+U2s8ExFk0kVtUvX6D51/Wqk1bI8ssGR9WDURsHc9Ll7OruuTcWhvIDsg4Euby+Fy+1mIJ/J00Gs5HOdoAAAAAElFTkSuQmCC>

[image5]: <data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADUAAAAWCAYAAABg3tToAAAC0UlEQVR4Xu2WP2gUQRjF9wgHioqe3r/cn91DtAgICqIiiDYiWGijlYV2CmKlRRCtbEUQO2MgpEgVEEQEixTBFIopgkWwScCIjYUGxAhGov7e3Qz33ZjLCeYCwj14zMybN9/ON7Mzu1HUQw89dAt9YbtarZYoU4Ee1Wq1HZVKZS/VdNjnkSRJPzxaKBTy0Soxuo5cLreVCSzDV3EcDzl+hSMksMn7qBfxPIYf6XsCP1G/FgULQsIn0GcUx5WzLNAh6+k6XFK/LJnEXSa32Xsymcx2JjcBp4vFYk4avnO0f1De8D7GHKa9GDUTTbvkpG0clBQPPhPqFkzqmRKAx6xO+4EWwXkGtHtK3HpKpVJWuwV3W72r+MukFvAswYNWpz3ok1IMt9OT1uPehEl28bTVQ8in8+rb+Xy+ELWe2z6dUetpCwXjdTvLQ49o5fW6MHiL9biE2ials+fr7ZKi/4rVPZLGpbKgsXhGdf4op+FnuIJ+S/OhPg/f016mnAvjtMDt1Af4kID7yuXyfg2mPOA9nZJyMTolNWh1g/oOuLHv8I2zwDt1pqk/R/tO+VQ+md3iL+mcB3HWhibhHqLbrdtJ1eHiT2Wz2W1Gq8e0Y6ln4sZOtsylIwg05iY4RjO1UUnJJ7/R/kjKxGufFJ2XMd2OzEcSbdRP0AX554tC/VYPsW5JeQN8wxna5XUGTLgJDvs2/AlPNkfXd3TYJ6WzSP0Lnlnr0S2GNk/fgNVDrFtSgj6YcI+RUi7QUOSuVCZcQXuL9sIfUH9g4X0/ULco7RXFcJJe3ZtOWwvy6UP+0l3lQpr2Pc2FuHe8keeW0WbQjnttVSSNX59xJQKnwj8KQbchfXPwNf3XGbNIfSS4/lP0XUV/BM+78hu8aDwtSMyV7hk3X3/LC0nzAvPUuP4wZh1afSZzimCX4rXf/bRWSBPmT6EadnoohmIpZvjN66GHHv4v/AbF1BQp//BMYgAAAABJRU5ErkJggg==>

[image6]: <data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADsAAAAWCAYAAAB+F+RbAAACbElEQVR4Xu2WvWtUQRTFd9EtRBsju4v78bZQ/EJRMWCnnaQwfQoLsfFPULC0FLQRInYKgrJBkKSQYJGQyspGiIQENZAIEbHSwpDE3zF3wuTuvnysyaLwDhxm5s6dufe8mXffy+UyZMjwvyNfq9WOemMaqtXqoXK5vN+Z99Tr9YqzraHRaNxPkmSWdgEe9vPdQJ4ETsFXJPDJT6YB/1twCb6Fj+Eb1v+iHfS+ATzMi/jc0bquiyX4GUv4J8FX4GfvkwaJtTVr5FTvsec+7xtDIhWn62IDSPwC/LFdsaK3b4ZMbHuohvTQFjQolUrlYrF4IJ5X3RDVj+wb42/EViqV48nqO3utTcFqgRfLukE4K2KbhOfp36RdUU4Ivkz7AM7DZfgcHmT+o61RnZhG9Dkfqy2SDsXi/wW+JNBZxuNwhvFJ7xvDi1WSrPvG+z6AsCqmgk4Q2wRcTFYL4FXseXzu2kMYD7UB22ls37G9juOkohOxHkqQ9WNKxs/FCGK5ESeI2aT/MGdXNQZzT0xYf2Trlw0+C7Yo7tZy3wmxYC97DG1VLL5TcJn+JKdb834bidVcsO26WK5OryX8NC4aIcHY1yOIZY8b+N+25Fu+zf+M2MS+sbRfOZVjsm33Gsvf3s1RuOT9dkusSnwfGyyyYEFj76AAcWCqbon+BKdzxVxUPK6bT8spxcDvCD5zVowE/cE9gsPxrybjF9pPhUs+ovoWoxn8tA+2d5Z7Ouwp/xHiOOau53tsH8IpCqqisjE3In+dzmZ/UOG0AjUOp+Vs6/7OErt1zqZP37r9Gi7vnUYBgZeUsD76fjJDhgwZOsFvtIUI3inI+zYAAAAASUVORK5CYII=>

[image7]: <data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACsAAAAWCAYAAABZuWWzAAACI0lEQVR4Xu2VsUtbURTGX4gRiw4FiekjyXvxH5Cq4BAcHFoo2FRcirR7l04dxNJBpLtLEAXBITgI0iH9C5qtQwd3UahSEHRwqQ4tpv2dvHvl5Db6EKyivA8+zj3fPefe807uvfG8BAnuJlIwrYVcLtebz+f7tabB/EAQBPvwJ6y58/8N2Wy2z2xah6thGK7BX8Vi8YUba1EoFB4Q+4m4PzderGyqSQHPvajjF4KYyq0Uy4ajrh6H+1xs2t6BUqnUQ54vVs/LPUB7qLR/IcVyBsdYYBIus3nVcy5cJ7jFYr8F0aWzlDtQVcdrD27IHPYQ25SLzHhW5vB/wDM+quDudQ5zZr8TOO/7foh9CddlITdWwy2W8Vvjf8aWpZPSKcbDaLvwhPGISc/gb+J/wb73THNo2jO0JS/mvrRBFpYvJXHQnbPQxVLYY16PKTdGYJrRkDW1jj9HzgetEedLrORo/VKQcMBiTfjEnbOwxYbRr3IEV5C73LjLihVqLa7YFF/3jqQ3Wgyj8yVdq2hdQ3V2F1vGnnV6m6+tWLVQHbfb6rIw/A3HVXgbVLGtDRkfM96Wc6/jrq1YAQlPuQiPrG/+nTp2SYP5GSkWLuJmZA0pFjbRZu3TJBcN/yv6qUpP4y+wxkfJtSJ7DxG7hc2r2DakgujZqBG4ht0JYv7BTAek0HOa/DhNnqiKdNnRX8GG1iTX3bcF+Xq+Zpqg19gJdz5BggRXx19kVslk5tqB/AAAAABJRU5ErkJggg==>

[image8]: <data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADYAAAAWCAYAAACL6W/rAAAB+klEQVR4Xu1WPUvDUBS1oCD4RWra0KbNaweHgl/g5OAsDoqIg9AfoIOTP0D6G7SDCCK66OCmFFEQwUVcOnZyESdBnBwUtZ5LXurz+VqTVFORHDi89p57b955uSRpawsRIkRgSKVSU4yxS8uybsAL/B8W9XQ6PYH4Abjp0DTNUTEnKGCfiWg02ivHlYCRIWx2HtxAYRXcQ7hd0E3E8uAZcl5hdDaZTOpCi18HDrIf117FHp6xTst6Q6BgDXxD8QM2P6jQF6EV5bgb4HAGDMPokuPfgWpw3X3whQ6VDt6TMRTkwBK4zO9aJR6PG46OZhrXc2KdW+Cg1tFjTI67RSwW68a1z/0Yy9Mdw5rFeksNsJkFR6dNgadkUKxzi5YZ46by+BnBWuQNjh3dMS6UeEJLjMljhnUcfCLylAhytrlxX2iJMdXdoDGkJsweTRrDI13Xe8ScekBNQsEt9JxUxBNyvQq+jAljWAM9OBCrMPth8sV4PWQymU7Lfh9+IrMn4E6Og9dyDxU8G0OSBp7gPTGi0ArgFXiIhnOy7gWBjyLjj3kyqNCyvNE95cm6FwRtrAOJZSTuaprWJ4sEGiHL5Rg2QrPG+NdPmYyh15Ks18A+nnxVhyhYUeSVEJ+R417RjDHU7Yj7JCL26Lffj6IZY38aMFWgj205HiLEP8U7gNKvVycyfswAAAAASUVORK5CYII=>

[image9]: <data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABMAAAAWCAYAAAAinad/AAABO0lEQVR4Xu2SvUoEQRCET9DAQGRhWYP9GQwFfwKjewQzEQPhHsDkIp/AZ1ADMRFMTAzlFAVjMTG8XMyNDUS/WmZ0rm+8xMTgCoqZ7aru6Z6dTmeKP6Gqqi3n3GPTNC8i3+vWQ/wKnsW0nhYkryHuwlOKfsJLwrOxh1gPPuD5qOv6GG7H+hgwHpFwA98wryb0fbQTtjNWGwGmFTggIfPdDYuiWAq6jw/ki/OS0BjqTHvWVxWku72gE9uE9yr6k/UL/Ig97TWKihG75T7nfez7sImwI7B24btn13vOw2ETkTpVI/ruNPIy63We5wuxJ4l4xABdPrGhCsK+PSwJjQjvyrLcSGiHvrsn1h2rj8FFTyKhabz2z8pndYs5TM8kXGRZtmhFwfmfYeMjCCZ/aksu/cD69DTUuY1P8Y/wBaRvWhMQIWIQAAAAAElFTkSuQmCC>

[image10]: <data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABUAAAAVCAYAAACpF6WWAAAAj0lEQVR4XmNgGAWjYGCBlJSULBB0KygocKDLkQ0EBQX55eTkNsvLy2uiy1EExMXFxYCG7kcXpxjIyMiYAbEKujgciIqK8gBtliQVA4PhETB8k4CGc6KbSRYABgE30OA+qhkIBCxAA6cCaUZ0CbIB0NuuQLwaXZwSwAI0cCHQ2x7oEpQAVqCBQgzU9PooIAgA12wU2WwHrn0AAAAASUVORK5CYII=>