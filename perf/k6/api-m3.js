import http from "k6/http";
import exec from "k6/execution";
import { check } from "k6";
import { Counter, Rate, Trend } from "k6/metrics";

// Metricas especificas por operacion de M3 (Grupo 15).
export const m3ListarMs = new Trend("m3_listar_duration", true);
export const m3ConsultarEstadoMs = new Trend("m3_consultar_estado_duration", true);
export const m3AltaConductorMs = new Trend("m3_alta_conductor_duration", true);
export const m3ActualizarEstadoMs = new Trend("m3_actualizar_estado_duration", true);
export const m3ObtenerConductorMs = new Trend("m3_obtener_conductor_duration", true);

export const m3Errores429 = new Counter("m3_http_429_rate_limit");
export const m3Errores5xx = new Counter("m3_http_5xx_servidor");
export const m3FlujoExitoso = new Rate("m3_flujo_exitoso");

function registrarCodigosEstado(respuesta) {
  if (respuesta.status === 429) {
    m3Errores429.add(1);
  } else if (respuesta.status >= 500 || respuesta.status === 0) {
    m3Errores5xx.add(1);
  }
}

export function generarDniUnico(dniOffset) {
  const iteracionGlobal = exec.scenario.iterationInTest;
  const numero = 10000000 + ((dniOffset + iteracionGlobal) % 89999999);
  return String(numero);
}

/**
 * Ejecuta el flujo representativo del Modulo 3 contra FastAPI (endpoints en espanol y UUIDs):
 * 1. GET /conductores (listado general)
 * 2. GET /conductores/{seed_id}/estado (consulta operativa equivalente a M4)
 * 3. POST /conductores (alta nueva -> activa metrica OTel de registro)
 * 4. PATCH /conductores/{id}/estado (cambio a CONECTADO -> activa metrica OTel operativa)
 * 5. GET /conductores/{id} (lectura puntual del recurso recien creado)
 */
export function ejecutarFlujoM3(cfg, token, dniOffset) {
  const headersJson = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  const headersAuth = {
    Authorization: `Bearer ${token}`,
  };

  let todoOk = true;

  // 1. Listado de conductores
  const resListado = http.get(`${cfg.apiBaseUrl}/conductores`, {
    headers: headersAuth,
    tags: { name: "GET /api/v1/conductores" },
    timeout: "15s",
  });
  m3ListarMs.add(resListado.timings.duration);
  registrarCodigosEstado(resListado);
  const okListado = check(resListado, {
    "GET /conductores -> 200": (r) => r.status === 200,
  });
  todoOk = todoOk && okListado;

  // 2. Consulta de estado sobre un conductor habilitado del seed
  const resEstadoSeed = http.get(
    `${cfg.apiBaseUrl}/conductores/${cfg.seedConductorId}/estado`,
    {
      headers: headersAuth,
      tags: { name: "GET /api/v1/conductores/{id}/estado" },
      timeout: "15s",
    }
  );
  m3ConsultarEstadoMs.add(resEstadoSeed.timings.duration);
  registrarCodigosEstado(resEstadoSeed);
  const okEstadoSeed = check(resEstadoSeed, {
    "GET /conductores/{id}/estado -> 200": (r) => r.status === 200,
  });
  todoOk = todoOk && okEstadoSeed;

  // 3. Alta de conductor (DNI unico por iteracion global)
  const dni = generarDniUnico(dniOffset);
  const cuerpoAlta = JSON.stringify({
    dni,
    nombre: "Carga",
    apellido: `K6_${dni}`,
    telefono: "+5493624000099",
    email: `k6.${dni}@m3.local`,
  });

  const resAlta = http.post(`${cfg.apiBaseUrl}/conductores`, cuerpoAlta, {
    headers: headersJson,
    tags: { name: "POST /api/v1/conductores" },
    timeout: "15s",
  });
  m3AltaConductorMs.add(resAlta.timings.duration);
  registrarCodigosEstado(resAlta);

  let idConductor = null;
  if (resAlta.status === 201) {
    try {
      idConductor = resAlta.json("id");
    } catch (_) {
      idConductor = null;
    }
  }

  const okAlta = check(resAlta, {
    "POST /conductores -> 201 con UUID": (r) => r.status === 201 && Boolean(idConductor),
  });
  todoOk = todoOk && okAlta;

  // 4 y 5. Actualizacion de estado operativo y lectura puntual si el alta fue exitosa
  if (idConductor) {
    const resPatch = http.patch(
      `${cfg.apiBaseUrl}/conductores/${idConductor}/estado`,
      JSON.stringify({ estado: "CONECTADO" }),
      {
        headers: headersJson,
        tags: { name: "PATCH /api/v1/conductores/{id}/estado" },
        timeout: "15s",
      }
    );
    m3ActualizarEstadoMs.add(resPatch.timings.duration);
    registrarCodigosEstado(resPatch);
    const okPatch = check(resPatch, {
      "PATCH /conductores/{id}/estado -> 200": (r) => r.status === 200,
    });
    todoOk = todoOk && okPatch;

    const resDetalle = http.get(`${cfg.apiBaseUrl}/conductores/${idConductor}`, {
      headers: headersAuth,
      tags: { name: "GET /api/v1/conductores/{id}" },
      timeout: "15s",
    });
    m3ObtenerConductorMs.add(resDetalle.timings.duration);
    registrarCodigosEstado(resDetalle);
    const okDetalle = check(resDetalle, {
      "GET /conductores/{id} -> 200": (r) => r.status === 200,
    });
    todoOk = todoOk && okDetalle;
  }

  m3FlujoExitoso.add(todoOk);
}
