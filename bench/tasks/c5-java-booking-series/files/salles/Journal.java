package salles;

import java.util.ArrayList;
import java.util.List;

/** La trace de tout ce qui change l'agenda, relue par l'audit. */
public final class Journal {
    private final List<String> lignes = new ArrayList<>();

    void ecrire(String ligne) {
        lignes.add(ligne);
    }

    public List<String> lignes() {
        return List.copyOf(lignes);
    }
}
