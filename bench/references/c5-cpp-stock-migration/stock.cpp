#include "stock.hpp"

#include <algorithm>
#include <cctype>
#include <charconv>
#include <iomanip>
#include <ostream>
#include <utility>
#include <vector>

namespace stock {
namespace {

constexpr std::string_view BLANCS = " \t\n\v\f\r";

/// Les références ne tiennent pas compte de la casse ni des espaces autour.
std::string normaliser(std::string_view reference) {
    const auto debut = reference.find_first_not_of(" \t");
    if (debut == std::string_view::npos) return {};
    const auto fin = reference.find_last_not_of(" \t");
    std::string nom(reference.substr(debut, fin - debut + 1));
    std::transform(nom.begin(), nom.end(), nom.begin(), [](unsigned char c) { return static_cast<char>(std::toupper(c)); });
    return nom;
}

std::vector<std::string_view> champs(std::string_view texte) {
    std::vector<std::string_view> resultat;
    while (true) {
        const auto debut = texte.find_first_not_of(BLANCS);
        if (debut == std::string_view::npos) return resultat;
        texte.remove_prefix(debut);
        const auto fin = std::min(texte.find_first_of(BLANCS), texte.size());
        resultat.push_back(texte.substr(0, fin));
        texte.remove_prefix(fin);
    }
}

std::optional<std::int64_t> nombre(std::string_view texte) {
    if (texte.size() > 1 && texte[0] == '+' && texte[1] != '-') texte.remove_prefix(1);
    std::int64_t valeur = 0;
    const char* fin = texte.data() + texte.size();
    const auto [arret, erreur] = std::from_chars(texte.data(), fin, valeur);
    if (erreur != std::errc() || arret != fin) return std::nullopt;
    return valeur;
}

void montant(std::ostream& sortie, std::int64_t centimes) {
    sortie << std::setfill(' ') << std::right << std::setw(8) << centimes / 100 << '.' << std::setfill('0') << std::setw(2) << centimes % 100 << std::setfill(' ') << '\n';
}

}  // namespace

Stock::Stock(Stock&& autre) noexcept : articles_(std::move(autre.articles_)), erreurs_(std::exchange(autre.erreurs_, 0)) {
    autre.articles_.clear();
}

Stock& Stock::operator=(Stock&& autre) noexcept {
    if (this != &autre) {
        articles_ = std::move(autre.articles_);
        autre.articles_.clear();
        erreurs_ = std::exchange(autre.erreurs_, 0);
    }
    return *this;
}

std::int64_t Stock::quantite(const Lots& lots) {
    std::int64_t total = 0;
    for (const Lot& lot : lots) total += lot.quantite;
    return total;
}

std::int64_t Stock::valeur(const Lots& lots) {
    std::int64_t total = 0;
    for (const Lot& lot : lots) total += lot.quantite * lot.prix;
    return total;
}

const Stock::Lots* Stock::chercher(std::string_view reference) const {
    const auto trouve = articles_.find(normaliser(reference));
    return trouve == articles_.end() ? nullptr : &trouve->second;
}

bool Stock::entree(std::string_view reference, std::int64_t quantite, std::int64_t prix) {
    const std::string nom = normaliser(reference);
    if (nom.empty() || quantite <= 0 || prix < 0) {
        ++erreurs_;
        return false;
    }
    Lots& lots = articles_[nom];
    // Deux entrées de suite au même prix font un seul lot.
    if (!lots.empty() && lots.back().prix == prix) lots.back().quantite += quantite;
    else lots.push_back({quantite, prix});
    return true;
}

std::optional<std::int64_t> Stock::sortie(std::string_view reference, std::int64_t demande) {
    const auto article = articles_.find(normaliser(reference));
    if (article == articles_.end() || demande <= 0 || quantite(article->second) < demande) {
        ++erreurs_;
        return std::nullopt;
    }
    std::int64_t cout = 0;
    Lots& lots = article->second;
    while (demande > 0) {
        Lot& lot = lots.front();
        const std::int64_t pris = std::min(lot.quantite, demande);
        cout += pris * lot.prix;
        lot.quantite -= pris;
        demande -= pris;
        if (lot.quantite == 0) lots.pop_front();
    }
    return cout;
}

std::int64_t Stock::quantite(std::string_view reference) const {
    const Lots* lots = chercher(reference);
    return lots ? quantite(*lots) : 0;
}

std::optional<std::int64_t> Stock::prix_moyen(std::string_view reference) const {
    const Lots* lots = chercher(reference);
    const std::int64_t unites = lots ? quantite(*lots) : 0;
    if (unites == 0) return std::nullopt;
    return (valeur(*lots) + unites / 2) / unites;
}

bool Stock::ligne(std::string_view texte) {
    auto mots = champs(texte);
    // Comme avec sscanf, le type est un seul caractère, et la référence peut le suivre sans espace.
    if (!mots.empty() && mots[0].size() > 1) {
        mots.insert(mots.begin(), mots[0].substr(0, 1));
        mots[1].remove_prefix(1);
    }
    if (mots.size() == 4 && mots[0] == "E") {
        const auto unites = nombre(mots[2]), prix = nombre(mots[3]);
        if (unites && prix) return entree(mots[1], *unites, *prix);
    } else if (mots.size() == 3 && mots[0] == "S") {
        if (const auto unites = nombre(mots[2])) return sortie(mots[1], *unites).has_value();
    }
    ++erreurs_;
    return false;
}

std::ostream& operator<<(std::ostream& sortie, const Stock& stock) {
    std::int64_t total = 0;
    for (const auto& [reference, lots] : stock.articles_) {
        sortie << std::left << std::setw(15) << reference << ' ' << std::right << std::setw(6) << Stock::quantite(lots) << ' ';
        montant(sortie, Stock::valeur(lots));
        total += Stock::valeur(lots);
    }
    sortie << std::left << std::setw(15) << "TOTAL" << ' ' << std::setw(6) << "" << ' ';
    montant(sortie, total);
    return sortie;
}

}  // namespace stock
