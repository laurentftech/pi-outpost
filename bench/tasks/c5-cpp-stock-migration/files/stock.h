/* Stock en lots, premier entré premier sorti. Écrit en 1997. */
#ifndef STOCK_H
#define STOCK_H

struct Lot {
    long quantite;
    long prix;          /* centimes par unité */
    Lot *suivant;
};

struct Article {
    char reference[16];
    Lot *lots;          /* le plus ancien d'abord */
    Article *suivant;
};

struct Stock {
    Article *articles;
    int erreurs;
};

void stock_init(Stock *s);
/* 0 si c'est fait, -1 sinon. */
int stock_entree(Stock *s, const char *reference, long quantite, long prix);
/* Le coût des unités sorties, en centimes, ou -1. */
long stock_sortie(Stock *s, const char *reference, long quantite);
long stock_quantite(const Stock *s, const char *reference);
/* Prix moyen en centimes, arrondi ; -1 si l'article est inconnu ou épuisé. */
long stock_prix_moyen(const Stock *s, const char *reference);
/* "E REF QUANTITE PRIX" ou "S REF QUANTITE" ; 0 si c'est fait, -1 sinon. */
int stock_ligne(Stock *s, const char *ligne);
void stock_rapport(const Stock *s, char *sortie);

#endif
