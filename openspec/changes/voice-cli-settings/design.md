# Design

- **The installer asks, it does not decide.** The engine serves every configuration of the account, and there may be
  several. The question names the file. `--yes` answers it too: whoever passes it wants dictation.
- **An unreachable server does not prevent the setting.** It may only be reachable from elsewhere or later. The command
  says it was not checked, and why. A server that answers without the model is refused: that is a wrong name.
- **`voice server` removes `voice.model`**, since the two exclude each other, and says which file it was.
- **`voice install` keeps a `voice.model` of the user's own** unless `--in-place` names another, so that installing again
  for a newer engine does not change the model.
- **`voice remove` does not touch the configuration.** The button then says what is missing, and `voice disable` removes it.
- **No option for the key**: a command line is readable by other processes.
