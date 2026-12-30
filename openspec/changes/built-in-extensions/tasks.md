# Tasks

## 1. Building

- [x] 1.1 `--with-extension` in the command line, refused without `build-exe --native`
- [x] 1.2 Read an extension's folder or file: entries, skills, prompts, name, version; refuse what cannot be compiled in
- [x] 1.3 Bundle each with Bun into one function, pi's packages lent, module locations kept, native modules from the files placed
- [x] 1.4 Place each extension's package and dependencies beside the program

## 2. Running

- [x] 2.1 Lend pi's packages from the bundle to built-in extensions
- [x] 2.2 Load them as pi's built-in ones, afresh per project and on reload, giving way to an installed copy
- [x] 2.3 Their skills and prompts, and the RPC runtime
- [x] 2.4 Remove `sea-extensions.ts`

## 3. Settings

- [x] 3.1 The protocol field, sent with the packages
- [x] 3.2 The list in Settings, apart from the installed packages

## 4. Checking and documenting

- [x] 4.1 A real program built with a fixture extension, run after the original is deleted
- [x] 4.2 The three real extensions: start, tools used, Settings driven with Playwright
- [x] 4.3 `docs/sea-packaging.md`, `docs/command-line.md`, changelog
- [x] 4.4 Scenario coverage
