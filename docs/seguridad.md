# **Seguridad y Control de Accesos — Módulo M3**

**Módulo M3 — Conductores y Vehículos \| Grupo 15**

**Versión del Contrato OpenAPI:** v3.0.1

**Fecha de actualización:** Diciembre 2026

## **Índice**

* [1\. Modelo de Seguridad Zero-Trust y Defensa en Profundidad](#bookmark=id.g4w7qu188unt)  
  * [1.1 Perímetros de Confianza](#bookmark=id.b0rq0xbmvfvm)  
  * [1.2 Diagrama UML de Secuencia de Autenticación y Autorización](#bookmark=id.dwflhz7r0d09)  
* [2\. Autenticación Federada mediante JWT](#bookmark=id.ma5wohu346io)  
  * [2.1 Estructura y Validación de Claims](#bookmark=id.4a9rcct710im)  
  * [2.2 Soporte de Firmas (RS256 / HS256) y Rotación](#bookmark=id.eaohxsu7n5bl)  
* [3\. Control de Acceso Basado en Roles (RBAC) y Propiedad](#bookmark=id.b8u67ip5sm1x)  
  * [3.1 Roles del Sistema (ADMIN, CONDUCTOR, SISTEMA)](#bookmark=id.x762ypk2drir)  
  * [3.2 Matriz de Permisos por Recurso y Endpoint](#bookmark=id.vvauu1bhcamh)  
  * [3.3 Prevención de BOLA / IDOR (Validación de Propiedad)](#bookmark=id.t54uc9lkujv)  
* [4\. Seguridad en el Frontend: Patrón BFF y Cookies HttpOnly](#bookmark=id.hglljmh3mq0a)  
  * [4.1 Aislamiento de Credenciales en el Navegador](#bookmark=id.q86woyilbkfl)  
  * [4.2 Cabeceras de Seguridad HTTP y Protección CSRF](#bookmark=id.bs1srfuz34ne)  
* [5\. Rate Limiting Distribuido y Protección Anti-Abuso](#bookmark=id.gq0629k1urhh)  
  * [5.1 Ventana Deslizante Atómica en Redis (Lua)](#bookmark=id.7030vwgprk3k)  
  * [5.2 Anonimización de Identificadores (HMAC-SHA256)](#bookmark=id.17e2hlul0rcv)  
  * [5.3 Política Fail-Closed (503 Service Unavailable)](#bookmark=id.t19m1ej4jxn4)  
* [6\. Protección de Datos, Auditoría y Cumplimiento OWASP](#bookmark=id.rcng7g7bm5cm)  
  * [6.1 Sanitización de Logs y Enmascaramiento de PII](#bookmark=id.kaccgrcja1du)  
  * [6.2 Trazabilidad Inmutable y Gestión de Secretos (CI/CD OIDC)](#bookmark=id.dy49i43pr4zh)  
  * [6.3 Resumen de Controles frente a OWASP API Security Top 10](#bookmark=id.eon7juzckhbm)

## **1\. Modelo de Seguridad Zero-Trust y Defensa en Profundidad**

### **1.1 Perímetros de Confianza**

El módulo M3 aplica el principio de **confianza cero (Zero-Trust)**: ninguna petición entrante —provenga del panel web frontend o de otro microservicio interno (M4, M5, M6)— se considera confiable por su origen de red. Toda solicitud atraviesa cuatro capas consecutivas de verificación antes de ejecutar lógica de negocio:

1. **Perímetro de Red y BFF (Next.js)**: Filtra tráfico del navegador, gestiona cookies seguras y oculta tokens de acceso al JavaScript del cliente.  
2. **Perímetro de Tráfico (Rate Limiter en Redis)**: Limita la tasa de peticiones por cliente anonimizado antes de tocar la base de datos.  
3. **Perímetro de Identidad (JWT \+ RBAC)**: Verifica firma criptográfica, expiración (exp), audiencia (aud) y rol autorizado.  
4. **Perímetro de Dominio (Ownership \+ Auditoría)**: Valida que el actor sea propietario del recurso (o administrador) y registra cada operación crítica de forma inmutable.

### **1.2 Diagrama UML de Secuencia de Autenticación y Autorización**

**Recurso visual para exposición:** docs/diagramas/m3_flujo_seguridad.png

![Flujo de Seguridad — Módulo M3](diagramas/m3_flujo_seguridad.png)

*(Nota: El diagrama muestra el recorrido de una petición desde el navegador pasando por el Proxy BFF de Next.js, el Rate Limiter con Redis \+ Lua, la validación de firma JWT y el chequeo de propiedad en FastAPI).*

## **2\. Autenticación Federada mediante JWT**

### **2.1 Estructura y Validación de Claims**

M3 delega la emisión de credenciales en el **Módulo M1 (Identidad y Accesos)** y valida localmente cada token recibido en la cabecera Authorization: Bearer \<token\> mediante la dependencia obtener\_usuario\_actual (app/api/dependencias.py):

| Claim | Tipo | Validación en M3 | Uso |
| :---- | :---- | :---- | :---- |
| sub | UUID | Obligatorio, formato UUID v4 válido | Identifica el usuario\_id del conductor o administrador. |
| rol | String | Obligatorio, miembro de {"ADMIN", "CONDUCTOR", "SISTEMA"} | Determina los permisos en la capa RBAC. |
| exp | Timestamp | Obligatorio, exp \> now\_utc (tolerancia *clock skew* configurable) | Rechaza tokens expirados con 401 Unauthorized. |
| iss / aud | String | Validado contra configuración del entorno | Previene reutilización de tokens emitidos para otros entornos. |

### **2.2 Soporte de Firmas (RS256 / HS256) y Rotación**

* **Entorno Productivo:** Verificación asimétrica mediante **RS256** utilizando la clave pública de M1, garantizando que M3 pueda validar tokens sin poseer capacidad para firmarlos.  
* **Entorno de Desarrollo y Testing:** Soporte configurable para **HS256** con clave compartida (JWT\_SECRET\_KEY) para pruebas de integración aisladas.  
* **Sondas de Infraestructura:** Únicamente los endpoints /api/v1/salud/vivo y /api/v1/salud/listo operan sin autenticación para permitir los *health checks* de Docker y Azure Container Apps.

## **3\. Control de Acceso Basado en Roles (RBAC) y Propiedad**

### **3.1 Roles del Sistema (ADMIN, CONDUCTOR, SISTEMA)**

* **CONDUCTOR**: Usuario final que gestiona su propio perfil, registra sus vehículos, sube documentación/pólizas y actualiza su disponibilidad y coordenadas GPS.  
* **ADMIN**: Operador de flota con facultades para listar conductores, revisar documentación, aprobar o rechazar verificaciones y ejecutar la habilitación/inhabilitación administrativa.  
* **SISTEMA**: Identidad de servicio utilizada por los microservicios internos (**M4 Despacho**, **M5 Pagos**, **M6 Calificaciones**) para consultar elegibilidad, actualizar estados durante un viaje o registrar calificaciones.

### **3.2 Matriz de Permisos por Recurso y Endpoint**

| Método y Endpoint (v3.0.1) | CONDUCTOR | ADMIN | SISTEMA | Regla Adicional de Autorización |
| :---- | :---- | :---- | :---- | :---- |
| POST /conductores | Sí | Sí | No | El sub debe coincidir con usuario\_id (si es CONDUCTOR). |
| GET /conductores | No | Sí | No | Listado paginado con filtros operativos. |
| GET /conductores/{id} | Solo propio | Sí | Sí | Validación de propiedad (conductor.usuario\_id \== sub). |
| PATCH /conductores/{id} | Solo propio | Sí | No | Edición de datos personales de contacto. |
| POST /conductores/{id}/habilitacion | No | Sí | No | Requiere motivo obligatorio y genera registro de auditoría. |
| PATCH /conductores/{id}/estado-operativo | Solo propio | Sí | Sí (M4) | Transiciones válidas (disponible ![][image1] en\_viaje ![][image1] desconectado). |
| PATCH /conductores/{id}/ubicacion | Solo propio | No | No | Solo el dispositivo del conductor reporta su telemetría GPS. |
| GET /conductores/elegibles | No | Sí | Sí (M4) | Búsqueda geoespacial para despacho de viajes. |
| POST /conductores/ofertas/lote | No | No | Sí (M4) | Evaluación masiva de disponibilidad en lote. |
| POST /vehiculos y POST /documentos | Solo propio | Sí | No | El vehículo debe pertenecer al conductor\_id del actor. |
| PATCH /documentos/{id}/verificar | No | Sí | No | Aprobación/rechazo documental por operador. |
| POST /conductores/{id}/calificaciones | No | No | Sí (M6) | Idempotente por viaje\_id. |

### **3.3 Prevención de BOLA / IDOR (Validación de Propiedad)**

Para mitigar vulnerabilidades de **Broken Object Level Authorization (BOLA / IDOR)**, todo endpoint parametrizado por {conductor\_id} o {vehiculo\_id} ejecuta una verificación explícita de propiedad:

def verificar\_propiedad\_o\_admin(usuario: UsuarioAutenticado, conductor: Conductor) \-\> None:  
    if usuario.rol in ("ADMIN", "SISTEMA"):  
        return  
    if conductor.usuario\_id \!= usuario.sub:  
        raise AccesoDenegado("No tiene permisos para operar sobre este recurso.")

Si un conductor intenta consultar o modificar el recurso de otro conductor mediante su UUID, el sistema responde inmediatamente con **403 Forbidden** sin filtrar información sobre la existencia o estado del registro ajeno.

## **4\. Seguridad en el Frontend: Patrón BFF y Cookies HttpOnly**

### **4.1 Aislamiento de Credenciales en el Navegador**

El frontend en Next.js evita almacenar tokens JWT en localStorage o sessionStorage (vulnerables a ataques XSS). En su lugar, implementa un **Backend-for-Frontend (BFF)** en src/app/api/proxy/\[...path\]/route.ts:

1. El token de sesión se almacena en una cookie cifrada con atributos **HttpOnly**, **Secure** y **SameSite=Lax**.  
2. El código JavaScript ejecutado en el navegador nunca accede directamente al JWT crudo; todas las llamadas se dirigen a rutas relativas /api/proxy/....  
3. El servidor Next.js extrae la cookie en el backend, inyecta la cabecera Authorization: Bearer \<token\> y reenvía la petición al servicio FastAPI.

### **4.2 Cabeceras de Seguridad HTTP y Protección CSRF**

* **Mitigación CSRF:** El uso de SameSite=Lax combinado con la validación de origen (Origin / Host) en el proxy BFF bloquea peticiones *cross-site* forjadas.  
* **Cabeceras defensivas:** Respuestas configuradas con X-Content-Type-Options: nosniff, X-Frame-Options: DENY y política Referrer-Policy: strict-origin-when-cross-origin.

## **5\. Rate Limiting Distribuido y Protección Anti-Abuso**

### **5.1 Ventana Deslizante Atómica en Redis (Lua)**

El módulo app/api/rate\_limit.py protege la API contra ataques de fuerza bruta, *scraping* y denegación de servicio (DoS) mediante un algoritmo de **Sliding Window Log** ejecutado dentro de Redis como un único script **Lua** atómico:

* Elimina marcas de tiempo fuera de la ventana (ZREMRANGEBYSCORE).  
* Cuenta las peticiones activas (ZCARD) y, si no supera el umbral configurado, inserta el timestamp actual (ZADD) y renueva el TTL (PEXPIRE).  
* Al ejecutarse como script Lua en Redis, se eliminan condiciones de carrera entre múltiples réplicas de contenedores de M3.  
* Cuando se excede el límite, responde **429 Too Many Requests** incluyendo las cabeceras estándar Retry-After, X-RateLimit-Limit y X-RateLimit-Remaining.

### **5.2 Anonimización de Identificadores (HMAC-SHA256)**

Para cumplir con principios de minimización de datos (GDPR / Ley 25.326), M3 **nunca almacena direcciones IP en texto plano** ni tokens en las claves de Redis:

![][image2]De este modo, la clave almacenada en Redis (m3:ratelimit:{ruta}:{digest}) es completamente pseudonimizada e irreversible sin el *pepper* secreto del servidor.

### **5.3 Política Fail-Closed (503 Service Unavailable)**

Ante una caída o partición de red con Redis, el limitador aplica una estrategia **fail-closed** en rutas protegidas: rechaza la solicitud con **503 Service Unavailable** (Retry-After: 5\) en lugar de permitir tráfico ilimitado que podría saturar PostgreSQL.

## **6\. Protección de Datos, Auditoría y Cumplimiento OWASP**

### **6.1 Sanitización de Logs y Enmascaramiento de PII**

* Los esquemas Pydantic y formateadores de logs estructurados excluyen explícitamente cabeceras Authorization, cookies y secretos.  
* Datos personales sensibles (dni, numero\_licencia, telefono) no se emiten en trazas de OpenTelemetry ni en mensajes de error HTTP.  
* El manejo global de excepciones captura errores no controlados (500 Internal Server Error) devolviendo un identificador de correlación (request\_id / trace\_id) sin exponer *stack traces* ni consultas SQL.

### **6.2 Trazabilidad Inmutable y Gestión de Secretos (CI/CD OIDC)**

* **Auditoría legal:** Cada cambio en conductores.habilitado persiste en auditorias\_habilitacion el admin\_usuario\_id, timestamp UTC, estado previo, estado nuevo y motivo, garantizando no repudio interno.  
* **Cero secretos estáticos en CI/CD:** El pipeline .github/workflows/deploy-azure.yml autentica contra Azure mediante **OpenID Connect (OIDC)** con tokens efímeros, eliminando credenciales de larga duración en el repositorio.

### **6.3 Resumen de Controles frente a OWASP API Security Top 10**

| Riesgo OWASP API Top 10 | Control Implementado en M3 |
| :---- | :---- |
| **API1: Broken Object Level Authorization** | Validación estricta de propiedad (conductor.usuario\_id \== sub) en cada operación por ID. |
| **API2: Broken Authentication** | Validación criptográfica de JWT (RS256/HS256), expiración obligatoria y cookies HttpOnly en BFF. |
| **API3: Broken Object Property Level Auth** | DTOs de entrada/salida estrictos con Pydantic v2 (extra="forbid"), impidiendo *Mass Assignment* (ej. auto-habilitarse). |
| **API4: Unrestricted Resource Consumption** | Rate limiting distribuido (Redis \+ Lua) con política *fail-closed* y paginación acotada (limit \<= 100). |
| **API5: Broken Function Level Authorization** | Decoradores/dependencias RBAC explícitos separando CONDUCTOR, ADMIN y SISTEMA. |
| **API8: Security Misconfiguration** | CORS restringido por lista blanca de orígenes, cabeceras seguras y contenedores ejecutados con usuario no-root. |

