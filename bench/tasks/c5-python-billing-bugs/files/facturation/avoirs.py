"""Les avoirs à déduire d'un relevé."""
from .periodes import dans_le_mois


def avoirs_du_mois(depot, client, annee, mois):
    return [
        avoir
        for avoir in depot.avoirs()
        if avoir.client == client and dans_le_mois(depot.commande(avoir.commande).date, annee, mois)
    ]
