import unittest
from datetime import date
from decimal import Decimal

from facturation.catalogue import Catalogue
from facturation.depot import Depot
from facturation.montants import arrondir
from facturation.releve import Facturation


class TestReleve(unittest.TestCase):
    def test_commandes_du_mois(self):
        self.assertEqual(Facturation().releve("C001", 2026, 10).commandes, ["B100"])

    def test_arrondi(self):
        self.assertEqual(arrondir(Decimal("747.804")), Decimal("747.80"))

    def test_prix_a_une_date(self):
        self.assertEqual(Catalogue(Depot()).prix("VIS", date(2026, 11, 3)), Decimal("0.125"))

    def test_mois_vide(self):
        releve = Facturation().releve("C003", 2026, 10)
        self.assertEqual(releve.total, Decimal("0.00"))


if __name__ == "__main__":
    unittest.main()
