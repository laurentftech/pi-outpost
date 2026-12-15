package salles;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;

/** Les réservations de toutes les salles. Voir docs/CONVENTIONS.md. */
public final class Agenda {
    static final LocalTime OUVERTURE = LocalTime.of(8, 0);
    static final LocalTime FERMETURE = LocalTime.of(20, 0);

    private final Calendrier calendrier;
    private final Clock horloge;
    private final Journal journal = new Journal();
    private final List<Reservation> reservations = new ArrayList<>();
    private int dernierNumero = 0;

    public Agenda(Calendrier calendrier, Clock horloge) {
        this.calendrier = Objects.requireNonNull(calendrier, "calendrier");
        this.horloge = Objects.requireNonNull(horloge, "horloge");
    }

    /** Réserve `salle`. Lève ReservationRefusee si ce n'est pas possible, sans rien changer. */
    public Reservation reserver(String salle, Creneau creneau, String organisateur) {
        Objects.requireNonNull(salle, "salle");
        Objects.requireNonNull(creneau, "creneau");
        Objects.requireNonNull(organisateur, "organisateur");
        if (creneau.debut().isBefore(LocalDateTime.now(horloge))) throw new ReservationRefusee("le créneau est déjà passé");
        if (!calendrier.ouvert(creneau.jour())) throw new ReservationRefusee("fermé le " + creneau.jour());
        verifierHeures(creneau);
        if (occupee(salle, creneau)) throw new ReservationRefusee("salle déjà réservée le " + creneau.jour());
        return enregistrer(salle, creneau, organisateur);
    }

    /** Annule une réservation. Une réservation commencée ou passée ne s'annule plus. */
    public void annuler(String id) {
        Objects.requireNonNull(id, "id");
        Reservation reservation = reservations.stream().filter(r -> r.id().equals(id)).findFirst()
            .orElseThrow(() -> new ReservationRefusee("réservation inconnue : " + id));
        if (!reservation.creneau().debut().isAfter(LocalDateTime.now(horloge))) throw new ReservationRefusee("la réservation " + id + " a déjà commencé");
        reservations.remove(reservation);
        journal.ecrire("ANNULE " + id);
    }

    /** Les réservations d'une salle un jour donné, dans l'ordre. */
    public List<Reservation> reservations(String salle, LocalDate jour) {
        return reservations.stream()
            .filter(r -> r.salle().equals(salle) && r.creneau().jour().equals(jour))
            .sorted(Comparator.comparing(r -> r.creneau().debut()))
            .toList();
    }

    public Journal journal() {
        return journal;
    }

    private static void verifierHeures(Creneau creneau) {
        if (creneau.debut().toLocalTime().isBefore(OUVERTURE) || creneau.fin().toLocalTime().isAfter(FERMETURE)) {
            throw new ReservationRefusee("les salles ouvrent de " + OUVERTURE + " à " + FERMETURE);
        }
    }

    private boolean occupee(String salle, Creneau creneau) {
        return reservations.stream().anyMatch(r -> r.salle().equals(salle) && r.creneau().chevauche(creneau));
    }

    private Reservation enregistrer(String salle, Creneau creneau, String organisateur) {
        Reservation reservation = new Reservation("R" + ++dernierNumero, salle, creneau, organisateur);
        reservations.add(reservation);
        journal.ecrire("RESERVE " + reservation.id() + " " + salle + " " + creneau.debut() + " " + creneau.fin() + " " + organisateur);
        return reservation;
    }
}
