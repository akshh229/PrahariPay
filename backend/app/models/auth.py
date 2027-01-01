"""
Pydantic schemas for authentication.
"""

from typing import Optional

from pydantic import BaseModel, Field, field_validator


class UserRegister(BaseModel):
    username: str = Field(..., min_length=3, max_length=50)
    password: str = Field(..., min_length=6, max_length=72)
    is_merchant: bool = False

    @field_validator('username')
    @classmethod
    def validate_username(cls, value: str) -> str:
        if value != value.strip() or '@' in value:
            raise ValueError('Username must not contain @ or leading/trailing whitespace')
        return value

    @field_validator('password')
    @classmethod
    def validate_password_bytes(cls, value: str) -> str:
        if len(value.encode()) > 72:
            raise ValueError('Password must be at most 72 UTF-8 bytes')
        return value


class UserLogin(BaseModel):
    username: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user_id: str
    username: str


class TokenRefresh(BaseModel):
    refresh_token: str


class UserProfile(BaseModel):
    id: str
    username: str
    public_key: Optional[str] = None
    balance: float
    offline_credit_limit: float
    offline_spent: float = 0.0
    trust_score: float
    is_merchant: bool


class KeyPairResponse(BaseModel):
    public_key: str
    private_key: str
    message: str = "Store your private key securely. It is NOT stored on the server."
