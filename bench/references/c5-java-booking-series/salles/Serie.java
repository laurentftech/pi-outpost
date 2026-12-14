package salles;

import java.util.List;

/** Une série, telle qu'elle a été réservée. */
public record Serie(String id, List<Reservation> reservations) {
    public Serie {
        reservations = List.copyOf(reservations);
    }
}
