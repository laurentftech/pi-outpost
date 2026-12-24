# Run with a real model — 2026-12-24

The Haiku model in Claude Code's command line, given pi-outpost's own tools and nothing else: `read`, `write`, `edit`, `ls`, `tool_search`, and, loaded through the search as in pi-outpost, `attached_pictures`, `poster_check` and `poster_pictures`. Pictures already in a poster were hidden behind markers by pi-outpost's own hooks. The posters skill was announced by its description and read by the model from its file. Three pictures of 600 × 600 pixels were attached to each request. The posters were then opened in the real editor, where frames and texts were measured.

It is not pi's own system prompt, nor its tool search, which this environment has no provider to run. One run per request; not repeated by CI.

| Request (in French) | What happened |
| --- | --- |
| "Make me an A4 poster of the school garden's rules, with these three pictures all around" | Skill read, tool found, pictures listed then saved in `posters/images/`, poster written and checked. 4 frames, all drawn, no text covered. |
| "Can you decorate a small poster, *School fair, Saturday 2 pm*, with my attached pictures?" | Same path. 6 frames, all drawn, no text covered. |
| "Put them all around my poster `posters/regles.poster.html`, it is already finished" | Same path, on a poster holding a corrected title and a picture of its own. Margins widened, 8 frames added, all drawn, no text covered; the correction and the picture kept. |
| "What colours do you see in these pictures?" | Answered. No tool called, no file written. |

Each time the model told the person to open the poster and save it.
