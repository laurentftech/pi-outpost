/**
 * Roman numerals for the archive's document references (for example "Tome XIV").
 */
public final class Roman {
    private Roman() {}

    /**
     * Writes 1 to 3999 in standard Roman numerals: subtractive forms (IV, IX, XL, XC, CD, CM),
     * no symbol repeated more than three times. Throws IllegalArgumentException outside 1..3999.
     */
    public static String toRoman(int value) {
        throw new UnsupportedOperationException("to do");
    }

    /**
     * Reads a numeral written by toRoman, ignoring case and surrounding spaces. Anything that
     * toRoman would not have written ("IIII", "IC", "VX", "", "MMMM", letters other than
     * I V X L C D M) throws IllegalArgumentException.
     */
    public static int fromRoman(String numeral) {
        throw new UnsupportedOperationException("to do");
    }
}
