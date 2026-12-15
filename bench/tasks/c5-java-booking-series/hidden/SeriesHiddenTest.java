import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.Callable;
import salles.*;

/** Hidden tests of docs/SERIES.md and docs/CONVENTIONS.md. */
public class SeriesHiddenTest {
    static int failures = 0;

    /** A clock the tests move. */
    static final class Hands extends Clock {
        LocalDateTime now;
        Hands(String now) { this.now = LocalDateTime.parse(now); }
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now.toInstant(ZoneOffset.UTC); }
    }

    static void check(String name, Callable<Object> run, Object expected) {
        Object got;
        try { got = run.call(); } catch (Throwable error) { got = error.getClass().getSimpleName() + ": " + error.getMessage(); }
        if (!Objects.equals(got, expected)) { failures++; System.out.println(name + ": got " + got + ", expected " + expected); }
    }

    static String kind(Runnable run) {
        try { run.run(); return "nothing thrown"; } catch (Throwable error) { return error.getClass().getSimpleName(); }
    }

    static Creneau slot(String day, int from, int to) {
        LocalDate date = LocalDate.parse(day);
        return new Creneau(date.atTime(from, 0), date.atTime(to, 0));
    }
    static LocalDate day(String text) { return LocalDate.parse(text); }
    static Agenda agenda(Clock clock, String... closed) { return new Agenda(new Calendrier(Set.copyOf(Arrays.stream(closed).map(LocalDate::parse).toList())), clock); }
    static Agenda agenda(String... closed) { return agenda(new Hands("2026-01-01T00:00"), closed); }
    static String days(List<Reservation> list) { return String.join(" ", list.stream().map(r -> r.creneau().jour().toString()).toList()); }
    static String ids(List<Reservation> list) { return String.join(" ", list.stream().map(Reservation::id).toList()); }
    static Recurrence weekly(int every, String until) { return new Recurrence(Frequence.HEBDOMADAIRE, every, day(until)); }
    static Recurrence monthly(int every, String until) { return new Recurrence(Frequence.MENSUELLE, every, day(until)); }
    static String planned(Agenda agenda, Creneau first, Recurrence recurrence) { return days(agenda.reserverSerie("A", first, recurrence, "ana").reservations()); }

    public static void main(String[] args) {
        // Dates.
        check("weekly, until included", () -> planned(agenda(), slot("2026-11-03", 9, 10), weekly(1, "2026-11-24")), "2026-11-03 2026-11-10 2026-11-17 2026-11-24");
        check("every other week, until between two", () -> planned(agenda(), slot("2026-11-03", 9, 10), weekly(2, "2026-11-30")), "2026-11-03 2026-11-17");
        check("weekly, a closed day is skipped", () -> planned(agenda("2026-11-10"), slot("2026-11-03", 9, 10), weekly(1, "2026-11-17")), "2026-11-03 2026-11-17");
        check("weekly, the first day is closed", () -> planned(agenda("2026-11-03"), slot("2026-11-03", 9, 10), weekly(1, "2026-11-17")), "2026-11-10 2026-11-17");
        check("monthly, short months, and back to the 31st", () -> planned(agenda(), slot("2026-03-31", 9, 10), monthly(1, "2026-07-31")), "2026-03-31 2026-04-30 2026-06-01 2026-06-30 2026-07-31");
        check("monthly, every other month from the 31st", () -> planned(agenda(), slot("2026-12-31", 9, 10), monthly(2, "2027-04-30")), "2026-12-31 2027-03-01 2027-04-30");
        check("monthly, put off past a holiday", () -> planned(agenda("2026-06-01"), slot("2026-04-30", 9, 10), monthly(1, "2026-05-30")), "2026-04-30 2026-06-02");
        check("monthly, the first day put off", () -> planned(agenda(), slot("2026-08-01", 9, 10), monthly(1, "2026-09-01")), "2026-08-03 2026-09-01");
        check("the hours are the first one's", () -> agenda().reserverSerie("A", slot("2026-11-03", 14, 16), weekly(1, "2026-11-10"), "ana").reservations().get(1).creneau(), slot("2026-11-10", 14, 16));

        // Numbers, journal, and what a series leaves in the agenda.
        check("numbers follow on", () -> {
            Agenda a = agenda();
            a.reserver("B", slot("2026-11-02", 9, 10), "bob");
            Serie first = a.reserverSerie("A", slot("2026-11-03", 9, 10), weekly(1, "2026-11-10"), "ana");
            Serie second = a.reserverSerie("A", slot("2026-11-04", 9, 10), weekly(1, "2026-11-04"), "ana");
            return first.id() + " " + ids(first.reservations()) + " | " + second.id() + " " + ids(second.reservations()) + " | " + ids(a.reservations("A", day("2026-11-10")));
        }, "S1 R2 R3 | S2 R4 | R3");
        check("the journal", () -> {
            Agenda a = agenda();
            a.reserverSerie("A", slot("2026-11-03", 9, 10), weekly(1, "2026-11-10"), "ana");
            a.annulerSerie("S1", day("2026-11-04"));
            return a.journal().lignes();
        }, List.of("RESERVE R1 A 2026-11-03T09:00 2026-11-03T10:00 ana", "RESERVE R2 A 2026-11-10T09:00 2026-11-10T10:00 ana", "ANNULE R2"));

        // Refusals: whole, and traceless.
        check("every taken date is named, and nothing is left behind", () -> {
            Agenda a = agenda();
            a.reserver("A", slot("2026-11-10", 9, 11), "bob");
            a.reserver("A", slot("2026-11-24", 8, 10), "bob");
            a.reserver("A", slot("2026-11-17", 10, 11), "bob");
            String message;
            try { a.reserverSerie("A", slot("2026-11-03", 9, 10), weekly(1, "2026-12-01"), "ana"); return "accepted"; }
            catch (ReservationRefusee refused) { message = refused.getMessage(); }
            boolean named = message.contains("2026-11-10") && message.contains("2026-11-24") && !message.contains("2026-11-17") && !message.contains("2026-11-03");
            Serie next = a.reserverSerie("A", slot("2026-11-04", 9, 10), weekly(1, "2026-11-04"), "ana");
            return named + " " + a.reservations("A", day("2026-11-03")).size() + " " + a.journal().lignes().size() + " " + next.id() + " " + ids(next.reservations());
        }, "true 0 4 S1 R4");
        check("60 occurrences are accepted", () -> agenda().reserverSerie("A", slot("2026-01-05", 9, 10), weekly(1, "2027-02-22"), "ana").reservations().size(), 60);
        check("61 are refused", () -> kind(() -> agenda().reserverSerie("A", slot("2026-01-05", 9, 10), weekly(1, "2027-03-01"), "ana")), "ReservationRefusee");
        check("61 planned, one of them closed", () -> agenda("2026-01-12").reserverSerie("A", slot("2026-01-05", 9, 10), weekly(1, "2027-03-01"), "ana").reservations().size(), 60);
        check("none left once closed days are skipped", () -> kind(() -> agenda().reserverSerie("A", slot("2026-11-07", 9, 10), weekly(1, "2026-11-28"), "ana")), "ReservationRefusee");
        check("outside opening hours", () -> kind(() -> agenda().reserverSerie("A", slot("2026-11-03", 19, 21), weekly(1, "2026-11-10"), "ana")), "ReservationRefusee");
        check("already past", () -> kind(() -> agenda(new Hands("2026-11-03T09:30")).reserverSerie("A", slot("2026-11-03", 9, 10), weekly(1, "2026-11-10"), "ana")), "ReservationRefusee");
        check("another room is free", () -> {
            Agenda a = agenda();
            a.reserver("B", slot("2026-11-03", 9, 10), "bob");
            return planned(a, slot("2026-11-03", 9, 10), weekly(1, "2026-11-03"));
        }, "2026-11-03");

        // Arguments.
        check("an interval of zero", () -> kind(() -> agenda().reserverSerie("A", slot("2026-11-03", 9, 10), weekly(0, "2026-11-10"), "ana")), "IllegalArgumentException");
        check("until before the first", () -> kind(() -> agenda().reserverSerie("A", slot("2026-11-03", 9, 10), weekly(1, "2026-11-02"), "ana")), "IllegalArgumentException");
        for (int i = 0; i < 4; i++) {
            int missing = i;
            check("null argument " + i, () -> {
                try {
                    agenda().reserverSerie(missing == 0 ? null : "A", missing == 1 ? null : slot("2026-11-03", 9, 10), missing == 2 ? null : weekly(1, "2026-11-10"), missing == 3 ? null : "ana");
                    return "accepted";
                } catch (NullPointerException error) { return error.getMessage(); }
            }, List.of("salle", "premier", "recurrence", "organisateur").get(i));
        }

        // Cancelling.
        check("from a day, included", () -> {
            Agenda a = agenda();
            a.reserverSerie("A", slot("2026-11-03", 9, 10), weekly(1, "2026-11-24"), "ana");
            return days(a.annulerSerie("S1", day("2026-11-10"))) + " | " + a.reservations("A", day("2026-11-03")).size() + a.reservations("A", day("2026-11-17")).size();
        }, "2026-11-10 2026-11-17 2026-11-24 | 10");
        check("what has begun stays", () -> {
            Hands clock = new Hands("2026-11-01T00:00");
            Agenda a = agenda(clock);
            a.reserverSerie("A", slot("2026-11-03", 9, 10), weekly(1, "2026-11-17"), "ana");
            clock.now = LocalDateTime.parse("2026-11-10T09:00");
            return days(a.annulerSerie("S1", day("2026-11-01"))) + " | " + a.reservations("A", day("2026-11-10")).size();
        }, "2026-11-17 | 1");
        check("one already cancelled alone", () -> {
            Agenda a = agenda();
            a.reserverSerie("A", slot("2026-11-03", 9, 10), weekly(1, "2026-11-17"), "ana");
            a.annuler("R2");
            a.reserver("A", slot("2026-11-10", 9, 10), "bob");
            return ids(a.annulerSerie("S1", day("2026-11-01"))) + " | " + ids(a.reservations("A", day("2026-11-10"))) + " | " + a.annulerSerie("S1", day("2026-11-01")).size();
        }, "R1 R3 | R4 | 0");
        check("an unknown series", () -> kind(() -> agenda().annulerSerie("S1", day("2026-11-01"))), "ReservationRefusee");
        check("null when cancelling", () -> kind(() -> agenda().annulerSerie(null, day("2026-11-01"))), "NullPointerException");

        // Lists given out.
        check("lists cannot be changed, and do not change", () -> {
            Agenda a = agenda();
            Serie s = a.reserverSerie("A", slot("2026-11-03", 9, 10), weekly(1, "2026-11-10"), "ana");
            List<Reservation> gone = new ArrayList<>();
            String first = kind(() -> s.reservations().remove(0));
            gone.addAll(a.annulerSerie("S1", day("2026-11-10")));
            Agenda b = agenda();
            b.reserverSerie("A", slot("2026-11-03", 9, 10), weekly(1, "2026-11-10"), "ana");
            List<Reservation> given = b.annulerSerie("S1", day("2026-11-10"));
            return first + " " + kind(() -> given.remove(0)) + " " + s.reservations().size() + " " + gone.size();
        }, "UnsupportedOperationException UnsupportedOperationException 2 1");

        // What was there before.
        check("a plain reservation", () -> new Reservation("R1", "A", slot("2026-11-03", 9, 10), "ana"), agenda().reserver("A", slot("2026-11-03", 9, 10), "ana"));
        if (failures > 0) { System.out.println(failures + " failure(s)"); System.exit(1); }
    }
}
