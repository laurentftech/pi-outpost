public final class Roman {
    private Roman() {}
    private static final int[] V = {1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1};
    private static final String[] S = {"M", "CM", "D", "CD", "C", "XC", "L", "XL", "X", "IX", "V", "IV", "I"};
    public static String toRoman(int value) {
        if (value < 1 || value > 3999) throw new IllegalArgumentException("out of range: " + value);
        StringBuilder out = new StringBuilder();
        for (int i = 0; i < V.length; i++) while (value >= V[i]) { out.append(S[i]); value -= V[i]; }
        return out.toString();
    }
    public static int fromRoman(String numeral) {
        String s = numeral.trim().toUpperCase();
        if (!s.matches("M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})") || s.isEmpty()) throw new IllegalArgumentException(numeral);
        int total = 0, i = 0;
        for (int k = 0; k < V.length; k++) while (s.startsWith(S[k], i)) { total += V[k]; i += S[k].length(); }
        return total;
    }
}
