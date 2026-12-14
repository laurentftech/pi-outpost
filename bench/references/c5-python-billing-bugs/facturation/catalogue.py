"""Prix des articles."""
from .cache import memoiser


class Catalogue:
    def __init__(self, depot):
        self.depot = depot

    @memoiser
    def prix(self, article, le):
        """Le prix unitaire de `article` en vigueur le jour `le`."""
        en_vigueur = None
        for depuis, prix in sorted(self.depot.tarifs(article)):
            if depuis <= le:
                en_vigueur = prix
        if en_vigueur is None:
            raise ValueError(f"{article} n'a pas de tarif au {le}")
        return en_vigueur
