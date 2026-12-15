"""Montants en euros, en Decimal."""
from decimal import ROUND_HALF_UP, Decimal

CENTIME = Decimal("0.01")


def euros(valeur):
    """Un montant exact, à partir d'un texte ou d'un entier."""
    return Decimal(valeur)


def arrondir(montant):
    """Arrondit au centime, la demie vers le haut."""
    return montant.quantize(CENTIME, rounding=ROUND_HALF_UP)


def afficher(montant):
    return f"{arrondir(montant):.2f} €".replace(".", ",")
