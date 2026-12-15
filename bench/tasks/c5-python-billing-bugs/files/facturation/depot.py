"""Accès aux fichiers de données."""
import json
from datetime import date
from pathlib import Path

from .cache import memoiser
from .modeles import Avoir, Client, Commande, Ligne
from .montants import euros

DONNEES = Path(__file__).resolve().parent.parent / "donnees"


class Depot:
    def __init__(self, dossier=DONNEES):
        self.dossier = Path(dossier)
        self.lectures = 0

    @memoiser
    def _lire(self, nom):
        self.lectures += 1
        return json.loads((self.dossier / nom).read_text(encoding="utf-8"))

    @memoiser
    def commandes(self):
        return [
            Commande(c["numero"], c["client"], date.fromisoformat(c["date"]), [Ligne(x["article"], x["quantite"]) for x in c["lignes"]])
            for c in self._lire("commandes.json")
        ]

    def commande(self, numero):
        for commande in self.commandes():
            if commande.numero == numero:
                return commande
        raise KeyError(numero)

    @memoiser
    def avoirs(self):
        return [
            Avoir(a["numero"], a["commande"], a["client"], date.fromisoformat(a["emis_le"]), euros(a["montant"]))
            for a in self._lire("avoirs.json")
        ]

    def client(self, code):
        for c in self._lire("clients.json"):
            if c["code"] == code:
                return Client(c["code"], c["nom"], c["pays"], c.get("numero_tva"))
        raise KeyError(code)

    def tarifs(self, article):
        """Les tarifs d'un article : (date de début, prix)."""
        return [(date.fromisoformat(t["depuis"]), euros(t["prix"])) for t in self._lire("tarifs.json")[article]]

    def remises(self, article):
        return self._lire("remises.json").get(article, [])
