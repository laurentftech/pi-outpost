"""Mémorise le résultat des méthodes coûteuses, par objet."""
from functools import wraps
from inspect import signature as signature_de


def memoiser(methode):
    """Le résultat de `methode` est gardé sur l'objet et rendu tel quel aux appels suivants."""
    signature = signature_de(methode)
    nom = f"_cache_{methode.__name__}"

    @wraps(methode)
    def enveloppe(self, *args, **kwargs):
        cache = self.__dict__.setdefault(nom, {})
        appel = signature.bind(self, *args, **kwargs)
        appel.apply_defaults()
        cle = tuple(appel.arguments.items())[1:]
        if cle not in cache:
            cache[cle] = methode(self, *args, **kwargs)
        return cache[cle]

    return enveloppe
