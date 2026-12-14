package salles;

import java.time.LocalDate;
import java.time.LocalDateTime;

/** Un créneau dans une journée. La fin est exclue : 9 h-10 h et 10 h-11 h ne se chevauchent pas. */
public record Creneau(LocalDateTime debut, LocalDateTime fin) {
    public Creneau {
        if (!debut.isBefore(fin)) throw new IllegalArgumentException("créneau vide ou à l'envers");
        if (!debut.toLocalDate().equals(fin.toLocalDate())) throw new IllegalArgumentException("un créneau tient dans une journée");
    }

    public LocalDate jour() {
        return debut.toLocalDate();
    }

    public boolean chevauche(Creneau autre) {
        return debut.isBefore(autre.fin) && autre.debut.isBefore(fin);
    }
}
