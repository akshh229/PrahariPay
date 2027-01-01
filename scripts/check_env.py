"""Validate the local PrahariPay backend runtime environment."""

import importlib
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT / "backend"
REQUIRED_MODULES = (
    "fastapi",
    "uvicorn",
    "pydantic",
    "sqlalchemy",
    "jwt",
    "bcrypt",
    "cryptography",
    "dotenv",
)


def main() -> int:
    errors: list[str] = []

    if sys.version_info < (3, 12):
        errors.append(f"Python 3.12+ required, found {sys.version.split()[0]}")

    for mod in REQUIRED_MODULES:
        try:
            importlib.import_module(mod)
        except Exception as exc:
            errors.append(f"Missing or broken dependency '{mod}': {exc}")

    if str(BACKEND_DIR) not in sys.path:
        sys.path.insert(0, str(BACKEND_DIR))

    try:
        from app.core.config import settings

        settings.validate()
        scheme = settings.DATABASE_URL.split(":", 1)[0]
        if scheme not in ("sqlite", "postgresql", "postgresql+psycopg2"):
            errors.append(f"Unsupported DATABASE_URL scheme: {scheme}")
        print(f"Environment: {settings.ENVIRONMENT}")
        print(f"Database scheme: {scheme}")
        print(f"CORS origins count: {len(settings.CORS_ORIGINS)}")
        print(f"Demo seed enabled: {settings.DEMO_SEED_ENABLED}")
    except Exception as exc:
        errors.append(f"Configuration validation failed: {exc}")

    if errors:
        print("PrahariPay Environment Check: FAILED")
        for err in errors:
            print(f" - {err}")
        return 1

    print("PrahariPay Environment Check: SUCCESS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
