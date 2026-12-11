#include "fields.hpp"
namespace {
bool blank(char c) { return c == ' ' || c == '\t'; }
std::string trim(const std::string& t) {
    std::size_t s = 0, e = t.size();
    while (s < e && blank(t[s])) ++s;
    while (e > s && blank(t[e - 1])) --e;
    return t.substr(s, e - s);
}
}
std::vector<std::string> splitFields(const std::string& input, char separator) {
    std::string line = input;
    if (!line.empty() && line.back() == '\r') line.pop_back();
    std::vector<std::string> fields;
    std::string current;
    bool quoted = false, wasQuoted = false;
    for (std::size_t i = 0; i < line.size(); ++i) {
        char c = line[i];
        if (quoted) {
            if (c == '"') {
                if (i + 1 < line.size() && line[i + 1] == '"') { current += '"'; ++i; }
                else quoted = false;
            } else current += c;
        } else if (c == '"') { quoted = true; wasQuoted = true; current = trim(current).empty() ? std::string() : current; }
        else if (c == separator) { fields.push_back(wasQuoted ? current : trim(current)); current.clear(); wasQuoted = false; }
        else if (!(wasQuoted && blank(c))) current += c;
    }
    fields.push_back(wasQuoted ? current : trim(current));
    return fields;
}
