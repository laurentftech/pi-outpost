// Build and run: g++ -std=c++17 -o fields_demo main.cpp fields.cpp && ./fields_demo
#include <iostream>
#include "fields.hpp"

int main() {
    for (const auto& field : splitFields("  REF-12 ; \"Vis, écrou; rondelle\" ; 4,50  ")) std::cout << '[' << field << "]\n";
}
