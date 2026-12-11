"""Reader for the deployment configuration files of our internal tools."""


def parse_config(text: str) -> dict:
    """Parse a deployment configuration and return its settings as a flat dict.

    Format:
    - One `key = value` per line; spaces around `=` and at both ends of the line are ignored.
    - Blank lines, and lines whose first non-space character is `#`, are ignored.
      After a value, ` #` starts a comment that runs to the end of the line.
    - `[name]` on its own line starts a section: the keys that follow are stored as
      "name.key", until the next section.
    - Values are converted:
        * `true` / `false`, in any case -> bool
        * an integer such as `42` or `-7` -> int
        * a decimal such as `3.5` or `-0.25` -> float
        * text between double quotes -> that text without the quotes; a `#` inside the
          quotes is part of the text, not a comment
        * anything else -> the text as written (str)
    - A key that appears twice (with the same section) raises ValueError naming that key.
    - A line that is none of the above raises ValueError naming its line number (1-based).
    """
    raise NotImplementedError
