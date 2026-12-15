import unittest
from decimal import Decimal

from facturation.devis import simuler
from facturation.releve import Facturation


class TestDevis(unittest.TestCase):
    def test_changer_une_quantite(self):
        self.assertEqual(simuler(Facturation(), "B106", quantites={"MOT": 1}), Decimal("249.90"))

    def test_retirer_un_article(self):
        self.assertEqual(simuler(Facturation(), "B100", quantites={"PLQ": 0}), Decimal("499.80"))


if __name__ == "__main__":
    unittest.main()
