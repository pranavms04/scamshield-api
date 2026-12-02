from typing import Annotated

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

from app.schemas.auth import PASSWORD_MAX, Password
from app.schemas.common import StrictModel


class ForgotPassword(StrictModel):
    email: Annotated[EmailStr, Field(max_length=254)]

    @field_validator("email")
    @classmethod
    def lowercase(cls, v: str) -> str:
        return v.lower()


class ResetPassword(StrictModel):
    # token_urlsafe(32) is 43 characters; allow a little slack but nothing huge
    token: str = Field(min_length=20, max_length=128, pattern=r"^[A-Za-z0-9_\-]+$")
    new_password: Password
    confirm_new_password: str = Field(max_length=PASSWORD_MAX)

    @model_validator(mode="after")
    def match(self):
        if self.new_password != self.confirm_new_password:
            raise ValueError("Passwords do not match")
        return self


class DeleteAccount(StrictModel):
    password: str = Field(min_length=1, max_length=PASSWORD_MAX)
    confirm: str = Field(description='Type DELETE to confirm', max_length=10)

    @field_validator("confirm")
    @classmethod
    def typed_delete(cls, v: str) -> str:
        if v.strip().upper() != "DELETE":
            raise ValueError("Type DELETE to confirm")
        return v


class Message(BaseModel):
    detail: str


class SiteInfo(BaseModel):
    contact_email: str | None
    grievance_officer: str | None
    password_reset_by_email: bool
    reset_link_minutes: int
