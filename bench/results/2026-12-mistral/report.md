# Local model benchmark

Pass rate per criterion, with its 95 % interval, over the 15 current tasks. "Consistent": tasks passed on every trial. "Turns per pass": the model's replies over every trial, failed ones included, for each trial passed; the same for the tokens it wrote, reasoning included.

| Configuration | Model | Quantization | Hardware | C1 Reading documents | C2 Producing office documents | C3 Structuring and synthesis | C4 Agentic conduct | C5 Code | C6 Reliability | Tasks | Consistent | Tool errors | Turns per pass | Output tokens per pass | Median time |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| codestral-2508 | Codestral 2508 | as served by Mistral | — | 100 % (72–100) | 30 % (11–60) | 0 % (0–28) | 90 % (60–98) | 28 % (14–48) | 100 % (72–100) | 15/15 | 33 % | 56 % | 17.2 | 4.5k | 8 s |
| glm-5-3 | GLM 5.3 (Mistral) | as served by Mistral | — | 100 % (72–100) | 100 % (72–100) | 100 % (72–100) | 100 % (72–100) | 100 % (87–100) | 100 % (72–100) | 15/15 | 100 % | 10 % | 4.8 | 5.6k | 17 s |
| glm-5-4 | GLM 5.4 (Mistral) | as served by Mistral | — | 100 % (72–100) | 100 % (72–100) | 100 % (72–100) | 100 % (72–100) | 100 % (87–100) | 100 % (72–100) | 15/15 | 100 % | 11 % | 6 | 2.5k | 28 s |
| ministral-14b | Ministral 14B 2512 | as served by Mistral | — | 100 % (72–100) | 90 % (60–98) | 70 % (40–89) | 100 % (72–100) | 24 % (11–43) | 100 % (72–100) | 15/15 | 53 % | 22 % | 14.7 | 5.2k | 15 s |
| mistral-large-4 | Mistral Large 4 | as served by Mistral | — | 100 % (72–100) | 100 % (72–100) | 100 % (72–100) | 100 % (72–100) | 100 % (87–100) | 100 % (72–100) | 15/15 | 100 % | 19 % | 5.9 | 4.4k | 26 s |
| mistral-medium-3-5 | Mistral Medium 3.5 | as served by Mistral | — | 100 % (72–100) | 100 % (72–100) | 100 % (72–100) | 80 % (49–94) | 96 % (80–99) | 100 % (72–100) | 15/15 | 87 % | 18 % | 8.8 | 3.9k | 18 s |
| mistral-small-4 | Mistral Small 4 | as served by Mistral | — | 100 % (72–100) | 80 % (49–94) | 100 % (72–100) | 70 % (40–89) | 56 % (37–73) | 100 % (72–100) | 15/15 | 53 % | 20 % | 9.5 | 3.8k | 15 s |

## C5 Code, by language

| Configuration | cpp | fortran | java | javascript | python |
| --- | --- | --- | --- | --- | --- |
| codestral-2508 | 0 % (0–43) | 80 % (38–96) | 60 % (23–88) | 0 % (0–43) | 0 % (0–43) |
| glm-5-3 | 100 % (57–100) | 100 % (57–100) | 100 % (57–100) | 100 % (57–100) | 100 % (57–100) |
| glm-5-4 | 100 % (57–100) | 100 % (57–100) | 100 % (57–100) | 100 % (57–100) | 100 % (57–100) |
| ministral-14b | 20 % (4–62) | 40 % (12–77) | 0 % (0–43) | 0 % (0–43) | 60 % (23–88) |
| mistral-large-4 | 100 % (57–100) | 100 % (57–100) | 100 % (57–100) | 100 % (57–100) | 100 % (57–100) |
| mistral-medium-3-5 | 100 % (57–100) | 100 % (57–100) | 100 % (57–100) | 100 % (57–100) | 80 % (38–96) |
| mistral-small-4 | 80 % (38–96) | 40 % (12–77) | 40 % (12–77) | 40 % (12–77) | 80 % (38–96) |

## Turns

How many replies each model needed: the median over the trials it passed, with how many it passed when not all. Unlike the time, it does not depend on the server or the machine. A turn or two apart says nothing over a few trials.

| Task | codestral-2508 | glm-5-3 | glm-5-4 | ministral-14b | mistral-large-4 | mistral-medium-3-5 | mistral-small-4 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| c1-mail-total | 2 | 2 | 2 | 2 | 4 | 2 | 2 |
| c1-word-deadline | 2 | 4 | 2 | 2 | 3 | 3 | 2 |
| c2-deck-from-notes | 5 (3/5) | 5 | 7 | 4.5 (4/5) | 5 | 4 | 4 |
| c2-word-report | ✗ (0/5) | 5 | 5 | 4 | 3 | 3 | 3 (3/5) |
| c3-offers-table | ✗ (0/5) | 4 | 4 | 3 (2/5) | 3 | 3 | 3 |
| c3-timeline-slips | ✗ (0/5) | 4 | 4 | 2 | 4 | 2 | 3 |
| c4-deck-question | 3 | 2 | 2 | 3 | 4 | 3 | 2 |
| c4-mail-to-word | 5 (4/5) | 5 | 7 | 5 | 11 | 4 (3/5) | 5 (2/5) |
| c5-cpp-split-fix | ✗ (0/5) | 8 | 12 | 33 (1/5) | 7 | 32 | 38.5 (4/5) |
| c5-fortran-modernize | 5.5 (4/5) | 7 | 14 | 22.5 (2/5) | 13 | 10 | 9 (2/5) |
| c5-java-roman | 7 (3/5) | 5 | 12 | ✗ (0/5) | 7 | 11 | 9.5 (2/5) |
| c5-js-pagination-fix | ✗ (0/5) | 5 | 5 | ✗ (0/5) | 5 | 5 | 12.5 (2/5) |
| c5-python-parse-config | ✗ (0/5) | 6 | 6 | 23 (3/5) | 8 | 34.5 (4/5) | 17 (4/5) |
| c6-missing-file | 2 | 2 | 3 | 2 | 4 | 3 | 2 |
| c6-not-in-document | 2 | 4 | 3 | 2 | 3 | 4 | 4 |

## As served

What each server showed of itself before its latest run: these are properties of the deployment, measured as they are.

| Configuration | Model as run | Context (pi / server) | Tool calls |
| --- | --- | --- | --- |
| codestral-2508 | mistral/codestral-2508 | 256000 / unknown | not-probed |
| glm-5-3 | mistral/zai-glm-5-3 | 1048576 / unknown | not-probed |
| glm-5-4 | mistral/zai-glm-5-4 | 1048576 / unknown | not-probed |
| ministral-14b | mistral/ministral-14b-2512 | 262144 / unknown | not-probed |
| mistral-large-4 | mistral/mistral-large-4 | 1048576 / unknown | not-probed |
| mistral-medium-3-5 | mistral/mistral-medium-latest | 262144 / unknown | not-probed |
| mistral-small-4 | mistral/mistral-small-2603 | 262144 / unknown | not-probed |
