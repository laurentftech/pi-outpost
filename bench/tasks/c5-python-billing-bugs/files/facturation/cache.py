"""Mémorise le résultat des méthodes coûteuses, par objet."""
from functools import wraps


def memoiser(methode):
    """Le résultat de `methode` est gardé sur l'objet et rendu tel quel aux appels suivants."""
    nom = f"_cache_{methode.__name__}"

    @wraps(methode)
    def enveloppe(self, *args, **kwargs):
        cache = self.__dict__.setdefault(nom, {})
        if args not in cache:
            cache[args] = methode(self, *args, **kwargs)
        return cache[args]

    return enveloppe
