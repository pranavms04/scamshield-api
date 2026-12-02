# Import every model so Base.metadata (and Alembic) knows about all tables.
from app.models.api_key import ApiKey
from app.models.check import CheckLog
from app.models.entity import Entity
from app.models.feedback import Feedback
from app.models.listing import ExternalListing
from app.models.password_reset import PasswordResetToken
from app.models.refresh_token import RefreshToken
from app.models.report import Report
from app.models.scam_pattern import ScamPattern
from app.models.user import User

__all__ = [
    "ApiKey",
    "CheckLog",
    "Entity",
    "ExternalListing",
    "Feedback",
    "PasswordResetToken",
    "RefreshToken",
    "Report",
    "ScamPattern",
    "User",
]
