#include "stock.h"

#include <ctype.h>
#include <stdio.h>
#include <string.h>

/* Les références ne tiennent pas compte de la casse ni des espaces autour. */
static void normaliser(char *cible, const char *source) {
    int n = 0;
    while (*source == ' ' || *source == '\t') source++;
    while (*source && n < 15) cible[n++] = toupper(*source++);
    while (n > 0 && (cible[n - 1] == ' ' || cible[n - 1] == '\t')) n--;
    cible[n] = 0;
}

static Article *chercher(const Stock *s, const char *reference) {
    char nom[16];
    normaliser(nom, reference);
    for (Article *a = s->articles; a; a = a->suivant)
        if (strcmp(a->reference, nom) == 0) return a;
    return NULL;
}

void stock_init(Stock *s) {
    s->articles = NULL;
    s->erreurs = 0;
}

int stock_entree(Stock *s, const char *reference, long quantite, long prix) {
    char nom[16];
    normaliser(nom, reference);
    if (nom[0] == 0 || quantite <= 0 || prix < 0) {
        s->erreurs++;
        return -1;
    }
    Article *a = chercher(s, reference);
    if (!a) {
        a = new Article;
        strcpy(a->reference, nom);
        a->lots = NULL;
        /* La liste reste triée par référence. */
        Article **p = &s->articles;
        while (*p && strcmp((*p)->reference, nom) < 0) p = &(*p)->suivant;
        a->suivant = *p;
        *p = a;
    }
    Lot **l = &a->lots;
    Lot *dernier = NULL;
    while (*l) {
        dernier = *l;
        l = &(*l)->suivant;
    }
    /* Deux entrées de suite au même prix font un seul lot. */
    if (dernier && dernier->prix == prix) {
        dernier->quantite += quantite;
        return 0;
    }
    *l = new Lot;
    (*l)->quantite = quantite;
    (*l)->prix = prix;
    (*l)->suivant = NULL;
    return 0;
}

long stock_sortie(Stock *s, const char *reference, long quantite) {
    Article *a = chercher(s, reference);
    if (!a || quantite <= 0 || stock_quantite(s, reference) < quantite) {
        s->erreurs++;
        return -1;
    }
    long cout = 0;
    while (quantite > 0) {
        Lot *l = a->lots;
        long pris = l->quantite < quantite ? l->quantite : quantite;
        cout += pris * l->prix;
        l->quantite -= pris;
        quantite -= pris;
        if (l->quantite == 0) a->lots = l->suivant; /* le lot n'est jamais rendu */
    }
    return cout;
}

long stock_quantite(const Stock *s, const char *reference) {
    long total = 0;
    Article *a = chercher(s, reference);
    if (a)
        for (Lot *l = a->lots; l; l = l->suivant) total += l->quantite;
    return total;
}

long stock_prix_moyen(const Stock *s, const char *reference) {
    long quantite = stock_quantite(s, reference), valeur = 0;
    if (quantite == 0) return -1;
    for (Lot *l = chercher(s, reference)->lots; l; l = l->suivant) valeur += l->quantite * l->prix;
    return (valeur + quantite / 2) / quantite;
}

int stock_ligne(Stock *s, const char *ligne) {
    char type, reference[16];
    long quantite, prix;
    int lus = sscanf(ligne, " %c %15s %ld %ld", &type, reference, &quantite, &prix);
    if (type == 'E' && lus == 4) return stock_entree(s, reference, quantite, prix);
    if (type == 'S' && lus == 3) return stock_sortie(s, reference, quantite) < 0 ? -1 : 0;
    s->erreurs++;
    return -1;
}

void stock_rapport(const Stock *s, char *sortie) {
    long total = 0;
    *sortie = 0;
    for (Article *a = s->articles; a; a = a->suivant) {
        long quantite = 0, valeur = 0;
        for (Lot *l = a->lots; l; l = l->suivant) {
            quantite += l->quantite;
            valeur += l->quantite * l->prix;
        }
        sortie += sprintf(sortie, "%-15s %6ld %8ld.%02ld\n", a->reference, quantite, valeur / 100, valeur % 100);
        total += valeur;
    }
    sprintf(sortie, "%-15s %6s %8ld.%02ld\n", "TOTAL", "", total / 100, total % 100);
}
