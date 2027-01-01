"""
PrahariPay Configuration
Central settings for the application.
"""

import os
from pathlib import Path
from secrets import token_urlsafe

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent.parent


load_dotenv(BASE_DIR / '.env')


def _normalize_database_url(url: str) -> str:
    if url.startswith("postgres://"):
        return "postgresql+psycopg2://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        return "postgresql+psycopg2://" + url[len("postgresql://"):]
    return url


class Settings:
    PROJECT_NAME: str = "PrahariPay"
    VERSION: str = "0.2.0"
    API_V1_PREFIX: str = "/api/v1"

    # JWT
    ENVIRONMENT: str = os.getenv("APP_ENV", "development").lower()
    supplied_secret = os.getenv("SECRET_KEY", "")
    SECRET_KEY: str = supplied_secret if len(supplied_secret) >= 32 and "change-in-production" not in supplied_secret else token_urlsafe(48)
    CORS_ORIGINS: list[str] = [
        origin.strip().rstrip("/")
        for origin in os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000,http://127.0.0.1:3100").split(",")
        if origin.strip()
    ]
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv('ACCESS_TOKEN_EXPIRE_MINUTES', '60'))
    REFRESH_TOKEN_EXPIRE_DAYS: int = int(os.getenv('REFRESH_TOKEN_EXPIRE_DAYS', '7'))

    # Database
    DATABASE_URL: str = _normalize_database_url(
        os.getenv("DATABASE_URL") or f"sqlite:///{BASE_DIR / 'praharipay.db'}"
    )

    # Guardian Recovery
    GUARDIAN_QUORUM: int = 3
    GUARDIAN_MAX: int = 5
    RECOVERY_EXPIRY_HOURS: int = 48

    # Risk Scoring Thresholds
    HIGH_AMOUNT_THRESHOLD: float = 5000.0
    BURST_WINDOW_SECONDS: int = 300  # 5 minutes
    BURST_THRESHOLD: int = 5  # max txs in burst window before flagging
    VELOCITY_WINDOW_SECONDS: int = 3600  # 1 hour
    VELOCITY_AMOUNT_THRESHOLD: float = 50000.0  # max amount in velocity window

    # Gossip
    MAX_GOSSIP_HOPS: int = 5

    # Demo data (development)
    DEMO_SEED_ENABLED: bool = os.getenv("DEMO_SEED_ENABLED", "false").lower() == "true"

    APNA_RASHI_CALLBACK_TOKEN: str | None = os.getenv("APNA_RASHI_CALLBACK_TOKEN")
    if APNA_RASHI_CALLBACK_TOKEN == "apna-rashi-dev-token":
        APNA_RASHI_CALLBACK_TOKEN = None

    def validate(self):
        if self.ACCESS_TOKEN_EXPIRE_MINUTES <= 0 or self.REFRESH_TOKEN_EXPIRE_DAYS <= 0:
            raise RuntimeError("Token lifetimes must be positive integers")
        if self.ENVIRONMENT == "production":
            if not self.supplied_secret or self.supplied_secret != self.SECRET_KEY:
                raise RuntimeError("Set a production SECRET_KEY of at least 32 characters")
            if self.DEMO_SEED_ENABLED or "*" in self.CORS_ORIGINS:
                raise RuntimeError("Disable demo seeding and configure explicit production origins")


settings = Settings()
settings.validate()
