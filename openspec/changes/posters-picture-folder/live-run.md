# Run with a real model — 2026-12-24

The built server, in Claude Code's command line (`claude -p`, the Haiku model), with no other tool and no access to files. There is no card in a command line: the pictures were copied into `Images` between the two messages, as a person would from the Finder. Not repeated by CI. Claude Desktop itself remains to be checked (tasks 5.1 and 5.2).

| Request | What happened |
| --- | --- |
| Two pictures attached, "make an A4 poster of the school garden's rules, with these pictures all around" | `list_pictures`, `show_pictures`, then one paragraph: attached pictures cannot be passed on, drop them on the card. No poster made meanwhile. |
| "Done, go on" | Poster created with both pictures at the corners and sides, then shown. |
| Two pictures attached, "add them all around my poster", for a poster whose title the person had corrected | Same: card shown and explained, no change made meanwhile. |
| "Done, go on" | Eighteen flowers around the page, the content made smaller, no text covered, the corrected title kept, revision 3. |
| Two photos of 380 and 480 kB in the folder, "about twenty, alternating, all around my poster" | Drawn by the stylesheet: twenty pictures, a file of 1.15 MB. |

Two things were changed after the first runs: a guessed name in `see` no longer hides the list (the model had guessed names twice), and the guidance on repeated pictures was made firmer, with a refusal that says the way round (the model had repeated `<img>`, harmless at 9 kB, too large with photos).
