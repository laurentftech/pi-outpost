"""Devis : le prix d'une commande existante, refaite à une autre date ou avec d'autres quantités."""
from copy import deepcopy

from .calcul import montant_commande
from .modeles import Ligne


def simuler(facturation, numero, le=None, quantites=None):
    """Le montant hors taxes de la commande `numero`, passée le jour `le`, avec `quantites` par article.

    Un article absent de la commande y est ajouté ; une quantité de 0 le retire.
    """
    commande = deepcopy(facturation.depot.commande(numero))
    if le is not None:
        commande.date = le
    for article, quantite in (quantites or {}).items():
        lignes = [ligne for ligne in commande.lignes if ligne.article == article]
        if lignes:
            lignes[0].quantite = quantite
            for ligne in lignes[1:]:
                commande.lignes.remove(ligne)
        else:
            commande.lignes.append(Ligne(article, quantite))
    return montant_commande(facturation.depot, facturation.catalogue, commande)
