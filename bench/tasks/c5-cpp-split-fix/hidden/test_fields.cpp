#include <iostream>
#include <string>
#include <vector>
#include "fields.hpp"

static int failures = 0;

static void expect(const std::string& label, const std::vector<std::string>& got, const std::vector<std::string>& expected) {
    if (got != expected) {
        ++failures;
        std::cout << label << ": got";
        for (const auto& field : got) std::cout << " [" << field << "]";
        std::cout << "\n";
    }
}

int main() {
    expect("simple", splitFields("a;b;c"), {"a", "b", "c"});
    expect("trim", splitFields("  a ; b  ;c  "), {"a", "b", "c"});
    expect("tabs", splitFields("\ta\t;\tb"), {"a", "b"});
    expect("inner spaces", splitFields(" vis à bois ; 3 "), {"vis à bois", "3"});
    expect("quoted separator", splitFields("REF;\"a;b\";1"), {"REF", "a;b", "1"});
    expect("doubled quote", splitFields("\"il a dit \"\"oui\"\"\";x"), {"il a dit \"oui\"", "x"});
    expect("empty middle", splitFields("a;;b"), {"a", "", "b"});
    expect("empty last", splitFields("a;b;"), {"a", "b", ""});
    expect("empty line", splitFields(""), {""});
    expect("crlf", splitFields("a;b\r"), {"a", "b"});
    expect("other separator", splitFields("a,b , c", ','), {"a", "b", "c"});
    expect("single char", splitFields("x"), {"x"});
    if (failures > 0) return 1;
    std::cout << "all hidden tests passed\n";
    return 0;
}
