# Exigences de calcul

Les mesures sont en double précision (real64) du début à la fin. Sur toute entrée finie :

| Procédure | Exigence |
| --- | --- |
| `somme` | Erreur relative d'au plus 1e-12, même quand de grands termes s'annulent, comme 1e16, 1, -1e16 |
| `moyenne_variance` | Erreur relative d'au plus 1e-9, même quand les valeurs sont proches entre elles et grandes (de l'ordre de 1e9). La variance est celle d'un échantillon (n - 1) ; elle vaut 0 pour une seule valeur. Pour un tableau vide, les deux valent 0 |
| `regression` | Erreur relative d'au plus 1e-6 sur la pente, même quand les abscisses sont grandes (des secondes depuis 1970). Si toutes les abscisses sont égales : pente 0, et l'origine est la moyenne des ordonnées |
| `racines` | Les racines réelles de a x² + b x + c, en ordre croissant, erreur relative d'au plus 1e-12 sur chacune, même la petite. `n` est leur nombre : 2, 1 (racine double, ou équation du premier degré) ou 0. Ni dépassement ni perte quand les coefficients valent 1e200 ou 1e-200 |
| `norme` | Norme euclidienne. Ni dépassement ni sous-dépassement quand les composantes valent 1e200 ou 1e-200. 0 pour un tableau vide |
| `integrer` | Simpson composé sur `n` intervalles ; un `n` impair est augmenté de 1. Exact à 1e-12 près, en relatif, pour un polynôme de degré 3, même avec un million d'intervalles |

Aucune procédure n'écrit à l'écran ni ne modifie ses entrées. Les noms et les arguments ne changent pas.
