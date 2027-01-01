from decimal import Decimal
from typing import Annotated

from pydantic import Field

PaymentAmount = Annotated[
    Decimal, Field(gt=0, max_digits=12, decimal_places=2, allow_inf_nan=False)
]
