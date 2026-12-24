# Design

- **Adopted on opening, not on listing.** Listing stays free of writes, and a folder of files nobody opens gets no history.
- **No `import_poster(path)` tool.** It would make the server read files outside the folder the person chose. Links in the folder are not followed, for the same reason.
- **The id is the file name's slug**, numbered past the ids already taken, in file-name order. The server remembers the ids it gave while it runs, so a file arriving between listing and opening does not take one over; `create_poster` leaves the ids of waiting files free.
- **One lock for the folder.** Creating, revising, taking in and listing exclude one another: a rename writes the new file before `meta.json`, and a listing in between would take that file for a stranger.
- **Revision 1 is by "file"**, neither the model nor the user in the editor: nobody knows who made it.
