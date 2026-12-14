package salles;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.Set;

/** Les jours où les salles sont fermées : le week-end et les jours fériés donnés. */
public final class Calendrier {
    private final Set<LocalDate> feries;

    public Calendrier(Set<LocalDate> feries) {
        this.feries = Set.copyOf(feries);
    }

    public boolean ouvert(LocalDate jour) {
        return jour.getDayOfWeek() != DayOfWeek.SATURDAY && jour.getDayOfWeek() != DayOfWeek.SUNDAY && !feries.contains(jour);
    }
}
