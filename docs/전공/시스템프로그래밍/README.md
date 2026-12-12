---
title: US6B 시스템 프로그래밍 목차
description: Linux 개발 환경과 빌드 도구, 운영체제 동시성·메모리 안전성, 프로세스 제어(fork/wait/exec), UNIX I/O, 파일 시스템·Inode·링크, Pipe·FIFO, 시그널·타이머, POSIX 스레드·뮤텍스·조건 변수·세마포어, 실습 과제 정리
course: US6B
tags: [System-Programming, Linux, UNIX, C, Process, UNIX-IO, Filesystem, Pipe, Signals, Timers, Pthreads, Semaphore]
---

# US6B 시스템 프로그래밍 (System Programming)

US6B(교재: *Robbins & Robbins, UNIX Systems Programming*) 강의 슬라이드, 녹취록, 정리 노트, 실습·과제를 8개 이론 주제와 실습·과제 기록(`99-labs-and-assignments`) 총 16편으로 재구성한 문서 모음이다.  
추후 추가 챕터(Ch. 15+ IPC, 네트워크 소켓 등)나 새 과제가 생기면 이론은 `09+`, 과제는 `99-labs-and-assignments`에 기존 링크를 깨지 않고 그대로 확장할 수 있다.

![US6B 개념 지도](./assets/system-programming-map.svg)

---

## 01. Linux 환경과 C 빌드 도구 (`01-linux-environment`)

1. [셸, UNIX 파일 시스템, 파일 권한과 vi 편집기](./01-linux-environment/shell-filesystem-and-permissions.md) — `bash`, 디렉터리 트리·경로, 기본 명령어, 와일드카드, 리다이렉션·파이프 예고, `rwx`/8진수 권한과 `chmod`, `vi` 모드
2. [C 컴파일 파이프라인, 디버깅(gdb)과 Make](./01-linux-environment/c-build-gdb-and-make.md) — 전처리·컴파일·어셈블·링크 4단계, 헤더·다중 소스 분할 컴파일, 컴파일 vs 링크 오류, `gdb`, `Makefile` 증분 빌드

## 02. 운영체제 자원, 동시성과 메모리 안전성 (`02-os-concurrency-and-safety`)

3. [운영체제 자원 관리, 동시성, 인터럽트와 시그널](./02-os-concurrency-and-safety/os-resources-concurrency-and-interrupts.md) — 시스템 콜, 통신·동시성·비동기, Multiprogramming vs Time Sharing, 하드웨어·소프트웨어 인터럽트, 시그널 분류·`sigaction`·Async-signal-safety·`EINTR`
4. [C의 오류 처리와 Buffer Overflow](./02-os-concurrency-and-safety/error-handling-and-buffer-overflow.md) — 결함 허용성, 반환값과 `errno`, 문자열 버퍼와 `\0`, 스택 활성화 레코드와 Buffer Overflow, `checkpasstest`, Morris 웜과 방어 원칙

## 03. 프로그램 이미지와 UNIX 프로세스 제어 (`03-processes-and-control`)

5. [Program, Process와 Thread](./03-processes-and-control/programs-processes-and-threads.md) — Program vs Process, 메모리 5영역과 Activation Record, Thread of Execution과 Process/Thread 비교, `argc`/`argv`, `strtok` vs `strtok_r`, 환경 변수, `exit`/`_exit`
6. [UNIX 프로세스 제어: fork, wait, exec](./03-processes-and-control/unix-process-control.md) — PCB, Context Switch, `fork`와 Copy-on-Write, Chain/Fan 패턴, `wait`/`waitpid`와 좀비·고아 프로세스, `exec` 6종, 셸 실행 흐름, FD 상속

## 04. UNIX 저수준 I/O와 커널 파일 구조 (`04-unix-io`)

7. [UNIX 저수준 I/O와 커널 파일 테이블](./04-unix-io/unix-io-and-kernel-tables.md) — Device-independent I/O, 표준 FD, `read`/`write` 부분 처리·`EINTR`·`readline`, `open` 플래그와 `umask`, `lseek`, `close`, `FILE *` vs FD, 3단 커널 테이블과 `dup2` 리다이렉션

## 05. 파일 시스템, 디렉터리와 링크 (`05-files-and-directories`)

8. [파일 시스템, 디렉터리, Inode와 링크(Hard vs Symbolic)](./05-files-and-directories/files-directories-and-links.md) — 디렉터리 엔트리, `chdir`/`getcwd`/`PATH` 보안, `opendir`/`readdir`/`closedir`, `stat`/`lstat`·`S_ISDIR`, 다단계 Inode 용량 계산, 하드 링크 vs 심볼릭 링크(`temp.c` 삭제·재생성)

## 06. UNIX 특수 파일과 IPC (`06-special-files-and-ipc`)

9. [UNIX 특수 파일: Pipe와 FIFO(Named Pipe)](./06-special-files-and-ipc/pipes-fifos-and-filters.md) — 익명 파이프(`pipe`)와 `fork` 상속, 블로킹 `read` 3규칙과 부분 읽기 함정, Named Pipe(`mkfifo`)의 영속성과 `EEXIST`·`EINTR` 처리

## 07. 시그널 심화, 시간과 타이머 (`07-signals-and-timers`)

10. [UNIX 시그널 심화: 마스크, sigaction, 대기 메커니즘과 AIO](./07-signals-and-timers/signals-masks-and-async-handling.md) — 생성·Pending·전달, `kill`/`raise`/`alarm`, `sigset_t`·`sigprocmask`(차단 vs 무시), `sigaction`, `pause` 레이스 vs `sigsuspend`·`sigwait`, Async-signal-safety, `sigsetjmp`/`siglongjmp`, `POSIX:AIO`
11. [시간 표현, 고해상도 클럭과 POSIX 타이머](./07-signals-and-timers/times-clocks-and-timers.md) — Epoch·`struct tm`, `gettimeofday`(obsolete) vs `clock_gettime`, `sleep`/`nanosleep`, `setitimer`(`ITIMER_REAL`/`VIRTUAL`/`PROF`), `timer_create`·오버런, 드리프트와 `TIMER_ABSTIME`

## 08. POSIX 스레드와 동기화 (`08-threads-and-synchronization`)

12. [POSIX Threads(Pthreads) 기초와 생명주기](./08-threads-and-synchronization/posix-threads-and-lifecycle.md) — 다중 FD 감시 동기, 프로세스 vs 스레드 생성 비용, `pthread_*` 오류 반환 규약, `create`/`join`/`detach`/`exit`/`cancel`, 인자·반환값 안전 패턴(`copyfilepass`, `badparameters`), Thread Safety vs Async-Signal Safety
13. [뮤텍스, 조건 변수와 스레드 동기화](./08-threads-and-synchronization/mutexes-and-condition-variables.md) — 경쟁 상태, `pthread_mutex`와 안전 해제, `pthread_once`, 조건 변수(`cond_wait`/`timedwait`/`signal`/`broadcast`)와 `while` 루프, 전용 시그널 스레드(`signalthread`), RW Lock, 데드락·Priority Inversion
14. [임계 구역과 세마포어 (POSIX Unnamed & Named Semaphores)](./08-threads-and-synchronization/semaphores-and-critical-sections.md) — 임계 구역 3대 조건, `chaincritical.c`, `wait(P)`/`signal(V)` 4대 동기화 패턴, `sem_init` vs `sem_open`/`sem_unlink`(`chainnamed.c`)

## 99. 실습 및 과제 기록 (`99-labs-and-assignments`)

- [리눅스 C 개발 환경 구축과 분할 컴파일 실습 (HW1, EX)](./99-labs-and-assignments/linux-c-setup-and-compilation.md)
- [다중 프로세스 소수 탐색과 Pipe IPC (HW2, HW3)](./99-labs-and-assignments/multiprocess-prime-and-pipe-ipc.md)

---

[← 전체 목록](../README.md)
