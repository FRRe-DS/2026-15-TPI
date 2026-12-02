// Configuracion central y definicion de escenarios de carga (Grafana k6 - Grupo 15).

export const ESCENARIOS = {
  humo: {
    vusObjetivo: 5,
    stages: [
      { duration: "10s", target: 5 },
      { duration: "20s", target: 5 },
      { duration: "5s", target: 0 },
    ],
  },
  base: {
    vusObjetivo: 50,
    stages: [
      { duration: "30s", target: 50 },
      { duration: "2m", target: 50 },
      { duration: "15s", target: 0 },
    ],
  },
  intermedio: {
    vusObjetivo: 100,
    stages: [
      { duration: "30s", target: 100 },
      { duration: "2m", target: 100 },
      { duration: "15s", target: 0 },
    ],
  },
  alto: {
    vusObjetivo: 500,
    stages: [
      { duration: "45s", target: 500 },
      { duration: "2m", target: 500 },
      { duration: "15s", target: 0 },
    ],
  },
  extremo: {
    vusObjetivo: 1000,
    stages: [
      { duration: "60s", target: 1000 },
      { duration: "2m", target: 1000 },
      { duration: "15s", target: 0 },
    ],
  },
};

function sinBarraFinal(valor) {
  let texto = valor;
  while (texto.endsWith("/")) {
    texto = texto.slice(0, -1);
  }
  return texto;
}

export function cargarConfiguracion() {
  const escenario = (__ENV.ESCENARIO || "base").trim().toLowerCase();
  if (!ESCENARIOS[escenario]) {
    const validos = Object.keys(ESCENARIOS).join(", ");
    throw new Error(`ESCENARIO invalido '${escenario}'. Valores validos: ${validos}`);
  }

  return {
    escenario,
    perfil: ESCENARIOS[escenario],
    apiBaseUrl: sinBarraFinal(__ENV.API_BASE_URL || "http://localhost:18080/api/v1"),
    keycloakUrl: sinBarraFinal(__ENV.KEYCLOAK_URL || "http://localhost:18081"),
    realm: __ENV.KEYCLOAK_REALM || "m3",
    clientId: __ENV.KEYCLOAK_CLIENT_ID || "m3-api",
    clientSecret: __ENV.KEYCLOAK_CLIENT_SECRET || "",
    username: __ENV.K6_USERNAME || "operador.m3",
    password: __ENV.K6_PASSWORD || "",
    accessToken: __ENV.K6_ACCESS_TOKEN || "",
    seedConductorId:
      __ENV.SEED_CONDUCTOR_ID || "a1f3c5d7-2b4e-4f60-8a91-3c5e7d9f0002",
    pausaSegundos: Number(__ENV.PAUSA_SEGUNDOS || "1"),
    outDir: sinBarraFinal(__ENV.K6_OUT_DIR || "perf/k6/resultados"),
  };
}
