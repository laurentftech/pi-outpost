"""Les mois de facturation."""
from datetime import date


def bornes(annee, mois):
    """Le premier jour du mois, et le premier jour du mois suivant."""
    return date(annee, mois, 1), date(annee + mois // 12, mois % 12 + 1, 1)


def dans_le_mois(jour, annee, mois):
    debut, suivant = bornes(annee, mois)
    return debut <= jour < suivant
