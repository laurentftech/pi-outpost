# Scenario coverage

| Scenario | Status | Evidence |
| --- | --- | --- |
| FilesAreReadWhateverTheCommandsRunning | covered | `server/test/concurrentCommandsMxc.test.ts`: a real server and the real MXC (`MXC_EXEC`, CI's mxc-windows), five sub-agents' commands that wait for a file, all started, and a download answered before that file is written. Without the change three start. `server/test/threadPool.test.ts`: on every platform, a file read before six jobs holding a thread each are done, and the size not inherited |
| AThreadPoolSizeOfTheUsersIsKept | covered | `server/test/threadPool.test.ts`: with `UV_THREADPOOL_SIZE=2` the file waits for a thread, and the variable is handed on |
