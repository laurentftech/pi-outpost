# Tasks

## 1. The package

- [x] 1.1 Build and archive the program on an Intel Mac; verify with `check:native` there
- [x] 1.2 Make `update` recognise it; verify with a real update

## 2. The release

- [x] 2.1 Build and publish it apart from the others; verify with `scripts/native-release.test.mjs`
- [ ] 2.2 Run `release.yml` by hand on the branch, which publishes nothing; verify `native-intel` passes on GitHub's machine

## Workflow follow-up

- Publish its first version by hand after the next release, then name `release.yml` its trusted publisher.
