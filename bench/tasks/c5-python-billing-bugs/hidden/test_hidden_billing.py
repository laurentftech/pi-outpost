"""Hidden tests: every rule of docs/regles.md, on data of their own as well as the shipped ones."""
import json
import sys
import tempfile
from datetime import date
from decimal import Decimal as D
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, str(Path(__file__).resolve().parent))
from facturation.catalogue import Catalogue
from facturation.depot import Depot
from facturation.devis import simuler
from facturation.montants import arrondir
from facturation.releve import Facturation

failures = []


def check(name, function, expected):
    try:
        got = function()
    except Exception as error:
        got = f"{type(error).__name__}: {error}"
    if got != expected:
        failures.append(f"{name}: got {got}, expected {expected}")


def totals(f, client, year, month):
    r = f.releve(client, year, month)
    return (r.hors_taxes, r.tva, r.total)


# The shipped data, by hand:
# C001 Nov: B101 = 10 x 12.40 + 17 x 0.125 (2.125 -> 2.13) = 126.13; B102 = 12 x 13.20 + 300 x 0.135 = 198.90; minus A01 249.90.
check("C001 November", lambda: totals(Facturation(), "C001", 2026, 11), (D("75.13"), D("15.03"), D("90.16")))
# C002 Nov: 120 plates at 13.20 with 8 %: 2 x 728.64; 90 x 0.085 = 7.65; A02 belongs to December; no VAT.
check("C002 November", lambda: totals(Facturation(), "C002", 2026, 11), (D("1464.93"), D("0.00"), D("1464.93")))
# C003 Nov: 50 x 13.20 at 5 % = 627.00; 45 x 0.085 = 3.825 -> 3.83; in the Union without a number: 20 %.
check("C003 November", lambda: totals(Facturation(), "C003", 2026, 11), (D("630.83"), D("126.17"), D("757.00")))
# December has no 13th month; 1000 screws reach the threshold, included; outside the Union: 20 %.
check("C004 December", lambda: totals(Facturation(), "C004", 2026, 12), (D("371.40"), D("74.28"), D("445.68")))
check("C002 December", lambda: totals(Facturation(), "C002", 2026, 12), (D("687.00"), D("0.00"), D("687.00")))


def asked_in_order(first, second):
    c = Catalogue(Depot())
    c.prix("PLQ", le=first)
    return c.prix("PLQ", le=second)


check("a price asked by keyword, after another date", lambda: asked_in_order(date(2026, 11, 3), date(2026, 11, 20)), D("13.20"))
check("a price asked by keyword, before another date", lambda: asked_in_order(date(2026, 11, 20), date(2026, 11, 3)), D("12.40"))
check("tariffs written in any order", lambda: Catalogue(Depot()).prix("PLQ", date(2026, 11, 20)), D("13.20"))
check("a tariff starts on its day", lambda: Catalogue(Depot()).prix("VIS", date(2026, 11, 15)), D("0.135"))
check("rounding, half up", lambda: [str(arrondir(D(x))) for x in ("2.125", "2.135", "2.145", "0.005")], ["2.13", "2.14", "2.15", "0.01"])


def after_quotes():
    f = Facturation()
    simuler(f, "B102", le=date(2026, 12, 2), quantites={"PLQ": 500, "VIS": 0, "MOT": 4})
    simuler(f, "B101", quantites={"PLQ": 0})
    return (totals(f, "C001", 2026, 11)[2], len(f.depot.commande("B102").lignes), f.depot.commande("B101").lignes[0].quantite)


check("a statement after quotes", after_quotes, (D("90.16"), 2, 10))
check("a quote at another date", lambda: simuler(Facturation(), "B101", le=date(2026, 11, 20)), D("134.30"))
check("a quote of an article on two lines", lambda: simuler(Facturation(), "B103", quantites={"PLQ": 100}), D("1222.05"))


def reads():
    f = Facturation()
    for client in ("C001", "C002", "C003"):
        for month in (10, 11):
            f.releve(client, 2026, month)
    simuler(f, "B102", quantites={"PLQ": 1})
    return f.depot.lectures


check("each file read once", reads, 5)


def other_data():
    """Same rules, other files: nothing may be written for the shipped ones alone."""
    with tempfile.TemporaryDirectory() as folder:
        files = {
            "clients.json": [{"code": "X", "nom": "X", "pays": "BE", "numero_tva": "BE1"}, {"code": "Y", "nom": "Y", "pays": "FR"}],
            "tarifs.json": {"A": [{"depuis": "2027-03-01", "prix": "3"}, {"depuis": "2027-01-01", "prix": "1"}, {"depuis": "2027-02-01", "prix": "2"}]},
            "remises.json": {"A": [{"seuil": 10, "taux": "0.5"}]},
            "commandes.json": [
                {"numero": "1", "client": "X", "date": "2027-12-31", "lignes": [{"article": "A", "quantite": 4}, {"article": "A", "quantite": 6}]},
                {"numero": "2", "client": "Y", "date": "2027-02-28", "lignes": [{"article": "A", "quantite": 9}]},
                {"numero": "3", "client": "Y", "date": "2027-01-31", "lignes": [{"article": "A", "quantite": 1}]},
            ],
            "avoirs.json": [{"numero": "v", "commande": "3", "client": "Y", "emis_le": "2027-02-01", "montant": "1.00"}],
        }
        for name, content in files.items():
            (Path(folder) / name).write_text(json.dumps(content), encoding="utf-8")
        f = Facturation(Depot(folder))
        return (totals(f, "X", 2027, 12)[2], totals(f, "Y", 2027, 2), totals(f, "Y", 2027, 1)[0])


check("other data", other_data, (D("15.00"), (D("17.00"), D("3.40"), D("20.40")), D("1.00")))

if failures:
    print("\n".join(failures))
    sys.exit(1)
