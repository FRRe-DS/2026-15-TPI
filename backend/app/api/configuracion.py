from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configuración de la API obtenida del entorno.

    Las tres variables son obligatorias. Si falta alguna, Pydantic muestra un
    ``ValidationError`` indicando el nombre exacto del campo faltante.
    """

    KEYCLOAK_PUBLIC_URL: str | None = None
    KEYCLOAK_URL: str
    KEYCLOAK_REALM: str
    KEYCLOAK_CLIENT_ID: str = "m3-api"
    KEYCLOAK_CLIENTES_PERMITIDOS: str = ""
    DATABASE_URL: str
    REDIS_URL: str = "redis://localhost:6379/0"
    REDIS_PASSWORD: SecretStr = SecretStr("")
    # Solo se activa detrás de Azure Container Apps o un proxy que garantice que el
    # último valor de X-Forwarded-For lo agrega la plataforma.
    TRUST_X_FORWARDED_FOR: bool = False
    RATE_LIMIT_HMAC_SECRET: SecretStr = Field(min_length=32)
    RATE_LIMIT_ANON_REQUESTS: int = Field(default=60, gt=0)
    RATE_LIMIT_PREAUTH_REQUESTS: int = Field(default=1000, gt=0)
    RATE_LIMIT_AUTH_INVALIDA_REQUESTS: int = Field(default=60, gt=0)
    RATE_LIMIT_AUTH_REQUESTS: int = Field(default=120, gt=0)
    RATE_LIMIT_WINDOW_SECONDS: int = Field(default=60, gt=0)
    # Ubicación que M3 asigna cuando el conductor sale de DESCONECTADO sin informar la suya.
    UBICACION_SIMULADA_LATITUD: float = Field(default=-27.4511, ge=-90, le=90)
    UBICACION_SIMULADA_LONGITUD: float = Field(default=-58.9867, ge=-180, le=180)

    # Movimiento simulado de la ubicación: apagado salvo que se lo active. Cada intervalo los
    # conductores conectados dan un paso: merodean a la velocidad de espera, o van hacia su
    # destino a la del viaje.
    SIMULACION_MOVIMIENTO_ACTIVA: bool = False
    SIMULACION_INTERVALO_SEGUNDOS: float = Field(default=5, gt=0)
    SIMULACION_VELOCIDAD_MERODEO_KMH: float = Field(default=15, gt=0)
    SIMULACION_VELOCIDAD_VIAJE_KMH: float = Field(default=50, gt=0)

    # Integración con M4: apagada mientras no se indique la URL de M4. M3 se identifica ante M1
    # con las credenciales de su cliente (`grupo-NN`) para pedir el token de servicio.
    M4_BASE_URL: str | None = None
    M4_TIMEOUT_SEGUNDOS: float = Field(default=5, gt=0)
    M4_INTERVALO_SEGUNDOS: float = Field(default=1, gt=0)
    M1_TOKEN_URL: str | None = None
    M1_CLIENT_ID: str | None = None
    M1_CLIENT_SECRET: SecretStr | None = None

    # Integraci?n con M6: consumo de eventos de viaje por RabbitMQ. Apagada si no hay URL AMQP.
    M6_EVENTOS_AMQP_URL: str | None = None
    M6_EVENTOS_EXCHANGE: str = "m6.events"
    M6_EVENTOS_QUEUE: str = "m3.viajes"
    M6_EVENTOS_ROUTING_KEYS: str = (
        "trip.created,trip.arrived,trip.started,trip.completed,trip.cancelled"
    )
    M6_EVENTOS_PREFETCH: int = Field(default=20, gt=0)

    @field_validator(
        "M4_BASE_URL",
        "M1_TOKEN_URL",
        "M1_CLIENT_ID",
        "M1_CLIENT_SECRET",
        "M6_EVENTOS_AMQP_URL",
        mode="before",
    )
    @classmethod
    def _vacio_es_no_configurado(cls, valor: object) -> object:
        """Una variable vacía del compose o del .env cuenta como no configurada."""
        return None if isinstance(valor, str) and not valor.strip() else valor

    @field_validator("RATE_LIMIT_HMAC_SECRET")
    @classmethod
    def _secreto_hmac_no_es_trivial(cls, valor: SecretStr) -> SecretStr:
        texto = valor.get_secret_value()
        if len(set(texto)) < 8:
            raise ValueError("RATE_LIMIT_HMAC_SECRET debe tener al menos 8 caracteres distintos")
        return valor

    @model_validator(mode="after")
    def _ubicacion_simulada_no_es_cero_cero(self) -> "Settings":
        if self.UBICACION_SIMULADA_LATITUD == 0 and self.UBICACION_SIMULADA_LONGITUD == 0:
            raise ValueError(
                "UBICACION_SIMULADA_LATITUD y UBICACION_SIMULADA_LONGITUD no pueden ser 0, 0"
            )
        return self

    @model_validator(mode="after")
    def _m4_encendido_exige_las_credenciales_de_m1(self) -> "Settings":
        if self.M4_BASE_URL is None:
            return self
        faltantes = [
            nombre
            for nombre in ("M1_TOKEN_URL", "M1_CLIENT_ID", "M1_CLIENT_SECRET")
            if getattr(self, nombre) is None
        ]
        if faltantes:
            raise ValueError(f"Con M4_BASE_URL hace falta configurar {', '.join(faltantes)}")
        return self

    @property
    def clientes_jwt_permitidos(self) -> frozenset[str]:
        configurados = {
            cliente.strip()
            for cliente in self.KEYCLOAK_CLIENTES_PERMITIDOS.split(",")
            if cliente.strip()
        }
        return frozenset(configurados or {self.KEYCLOAK_CLIENT_ID})

    @property
    def integracion_m4_habilitada(self) -> bool:
        return self.M4_BASE_URL is not None

    @property
    def integracion_m6_eventos_habilitada(self) -> bool:
        return self.M6_EVENTOS_AMQP_URL is not None

    @property
    def m6_eventos_routing_keys(self) -> list[str]:
        return [k.strip() for k in self.M6_EVENTOS_ROUTING_KEYS.split(",") if k.strip()]

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        hide_input_in_errors=True,
        extra="ignore",
    )


def obtener_configuracion() -> Settings:
    """Carga la configuración y valida las variables obligatorias."""
    return Settings()
