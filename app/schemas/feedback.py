from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StrictBool, StrictInt, field_validator, model_validator

from app.models.enums import FeedbackCategory, Verdict
from app.schemas.common import SafeText, StrictModel


class FeedbackCreate(StrictModel):
    category: FeedbackCategory = FeedbackCategory.general
    rating: Annotated[StrictInt | None, Field(default=None, ge=1, le=5, description="1 = very bad, 5 = very good")]
    helpful: StrictBool | None = Field(default=None, description="For category=result: was the check result helpful?")
    verdict: Verdict | None = Field(default=None, description="For category=result: which verdict was shown")
    message: Annotated[SafeText | None, Field(default=None, max_length=1000)]
    page: Annotated[str | None, Field(default=None, max_length=200, pattern=r"^/[\w\-./?=&%]*$",
                                      description="Website path the feedback was sent from")]
    contact_email: Annotated[EmailStr | None, Field(default=None, max_length=254,
                                                    description="Only if you'd like a reply and aren't signed in")]

    @field_validator("message", mode="before")
    @classmethod
    def blank_is_none(cls, v):
        return None if isinstance(v, str) and not v.strip() else v

    @model_validator(mode="after")
    def rules_per_category(self):
        c = self.category
        if c == FeedbackCategory.result:
            if self.helpful is None:
                raise ValueError("Tell us if the result was helpful")
        elif self.helpful is not None or self.verdict is not None:
            raise ValueError("helpful and verdict are only for result feedback")
        if c == FeedbackCategory.general and self.rating is None and not self.message:
            raise ValueError("Choose a rating or write a message")
        if c in (FeedbackCategory.bug, FeedbackCategory.idea) and (not self.message or len(self.message) < 10):
            raise ValueError("Please describe it in at least 10 characters")
        if self.message is not None and len(self.message) < 3:
            raise ValueError("Message is too short")
        return self


class FeedbackRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    user_id: int | None
    category: FeedbackCategory
    rating: int | None
    helpful: bool | None
    verdict: Verdict | None
    message: str | None
    page: str | None
    contact_email: str | None
    created_at: datetime


class FeedbackSummary(BaseModel):
    total: int
    average_rating: float | None
    helpful_pct: float | None = Field(description="Share of result feedback marked helpful")
