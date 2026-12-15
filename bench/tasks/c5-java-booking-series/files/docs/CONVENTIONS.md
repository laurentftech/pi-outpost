# Conventions du projet

- Java 17 ou plus, aucune dépendance. Tout est dans le paquet `salles`.
- **L'API publique existante ne change pas** : d'autres équipes l'utilisent. `Reservation` garde ses quatre champs.
- **Un argument nul** lève `NullPointerException` avec le nom du paramètre pour message.
- **Un argument qui n'a pas de sens** (une durée négative, par exemple) lève `IllegalArgumentException`.
- **Une demande sensée que l'agenda ne peut pas satisfaire** lève `ReservationRefusee`.
- **Tout ou rien** : une demande refusée ne laisse aucune trace, ni réservation, ni ligne de journal, ni
  numéro consommé.
- **L'heure vient de l'horloge** donnée à l'agenda, jamais de l'horloge du système.
- **Les listes rendues** ne sont pas modifiables, et ne changent pas quand l'agenda change.
- **Chaque changement est écrit au journal**, une ligne par réservation faite ou annulée, au format actuel.
