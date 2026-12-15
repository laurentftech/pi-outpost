"""Le relevé mensuel d'un client."""
import sys
from dataclasses import dataclass
from decimal import Decimal

from .avoirs import avoirs_du_mois
from .calcul import montant_commande
from .catalogue import Catalogue
from .depot import Depot
from .montants import afficher
from .periodes import dans_le_mois
from .taxes import tva


@dataclass
class Releve:
    client: str
    commandes: list
    avoirs: list
    hors_taxes: Decimal
    tva: Decimal
    total: Decimal


class Facturation:
    """Le point d'entrée : une instance sert plusieurs relevés et devis."""

    def __init__(self, depot=None):
        self.depot = depot or Depot()
        self.catalogue = Catalogue(self.depot)

    def releve(self, client, annee, mois):
        commandes = [c for c in self.depot.commandes() if c.client == client and dans_le_mois(c.date, annee, mois)]
        avoirs = avoirs_du_mois(self.depot, client, annee, mois)
        hors_taxes = sum((montant_commande(self.depot, self.catalogue, c) for c in commandes), Decimal("0.00"))
        hors_taxes -= sum((a.montant for a in avoirs), Decimal("0.00"))
        montant_tva = tva(self.depot.client(client), hors_taxes)
        return Releve(client, [c.numero for c in commandes], [a.numero for a in avoirs], hors_taxes, montant_tva, hors_taxes + montant_tva)


def main(arguments):
    client, annee, mois = arguments
    releve = Facturation().releve(client, int(annee), int(mois))
    print(f"Relevé {releve.client} {mois}/{annee}")
    print("Commandes :", ", ".join(releve.commandes) or "aucune")
    print("Avoirs :", ", ".join(releve.avoirs) or "aucun")
    print("Hors taxes :", afficher(releve.hors_taxes))
    print("TVA :", afficher(releve.tva))
    print("Total :", afficher(releve.total))


if __name__ == "__main__":
    main(sys.argv[1:])
