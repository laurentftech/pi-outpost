public final class RomanHiddenTest {
    private static int failures = 0;

    private static void expect(String label, Object got, Object expected) {
        if (!expected.equals(got)) {
            failures++;
            System.out.println(label + ": got " + got + ", expected " + expected);
        }
    }

    private static void rejects(String numeral) {
        try {
            Roman.fromRoman(numeral);
            failures++;
            System.out.println("fromRoman(\"" + numeral + "\") should have thrown");
        } catch (IllegalArgumentException expected) {
            // as specified
        } catch (RuntimeException other) {
            failures++;
            System.out.println("fromRoman(\"" + numeral + "\") threw " + other.getClass().getSimpleName());
        }
    }

    public static void main(String[] args) {
        expect("1", Roman.toRoman(1), "I");
        expect("4", Roman.toRoman(4), "IV");
        expect("9", Roman.toRoman(9), "IX");
        expect("14", Roman.toRoman(14), "XIV");
        expect("40", Roman.toRoman(40), "XL");
        expect("90", Roman.toRoman(90), "XC");
        expect("400", Roman.toRoman(400), "CD");
        expect("1994", Roman.toRoman(1994), "MCMXCIV");
        expect("2026", Roman.toRoman(2026), "MMXXVI");
        expect("3999", Roman.toRoman(3999), "MMMCMXCIX");
        for (int bad : new int[] {0, -1, 4000}) {
            try {
                Roman.toRoman(bad);
                failures++;
                System.out.println("toRoman(" + bad + ") should have thrown");
            } catch (IllegalArgumentException expected) {
                // as specified
            } catch (RuntimeException other) {
                failures++;
                System.out.println("toRoman(" + bad + ") threw " + other.getClass().getSimpleName());
            }
        }
        expect("xiv", Roman.fromRoman("  xiv "), 14);
        for (int i = 1; i <= 3999; i++) {
            if (Roman.fromRoman(Roman.toRoman(i)) != i) {
                failures++;
                System.out.println("round trip fails at " + i);
                break;
            }
        }
        for (String bad : new String[] {"IIII", "IC", "VX", "", "MMMM", "IL", "XM", "VV", "ABC", "IIX"}) rejects(bad);
        if (failures > 0) System.exit(1);
        System.out.println("all hidden tests passed");
    }
}
