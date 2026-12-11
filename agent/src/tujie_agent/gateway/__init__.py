"""Model gateway: one interface over all providers, built from decorators around ModelClient.

    FallbackChain( Costing( Retrying( Timeout( adapter ))), Costing( Retrying( ... )) )

Each decorator does one job and can be tested alone. Adapters only talk to their vendor.
"""

from tujie_agent.gateway.decorators import CostingClient, PriceTable, RetryingClient, TimeoutClient
from tujie_agent.gateway.gateway import FallbackChain, ModelGateway, ModelHealth

__all__ = [
    "CostingClient",
    "FallbackChain",
    "ModelGateway",
    "ModelHealth",
    "PriceTable",
    "RetryingClient",
    "TimeoutClient",
]
