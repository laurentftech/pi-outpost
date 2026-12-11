#pragma once
#include <string>
#include <vector>

// Splits one line of a supplier's export into its fields.
//
// - Fields are separated by `separator`.
// - Spaces and tabs around each field are removed; spaces inside a field are kept.
// - A field between double quotes may contain the separator; the quotes are removed,
//   and two double quotes inside it ("") stand for one.
// - An empty line gives one empty field; "a;;b" gives three fields, the middle one empty.
// - A trailing "\r" (a line read from a Windows file) is not part of the last field.
std::vector<std::string> splitFields(const std::string& line, char separator = ';');
