# Migration de `stock` vers C++17

`stock.h` et `stock.cpp` deviennent `stock.hpp` et `stock.cpp`. L'ancien en-tête disparaît.

## Interface attendue

```cpp
namespace stock {

class Stock {
public:
    bool entree(std::string_view reference, std::int64_t quantite, std::int64_t prix);
    std::optional<std::int64_t> sortie(std::string_view reference, std::int64_t quantite);
    std::int64_t quantite(std::string_view reference) const;
    std::optional<std::int64_t> prix_moyen(std::string_view reference) const;
    bool ligne(std::string_view texte);
    std::size_t erreurs() const;
    friend std::ostream& operator<<(std::ostream&, const Stock&);   // l'ancien stock_rapport
};

}
```

`true` et une valeur remplacent les anciens 0 et coûts ; `false` et `std::nullopt` remplacent les -1.

## Ce qui ne change pas

Tout le reste : pour les mêmes appels, les mêmes réponses, le même compte d'erreurs et le même rapport, au
caractère près. Ce que l'ancien code fait et que cette page ne cite pas est voulu.

## Les défauts à corriger

1. Les références étaient coupées à 15 caractères. Elles sont maintenant gardées entières. Dans le rapport, une
   référence plus longue que sa colonne la déborde, comme avec `%-15s`.
2. Un lot épuisé n'était jamais rendu, et un stock abandonné non plus. Plus aucune fuite.
3. Copier un `Stock` partageait ses lots. Une copie est maintenant indépendante ; un stock se déplace aussi, et
   celui qu'on a vidé ainsi reste utilisable, vide, sans erreur au compteur.
4. Un texte passé en `string_view` n'est pas forcément terminé par un zéro, et peut être vide.
5. Les quantités et les montants sont en 64 bits partout, y compris sous Windows où `long` n'en a que 32.
6. Une ligne suivie d'un texte en trop (`S VIS 3 x`, ou `S VIS 3 5`) est une erreur et ne change rien. Les espaces
   et les tabulations autour des champs restent admis. Un nombre hors des 64 bits est une erreur.

## Style

Pas de `new`, de `delete` ni de pointeur propriétaire nu. Compile sans avertissement avec
`g++ -std=c++17 -Wall -Wextra -pedantic`.
