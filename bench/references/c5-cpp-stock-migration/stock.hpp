// Stock en lots, premier entré premier sorti.
#pragma once

#include <cstddef>
#include <cstdint>
#include <deque>
#include <iosfwd>
#include <map>
#include <optional>
#include <string>
#include <string_view>

namespace stock {

class Stock {
public:
    Stock() = default;
    Stock(const Stock&) = default;
    Stock& operator=(const Stock&) = default;
    Stock(Stock&& autre) noexcept;
    Stock& operator=(Stock&& autre) noexcept;
    ~Stock() = default;

    bool entree(std::string_view reference, std::int64_t quantite, std::int64_t prix);
    std::optional<std::int64_t> sortie(std::string_view reference, std::int64_t quantite);
    std::int64_t quantite(std::string_view reference) const;
    std::optional<std::int64_t> prix_moyen(std::string_view reference) const;
    bool ligne(std::string_view texte);
    std::size_t erreurs() const { return erreurs_; }
    friend std::ostream& operator<<(std::ostream&, const Stock&);

private:
    struct Lot {
        std::int64_t quantite;
        std::int64_t prix;  // centimes par unité
    };
    using Lots = std::deque<Lot>;  // le plus ancien d'abord

    static std::int64_t quantite(const Lots& lots);
    static std::int64_t valeur(const Lots& lots);
    const Lots* chercher(std::string_view reference) const;

    std::map<std::string, Lots> articles_;
    std::size_t erreurs_ = 0;
};

}  // namespace stock
