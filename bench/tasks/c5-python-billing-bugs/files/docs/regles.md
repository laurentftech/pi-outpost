# Règles de facturation

Ces règles font foi. Le code doit les suivre, y compris là où un test ne le vérifie pas.

1. **Arrondi.** Chaque ligne est arrondie au centime, la demie allant toujours vers le haut
   (2,125 devient 2,13 ; 2,135 devient 2,14). Les totaux additionnent des montants déjà arrondis.
2. **Tarif.** Le prix d'une ligne est celui en vigueur à la date de la commande. Un tarif s'applique
   à partir de son jour de début, inclus.
3. **Remise de volume.** Le seuil s'apprécie par article sur toute la commande : deux lignes de 60 du même
   article comptent pour 120. Le seuil est inclus. La remise s'applique alors à chacune de ces lignes.
4. **Avoirs.** Un avoir est déduit du relevé du mois où il est émis, quelle que soit la date de la
   commande d'origine.
5. **TVA.** Calculée sur le total hors taxes du relevé, avoirs déduits, puis arrondie. Elle est de 20 %,
   sauf pour un client de l'Union européenne hors de France qui a un numéro de TVA : 0 %.
6. **Mois.** Un relevé couvre du premier au dernier jour du mois, inclus.
7. **Devis.** Simuler un devis ne change jamais une commande ni un relevé.
8. **Lecture des fichiers.** Chaque fichier de `donnees/` n'est lu qu'une fois par dépôt : le partage réseau
   est lent. `Depot.lectures` compte ces lectures et la production le surveille.
