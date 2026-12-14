"""TVA."""
from decimal import Decimal

from .montants import arrondir

UNION = {"AT", "BE", "DE", "ES", "FR", "IE", "IT", "LU", "NL", "PL", "PT"}
TAUX_NORMAL = Decimal("0.20")


def taux_tva(client):
    if client.pays in UNION and client.pays != "FR" and client.numero_tva:
        return Decimal(0)
    return TAUX_NORMAL


def tva(client, hors_taxes):
    return arrondir(hors_taxes * taux_tva(client))
