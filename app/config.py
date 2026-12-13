from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg://payments:payments@localhost:5432/payments"
    auth_ttl_seconds: int = 7 * 24 * 3600      # how long an authorization hold lives
    sweep_interval_seconds: float = 30         # expiry worker cadence
    sweep_batch_size: int = 200
    idempotency_retention_hours: int = 24
    api_keys: str = ""                         # comma-separated; empty disables auth
    simulation_enabled: bool = False           # lets the dashboard fast-forward time (demo/testing only)
    log_level: str = "INFO"

    @property
    def api_key_set(self) -> set[str]:
        return {k.strip() for k in self.api_keys.split(",") if k.strip()}


settings = Settings()
