package salles;

/** Une réservation enregistrée dans l'agenda. */
public record Reservation(String id, String salle, Creneau creneau, String organisateur) {}
