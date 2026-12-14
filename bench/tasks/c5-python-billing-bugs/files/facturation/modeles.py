"""Les objets du domaine."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal


@dataclass
class Ligne:
    article: str
    quantite: int


@dataclass
class Commande:
    numero: str
    client: str
    date: date
    lignes: list = field(default_factory=list)


@dataclass
class Avoir:
    numero: str
    commande: str
    client: str
    emis_le: date
    montant: Decimal


@dataclass
class Client:
    code: str
    nom: str
    pays: str
    numero_tva: str | None
