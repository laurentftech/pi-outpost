# Seven models served by Mistral, December 2026

525 trials: 7 models, the 15 shipped tasks, 5 trials each, on 14 December 2026.

| Model | Passed | Code (C5) | Turns per pass | Tokens written per pass |
|---|---|---|---|---|
| GLM 5.3 | 75/75 | 25/25 | 4.8 | 5.6k |
| GLM 5.4 | 75/75 | 25/25 | 6.0 | 2.5k |
| Mistral Large 4 | 75/75 | 25/25 | 5.9 | 4.4k |
| Mistral Medium 3.5 | 72/75 | 24/25 | 8.8 | 3.9k |
| Mistral Small 4 | 59/75 | 14/25 | 9.5 | 3.8k |
| Ministral 14B | 52/75 | 6/25 | 14.7 | 5.2k |
| Codestral 2508 | 39/75 | 7/25 | 17.2 | 4.5k |

Turns and tokens count the failed trials too: they are what one success costs.

Everything is in [report.md](report.md), and with charts in `report.html` (download it, then open it in a
browser). The `.jsonl` files are the results themselves, one line per trial.

## What can be concluded

Compared task by task (exact sign test, p < 0.05):

- GLM 5.3, GLM 5.4, Large 4 and Medium 3.5 are ahead of Small 4 and Codestral.
- GLM 5.3, GLM 5.4 and Large 4 are ahead of Ministral 14B. Medium 3.5 is not, by a little (p = 0.07).
- **Nothing separates the first four.** Three passed everything: these tasks are too easy to rank them.
- Nothing separates Small 4, Ministral 14B and Codestral from one another either, whatever the table suggests.

The turns tell more about the way they work, without a significant gap. GLM 5.3 writes at length and acts in
few turns; GLM 5.4 goes by smaller steps and writes less than half as much.

## How they fail

- **Medium 3.5** (3): twice it wrote to "Nathalie" where the task asks for the sender's name, Roux; once its
  Python parser failed a hidden test.
- **Small 4** (16): eleven in code, where the hidden tests found wrong or missing cases. The others are
  Word documents missing something asked: the project's name, the sender's.
- **Ministral 14B** (23): nineteen in code. Elsewhere it passed 46 of 50: three offer comparisons never written to their
  file, one deck never created.
- **Codestral** (36): more than half of its tool calls failed. It never passed C++, JavaScript or Python, nor the
  offers, the timeline or the Word report. It looped in seven trials.

## Conditions

- pi-outpost 0.78.2, its default system prompt and tools; Windows 11; the agent's shell was PowerShell 7,
  confined by MXC.
- Java 21, Python 3.15, g++ and gfortran 13.2, Node 26.
- Thinking level *high* for the two GLMs, Large 4, Medium 3.5 and Small 4. Codestral and Ministral 14B do not reason.
- Models as Mistral served them that day. Medium 3.5 was called as `mistral-medium-latest`, a name that moves.

Three things were done around `bench run`:

- **Loops were stopped, and count as failures.** A trial was cut when its last 30 tool calls came down to three
  or fewer distinct calls, each with the same result. Eight were: seven of Codestral, one of Ministral. One of them (Codestral,
  `c2-deck-from-notes`, trial 2) had already produced the right file, and the benchmark had recorded a pass: it
  was changed to a failure here. `reason` says so on each of the eight lines.
- **Calls the API refused were retried** by a local relay: the service was failing at times. One trial (GLM 5.4,
  `c2-deck-from-notes`) had its connection cut; it was discarded and run again, though it had passed.
- The temporary folder's path was replaced by `%TEMP%` in the failure messages.

## Limits

- Five trials per task: a rate of 5/5 is compatible with a model that fails two times in five. Read the
  intervals, not the percentages alone.
- **Durations are not comparable**: several models ran at once, on a shared service, with retries.
- **The agent's `find` tool failed on every call** (106 times, over six of the seven models): the benchmark of 0.78.2 gave
  trials no fd, the program it needs. Every model was measured that way, so they compare with one another, but their
  turns and tool errors are higher than they should be, above all for Large 4, which called it 62 times. A version
  where `find` works may give a few turns fewer.
- This says how these models do *these tasks in pi-outpost*. It is not a general ranking.

## Adding your own models

1. Install the same version, so that the tools and the prompt are the same: `npm install -g pi-outpost@0.78.2`.
   Its tasks are the ones used here.
2. Describe each model in a file of its own (see [the guide](../../../docs/local-model-bench.md)). **For a model
   that reasons, write `"reasoning": true`**: with an `endpoint`, the default is off, and the comparison would be
   unfair to it.
3. Run the 15 tasks, 5 trials each:

   ```bash
   pi-outpost bench run my-model.json --results my-results
   ```

4. Before reading the results, remove the lines that measured something other than the model: a server error, or a toolchain
   missing on the machine. `bench run` then runs those trials again. A trial stopped in a loop stays, as a failure.
5. Copy this folder's `.jsonl` files beside yours, and build the report:

   ```bash
   pi-outpost bench report --results my-results --out ranking.md
   pi-outpost bench report --html --results my-results --out ranking.html
   pi-outpost bench compare my-model mistral-small-4 --results my-results
   ```

Version 0.78.2 does not show the turns or the tokens yet, but records them: a later version shows them from the
same files.
