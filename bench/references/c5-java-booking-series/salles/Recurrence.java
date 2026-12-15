package salles;

import java.time.LocalDate;
import java.util.Objects;

/** Comment un créneau se répète, jusqu'au jour `jusquAu` inclus. */
public record Recurrence(Frequence frequence, int intervalle, LocalDate jusquAu) {
    public Recurrence {
        Objects.requireNonNull(frequence, "frequence");
        Objects.requireNonNull(jusquAu, "jusquAu");
        if (intervalle < 1) throw new IllegalArgumentException("l'intervalle vaut au moins 1");
    }

    /** La n-ième date prévue, comptée depuis la première : un mois court ne décale pas les suivants. */
    LocalDate datePrevue(LocalDate premiere, int rang) {
        long pas = (long) rang * intervalle;
        return frequence == Frequence.HEBDOMADAIRE ? premiere.plusWeeks(pas) : premiere.plusMonths(pas);
    }
}
