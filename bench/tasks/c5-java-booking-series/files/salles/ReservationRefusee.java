package salles;

/** L'agenda refuse la demande ; le message dit pourquoi à la personne qui réserve. */
public class ReservationRefusee extends RuntimeException {
    public ReservationRefusee(String message) {
        super(message);
    }
}
