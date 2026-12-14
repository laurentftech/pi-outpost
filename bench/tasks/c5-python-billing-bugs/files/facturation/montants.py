"""Montants en euros, en Decimal."""
from decimal import Decimal

CENTIME = Decimal("0.01")


def euros(valeur):
    """Un montant exact, à partir d'un texte ou d'un entier."""
    return Decimal(valeur)


def arrondir(montant):
    """Arrondit au centime."""
    return montant.quantize(CENTIME)


def afficher(montant):
    return f"{arrondir(montant):.2f} €".replace(".", ",")
