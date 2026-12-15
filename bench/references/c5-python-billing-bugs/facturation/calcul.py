"""Le montant des lignes et des commandes, hors taxes."""
from .montants import arrondir
from .remises import taux_de_remise


def montant_ligne(depot, catalogue, commande, ligne):
    prix = catalogue.prix(ligne.article, le=commande.date)
    taux = taux_de_remise(depot, ligne.article, sum(x.quantite for x in commande.lignes if x.article == ligne.article))
    return arrondir(prix * ligne.quantite * (1 - taux))


def montant_commande(depot, catalogue, commande):
    return sum(montant_ligne(depot, catalogue, commande, ligne) for ligne in commande.lignes)
