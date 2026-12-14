// Hidden tests of MIGRATION.md: the old behaviour where it stays, the listed defects where it does not.
#include "stock.hpp"

#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <new>
#include <optional>
#include <sstream>
#include <string>
#include <utility>

static long alive = 0;
void* operator new(std::size_t size) {
    void* p = std::malloc(size ? size : 1);
    if (!p) throw std::bad_alloc();
    ++alive;
    return p;
}
void operator delete(void* p) noexcept { if (p) { --alive; std::free(p); } }
void operator delete(void* p, std::size_t) noexcept { if (p) { --alive; std::free(p); } }

using stock::Stock;
static int failures = 0;

static std::string show(const std::string& value) { return value; }
static std::string show(bool value) { return value ? "true" : "false"; }
static std::string show(std::int64_t value) { return std::to_string(value); }
static std::string show(const std::optional<std::int64_t>& value) { return value ? std::to_string(*value) : "none"; }
static std::string report(const Stock& s) { std::ostringstream out; out << s; return out.str(); }

template <class T> static void check(const char* name, const T& got, const std::string& expected) {
    if (show(got) != expected) { ++failures; std::cout << name << ": got [" << show(got) << "], expected [" << expected << "]\n"; }
}
static std::int64_t errors(const Stock& s) { return static_cast<std::int64_t>(s.erreurs()); }

static void behaviour() {
    Stock s;
    check("empty report", report(s), "TOTAL                         0.00\n");
    check("entry", s.entree("vis", 10, 125), "true");
    check("entry, another price", s.entree(" VIS\t", 10, 150), "true");
    check("entry, same price as the last lot", s.entree("Vis", 5, 150), "true");
    check("entry, back to the first price", s.entree("vis", 1, 125), "true");
    check("quantity", s.quantite("viS "), "26");
    check("average, rounded", s.prix_moyen("vis"), "139");  // 3625 / 26 = 139.4
    check("FIFO across lots", s.sortie("VIS", 12), "1550");
    check("too many", s.sortie("VIS", 15), "none");
    check("nothing taken", s.quantite("VIS"), "14");
    check("unknown article", s.sortie("ECR", 1), "none");
    check("zero out", s.sortie("VIS", 0), "none");
    check("zero in", s.entree("VIS", 0, 5), "false");
    check("negative price", s.entree("VIS", 1, -1), "false");
    check("no reference", s.entree("  ", 1, 1), "false");
    check("errors", errors(s), "6");
    check("free articles", s.entree("CADEAU", 3, 0), "true");
    check("average of free articles", s.prix_moyen("cadeau"), "0");
    check("reading is no error", s.quantite("INCONNU"), "0");
    check("average of an unknown article", s.prix_moyen("INCONNU"), "none");
    check("errors unchanged", errors(s), "6");
    check("the last lot goes out", s.sortie("VIS", 14), "2075");
    check("average once sold out", s.prix_moyen("VIS"), "none");
    s.entree("ABC", 2, 1005);
    s.entree("AB-1", 1, 99);
    check("report: sorted, sold-out articles kept", report(s),
          "AB-1                 1        0.99\n"
          "ABC                  2       20.10\n"
          "CADEAU               3        0.00\n"
          "VIS                  0        0.00\n"
          "TOTAL                        21.09\n");
    Stock half;
    half.entree("A", 1, 1);
    half.entree("A", 1, 2);
    check("average, half up", half.prix_moyen("A"), "2");
}

static void lines() {
    Stock s;
    check("line in", s.ligne("E vis 10 125"), "true");
    check("line with blanks", s.ligne(" \tE\tvis   2 125 \t"), "true");
    check("line out", s.ligne("S VIS 3"), "true");
    check("what lines did", s.quantite("VIS"), "9");
    check("signed numbers", s.ligne("E vis +1 125"), "true");
    check("type and reference together", s.ligne("Svis 1"), "true");
    const char* wrong[] = {"", "   ", "S VIS 3 x", "S VIS 3 5", "E VIS 3", "E VIS 3 5 7", "e VIS 1 1", "X VIS 1", "S VIS", "S VIS 2x", "S VIS 99", "S VIS -1", "E VIS 3 99999999999999999999", "S VIS deux"};
    for (const char* text : wrong) check(text, s.ligne(text), "false");
    check("nothing changed", s.quantite("VIS"), "9");
    check("each wrong line counts once", errors(s), "14");
    const std::string longer = "S VIS 1234";
    check("a view that stops early", s.ligne(std::string_view(longer).substr(0, 7)), "true");
    check("what it took", s.quantite("VIS"), "8");
    const std::string pair = "VISECR";
    check("a reference that stops early", s.quantite(std::string_view(pair).substr(0, 3)), "8");
    check("an empty view", s.quantite(std::string_view()), "0");
}

static void defects() {
    Stock s;
    s.entree("ROULEMENT-A-BILLES-6204", 2, 350);
    s.entree("ROULEMENT-A-BILLES-6205", 1, 410);
    s.ligne("E roulement-a-billes-6206 4 100");
    check("long references are apart", s.quantite("roulement-a-billes-6204"), "2");
    check("long reference by line", s.quantite("ROULEMENT-A-BILLES-6206"), "4");
    check("long references overflow their column", report(s),
          "ROULEMENT-A-BILLES-6204      2        7.00\n"
          "ROULEMENT-A-BILLES-6205      1        4.10\n"
          "ROULEMENT-A-BILLES-6206      4        4.00\n"
          "TOTAL                        15.10\n");
    Stock big;
    big.entree("OR", 3000000000, 600000);
    check("64-bit value", big.prix_moyen("OR"), "600000");
    check("64-bit cost", big.sortie("OR", 2000000000), "1200000000000000");
    check("64-bit report", report(big), "OR              1000000000 6000000000000.00\nTOTAL                  6000000000000.00\n");

    Stock a;
    a.entree("VIS", 10, 100);
    a.sortie("X", 1);
    Stock b = a;
    b.sortie("VIS", 4);
    b.entree("ECR", 1, 1);
    check("a copy is apart", a.quantite("VIS"), "10");
    check("a copy has its own articles", a.quantite("ECR"), "0");
    check("a copy keeps the errors", errors(b), "1");
    a = b;
    a.sortie("VIS", 1);
    check("an assigned copy is apart", b.quantite("VIS"), "6");
    const Stock& same = a;
    a = same;
    check("assigned to itself", a.quantite("VIS"), "5");
    Stock c = std::move(a);
    check("moved", c.quantite("VIS"), "5");
    check("moved: the errors go too", errors(c), "1");
    check("left empty", report(a), "TOTAL                         0.00\n");
    check("left without errors", errors(a), "0");
    check("left usable", a.entree("VIS", 1, 1), "true");
    Stock d;
    d.entree("OLD", 1, 1);
    d = std::move(c);
    check("moved by assignment", d.quantite("VIS"), "5");
    check("the old content is gone", d.quantite("OLD"), "0");
    check("left without errors, assigned", errors(c), "0");
}

static void leaks() {
    Stock s;
    s.entree("VIS", 1, 1);
    s.sortie("VIS", 1);
    s.entree("VIS", 1, 2);
    const long start = alive;
    for (int i = 0; i < 2000; ++i) {
        s.entree("VIS", 1, 3 + i);
        s.sortie("VIS", 1);
    }
    if (alive - start > 64) { ++failures; std::cout << "spent lots are kept: " << alive - start << "\n"; }
}

int main() {
    std::cout << "";
    const long start = alive;
    behaviour();
    lines();
    defects();
    leaks();
    if (alive != start) { ++failures; std::cout << "leaked: " << alive - start << " allocation(s)\n"; }
    return failures ? 1 : 0;
}
