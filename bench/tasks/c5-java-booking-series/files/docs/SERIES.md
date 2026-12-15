# Réservations récurrentes

À ajouter à l'agenda.

## API

```java
public record Recurrence(Frequence frequence, int intervalle, LocalDate jusquAu)
public enum Frequence { HEBDOMADAIRE, MENSUELLE }
public record Serie(String id, List<Reservation> reservations)

// dans Agenda
public Serie reserverSerie(String salle, Creneau premier, Recurrence recurrence, String organisateur)
public List<Reservation> annulerSerie(String serie, LocalDate aPartirDu)
```

`intervalle` vaut au moins 1 : `HEBDOMADAIRE, 2` veut dire une semaine sur deux.

## Dates prévues

- La première date prévue est celle du créneau `premier` ; toutes les occurrences ont ses heures.
- `jusquAu` est inclus. Il ne peut pas précéder `premier`.
- **Mensuelle** : le même jour du mois. Un mois trop court prend son dernier jour, et le mois d'après revient au
  jour d'origine : 31 janvier, 28 février, 31 mars.

## Jours fermés

- **Hebdomadaire** : une date prévue un jour fermé est sautée.
- **Mensuelle** : elle est reportée au premier jour ouvert qui suit. `jusquAu` borne les dates prévues, pas les
  dates reportées.

## Enregistrement

- Une série compte de 1 à 60 occurrences, une fois les jours fermés sautés. Sinon elle est refusée.
- Les règles d'une réservation simple valent pour chaque occurrence.
- Si la salle est prise à certaines dates, le message du refus les cite **toutes**, au format `2026-11-03`.
- Les séries sont numérotées `S1`, `S2`… Leurs occurrences sont des réservations ordinaires, numérotées à la suite
  des autres, dans l'ordre des dates. Elles s'annulent aussi une par une avec `annuler`.

## Annulation

- `annulerSerie` annule les occurrences restantes dont la date est le jour `aPartirDu` ou après, sauf celles qui ont
  déjà commencé, qui sont laissées sans erreur. Elle rend celles qu'elle a annulées, dans l'ordre des dates, et une liste vide
  s'il n'y en a plus.
- Une série inconnue est refusée.
