"""Remises de volume."""
from decimal import Decimal


def taux_de_remise(depot, article, quantite):
    """Le meilleur taux auquel `quantite` donne droit, entre 0 et 1."""
    taux = Decimal(0)
    for palier in depot.remises(article):
        if quantite >= palier["seuil"]:
            taux = max(taux, Decimal(palier["taux"]))
    return taux
