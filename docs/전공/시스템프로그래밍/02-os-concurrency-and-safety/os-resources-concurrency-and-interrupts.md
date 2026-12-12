---
title: 운영체제 자원 관리, 동시성, 인터럽트와 시그널
description: 시스템 콜 인터페이스, 통신·동시성·비동기 연산, CPU와 I/O 속도 격차, Multiprogramming vs Time Sharing, 하드웨어·소프트웨어 인터럽트 처리 흐름, UNIX 시그널 분류·sigaction·Async-signal-safety와 EINTR
course: US6B
theme: 02-os-concurrency-and-safety
order: 3
tags: [OS, System-Call, Concurrency, Multiprogramming, Time-Sharing, Interrupt, Signal, sigaction]
---

# 운영체제 자원 관리, 동시성, 인터럽트와 시그널

옛날 대형 메인프레임 시절에는 프로그램 하나가 조용히 순차 실행되고 끝나면 그만이었다. 하지만 소프트웨어는 금세 여러 대의 작고 저렴한 컴퓨터로 흩어졌고, GUI와 멀티미디어 단말을 거쳐 여러 사람이 네트워크로 실시간 협업하는 **CSCW(Computer-Supported Cooperative Work)** 환경으로 넘어왔다. 그러다 보니 프로그램이 더 이상 혼자서 조용히 돌 수 없게 되었고, 운영체제(OS)가 관리하는 **하드웨어·소프트웨어 자원**을 여러 실행 흐름이 나눠 쓰는 원리를 이해하는 것이 시스템 프로그래밍의 출발점이 되었다. 핵심 뼈대가 되는 동시성, 인터럽트, 시그널 개념을 한 번에 정리해 보았다.

---

## 1. 시스템 콜: 사용자 코드가 커널에 말을 거는 창구

일반 사용자 프로그램은 CPU나 물리 메모리, 디스크, 네트워크 카드를 마음대로 주무를 수 없다. (그게 허용되면 버그 난 프로그램 하나가 시스템 전체를 날려 먹을 테니 당연하다.) 대신 운영체제 커널에 서비스를 부탁하고, 커널이 권한과 상태를 검사한 뒤 대신 처리해 주는데, 이 경계 인터페이스가 바로 **시스템 콜(System Call)**이다.

- `strlen()` 같은 일반 C 라이브러리 함수는 사용자 모드(User Mode) 안에서 평범하게 함수 호출만 오간다.
- `open()`, `read()`, `fork()` 같은 시스템 콜은 트랩(Trap)을 일으켜 **커널 모드(Kernel Mode)**로 권한 수준과 문맥을 갈아탄 뒤 작업을 수행하고, 결과를 반환값과 `errno`로 돌려준다.

---

## 2. 통신, 동시성, 비동기 연산

현대 시스템 프로그램이 복잡해지는 이유는 결국 세 가지 축이 얽혀 있기 때문이다.

| 개념 | 의미 | 대표적인 사례 |
|---|---|---|
| **통신 (Communication)** | 한 개체가 다른 개체에게 정보를 전달하는 것 | 공통 조상 있음: **파이프(Pipe)** · 공통 조상 없음: **시그널, FIFO, 세마포어, 공유 메모리, 메시지**, 네트워크 소켓 |
| **동시성 (Concurrency)** | 여러 작업이 같은 시간 범위에 진행되며 CPU·데이터·I/O 자원을 공유하는 성질 | 다중 프로세스(`fork`), 멀티스레드, 시분할 스케줄링 |
| **비동기 연산 (Asynchronous Operation)** | 사건이 언제, 어떤 순서로 터질지 미리 못 박아 둘 수 없는 동작 | 키보드 입력, 프린터 출력 요청, `Ctrl+C`, 디스크 I/O 완료 |

### 동시성(Concurrency)은 병렬성(Parallelism)과 같은 말이 아니다
흔히 헷갈리곤 하는데, 동시성은 반드시 두 작업이 물리적으로 같은 순간에 실행된다는 뜻이 아니다. **CPU가 하나뿐이어도** OS가 실행 흐름을 눈 깜짝할 사이에 번갈아 끼워 넣으면 여러 작업이 동시에 굴러가는 것처럼 보인다. 반대로 멀티코어 CPU에서 물리적으로 나란히 실행되더라도 공유 데이터를 보호하지 않으면 실행 순서에 따라 값이 깨지는 경쟁 상태(Race Condition)가 터진다.

---

## 3. CPU는 빠른데 I/O는 왜 이렇게 느릴까?

프로세서 속도는 지수적으로 빨라졌지만, 디스크나 네트워크 같은 입출력 장치는 물리적·기계적 한계 때문에 접근 시간이 같은 비율로 줄어들지 않는다. 한 프로그램이 디스크 읽기를 기다리는 동안 CPU를 유휴 상태로 두면 시스템 전체 처리량이 떨어진다. 이 간극을 메우기 위해 나온 개념이 **Multiprogramming**과 **Time Sharing**이다.

| 구분 | Multiprogramming | Time Sharing |
|---|---|---|
| **핵심 목적** | I/O 대기 시간을 틈타 다른 작업을 돌려 CPU 이용률 극대화 | 여러 사용자·작업에 공정한 응답성과 동시 실행 감각 제공 |
| **전환 계기** | 실행 중인 프로세스가 I/O 시스템 콜로 대기(Blocked) 상태에 빠질 때 | **타이머 인터럽트**로 할당된 **Time Quantum(시간 할당량)**이 끝날 때 |
| **초점** | 둘 이상의 프로세스를 메모리의 준비 큐(Ready Queue)에 올려 관리 | CPU 실행 시간을 잘게 쪼개 선점형으로 교대 배분 |

```text
P1: [CPU 계산] ──(디스크 읽기 대기)──────────────► [결과 처리]
P2:            [CPU 계산] ──► [CPU 계산] ──► [종료]
```

P1이 디스크를 기다리는 사이 OS가 P2에게 CPU를 넘겨주면 유휴 시간이 줄어든다. 다만 P1이 정확히 언제 다시 깨어나 CPU를 잡을지는 P2의 계산량, I/O 완료 시점, 타이머 인터럽트, 스케줄러 정책에 달려 있으므로, **동시성 코드를 짤 때는 출력이나 실행 순서가 항상 같을 거라고 가정하면 안 된다**.

### 클라이언트/서버 모델로 이어지는 구조
여기에 네트워크 통신까지 얹으면 익숙한 **클라이언트/서버 모델**이 된다.

```text
클라이언트 A ── 요청 A ──► ┌──────────┐ ──► worker A (프로세스 / 스레드)
                           │   서버   │
클라이언트 B ── 요청 B ──► └──────────┘ ──► worker B (프로세스 / 스레드)
```

요청마다 작업 흐름을 분리해 두면 클라이언트 A가 느린 I/O에 묶여 있어도 B의 응답이 멈추지 않는다. 물론 그 대가로 여러 워커가 공유 로그나 캐시를 건드릴 때 동기화 고민이 따라붙게 된다.

---

## 4. 인터럽트 (Interrupt)

그렇다면 CPU가 열심히 명령어를 돌리고 있는 와중에 "키보드 눌렸다", "디스크 읽기 끝났다", "할당 시간 다 됐다" 같은 소식은 어떻게 전달될까? 바로 **인터럽트** 덕분이다.

CPU가 프로그램 명령어 하나를 수행하는 단위를 **명령어 주기(Instruction Cycle)**라 한다. 하드웨어 인터럽트는 이 주기 사이사이에 끼어들어 다음 5단계로 처리된다.

1. 주변 장치(키보드, 디스크, 타이머 등)가 하드웨어 인터럽트 플래그(IRQ)를 세운다.
2. CPU는 **매 명령어 주기마다** 이 플래그가 올라왔는지 확인한다.
3. 인터럽트가 감지되면 현재 **프로그램 카운터(PC)**와 실행 상태를 저장한다.
4. 인터럽트 벡터 테이블을 보고 운영체제의 **인터럽트 서비스 루틴(ISR)**으로 점프한다.
5. 사건을 처리한 뒤 아까 저장해 둔 상태로 복귀해 원래 프로그램을 마저 실행한다.

| 분류 기준 | 종류 | 세부 유형과 예시 |
|---|---|---|
| **발생 주체** | **하드웨어 인터럽트** | **Device/I/O Interrupt**(키보드 입력, 디스크 완료), **Timer Interrupt**(Time Quantum 만료) |
| | **소프트웨어 인터럽트** | **Trap / System Call**(유저→커널 의도적 전환), **Exception / Fault**(0으로 나누기, 불법 명령어, 페이지 폴트) |
| **동기성** | **비동기적(Asynchronous)** | 외부 장치·타이머처럼 현재 명령과 무관하게 예측 불가능한 시점에 발생 |
| | **동기적(Synchronous)** | CPU가 특정 명령어를 실행하는 바로 그 순간 결정적으로 발생 (`div 0`, 잘못된 주소 접근) |

---

## 5. 시그널 (Signal): 커널에서 프로세스로 보내는 통지

인터럽트가 **하드웨어 ↔ CPU/커널** 사이의 대화라면, **시그널(Signal)**은 **운영체제 커널 → 사용자 프로세스**로 사건을 알리는 소프트웨어 통지다. 터미널에서 무한 루프에 빠진 프로그램을 멈추려고 `Ctrl+C`를 누르면 아래 연쇄 반응이 일어난다.

```text
키보드 Ctrl+C ──► 장치 인터럽트 ──► OS 키보드 드라이버 처리 ──► 포그라운드 프로세스에 SIGINT 전달
```

시그널도 발생 방식에 따라 나뉜다.
- **동기적 시그널**: 프로세스 자신이 실행한 명령 때문에 터지는 예외 (`SIGSEGV`, `SIGFPE`, `SIGILL`, `SIGBUS`).
- **비동기적 시그널**: 지금 코드 어디를 돌고 있든 상관없이 외부에서 날아드는 통지 (`SIGINT`, `SIGTERM`, `SIGALRM`, `SIGCHLD`).

### 자주 마주치는 UNIX 시그널 정리

| 분류 | 이름 | 번호(Linux) | 기본 동작 | 발생 원인 / 용도 |
|---|---|---|---|---|
| **종료·제어** | `SIGHUP` | 1 | 종료 | 제어 터미널 연결 끊김, 데몬 설정 재로딩 |
| | `SIGINT` | 2 | 종료 | 터미널 인터럽트 (`Ctrl+C`) |
| | `SIGQUIT` | 3 | 코어 덤프 | 터미널 종료 (`Ctrl+\`) |
| | `SIGABRT` | 6 | 코어 덤프 | `abort()` 호출에 의한 비정상 종료 |
| | `SIGKILL` | 9 | 강제 종료 | **포착·무시·차단 불가** (커널이 즉시 종료) |
| | `SIGTERM` | 15 | 종료 | 정상 종료 요청 (`kill` 기본 시그널, 정리할 기회를 줌) |
| **상태·타이머** | `SIGALRM` | 14 | 종료 | `alarm()` 타이머 만료 |
| | `SIGCHLD` | 17 | 무시 | 자식 프로세스 종료·중단·재개 시 부모에게 통지 |
| | `SIGCONT` | 18 | 재개 | 중단된 프로세스 실행 재개 |
| | `SIGSTOP` | 19 | 중단 | **포착·무시·차단 불가** (즉시 일시 중단) |
| | `SIGTSTP` | 20 | 중단 | 터미널 일시 중단 (`Ctrl+Z`, **포착·무시 가능**) |
| **예외(동기)** | `SIGILL` | 4 | 코어 덤프 | 잘못된 CPU 명령어 실행 |
| | `SIGBUS` | 7 | 코어 덤프 | 메모리 버스 오류 / 잘못된 정렬 접근 |
| | `SIGFPE` | 8 | 코어 덤프 | 0으로 나누기 등 산술 예외 |
| | `SIGSEGV` | 11 | 코어 덤프 | 허용되지 않은 메모리 참조 (Segmentation Fault) |
| | `SIGPIPE` | 13 | 종료 | 읽기 끝이 닫힌 파이프·소켓에 `write()` 시도 |
| **사용자 정의** | `SIGUSR1` / `SIGUSR2` | 10 / 12 | 종료 | 애플리케이션이 원하는 용도로 정의해 사용 |

> **예외 규칙**: `SIGKILL`(9)과 `SIGSTOP`(19) 두 시그널은 어떤 프로세스도 가로채거나 무시하거나 막을 수 없다. 오동작하는 프로세스를 커널과 관리자가 강제로라도 제어할 수 있도록 남겨 둔 수단이다. 반면 `SIGTSTP`(`Ctrl+Z`)는 `SIGSTOP`과 달리 프로세스가 직접 핸들러를 등록해 정리 작업을 수행할 수 있다.

---

## 6. 시그널 핸들러, Async-Signal-Safety와 `EINTR`

프로세스는 시그널이 왔을 때 ① 기본 동작(Default), ② 무시(`SIG_IGN`), ③ 사용자 핸들러 실행 중 하나를 택할 수 있다. 핸들러를 걸 때는 구식 `signal()`보다 동작이 일관되고 마스킹까지 제어할 수 있는 POSIX 표준 **`sigaction()`**을 쓰는 편이 안전하다.

### 핸들러 안에서 `printf()`를 부르면 안 되는 이유
비동기 시그널은 하필 `main`이 `malloc()`이나 `printf()` 내부 버퍼 락을 쥐고 있는 한가운데서도 날아든다. 그때 핸들러가 아무 생각 없이 또 `printf()`를 부르면 버퍼가 꼬이거나 자기 락에 걸려 영원히 멈춘다. 그래서 **핸들러 안에서는 Async-signal-safe 함수(`write`, `_exit`, `waitpid` 등)만 쓰거나, 아예 `volatile sig_atomic_t` 플래그만 세워 두고 실제 정리는 메인 루프에서 처리하는 방식**이 정석이다.

```c
#include <signal.h>
#include <stdio.h>
#include <unistd.h>

static volatile sig_atomic_t interrupted = 0;

static void handle_sigint(int signo) {
    (void)signo;
    interrupted = 1;  /* 핸들러에서는 원자적 플래그 설정만 수행 */
}

int main(void) {
    struct sigaction sa = {0};
    sa.sa_handler = handle_sigint;
    sigemptyset(&sa.sa_mask);
    sa.sa_flags = 0;

    if (sigaction(SIGINT, &sa, NULL) == -1) {
        perror("sigaction");
        return 1;
    }

    while (!interrupted) {
        pause();      /* 시그널이 올 때까지 CPU를 쓰지 않고 대기 */
    }

    printf("SIGINT received. Cleaning up resources safely...\n");
    return 0;
}
```

### 시그널이 시스템 콜을 끊어 놓을 때 (`EINTR`)
`read()`나 `wait()`처럼 커널에서 기다리는 시스템 콜을 돌고 있는데 시그널이 날아들면, 시스템 콜이 작업 도중에 **`-1`을 반환하고 `errno`에 `EINTR`을 남길 수 있다**.

```text
프로세스: read() 호출 ──► 커널 대기
                              ▲
                              │ SIGINT 도착 (핸들러 실행)
프로세스: read() == -1, errno == EINTR ──► 장치 고장이 아니므로 조건 확인 후 재시도
```

이걸 모르고 `if (read(...) == -1) exit(1);`처럼 짜 두면, 시그널 한 번에 멀쩡한 I/O가 오류로 죽어 버린다. `SA_RESTART` 플래그로 일부 자동 재시작을 맡길 수도 있지만, 시스템 코드를 짤 때는 `errno == EINTR`을 직접 확인해 재시도하는 습관을 들이는 편이 훨씬 믿음직하다. (시그널 마스크와 `sigsuspend`/`sigwait` 심화는 [UNIX 시그널 심화](../07-signals-and-timers/signals-masks-and-async-handling.md)에서 따로 정리해 두었다.)

---

### 관련 문서
- 이전: [C 컴파일 파이프라인, 디버깅(gdb)과 Make](../01-linux-environment/c-build-gdb-and-make.md)
- 다음: [C의 오류 처리와 Buffer Overflow](./error-handling-and-buffer-overflow.md)
- 문맥 전환과 자식 프로세스 회수(`SIGCHLD`, `waitpid`): [UNIX 프로세스 제어: fork, wait, exec](../03-processes-and-control/unix-process-control.md)
- `EINTR`과 입출력 재시도: [UNIX 저수준 I/O와 커널 파일 테이블](../04-unix-io/unix-io-and-kernel-tables.md)

[← 이전: C 컴파일, gdb와 Make](../01-linux-environment/c-build-gdb-and-make.md) · [US6B 목차](../README.md) · [다음: C 오류 처리와 Buffer Overflow →](./error-handling-and-buffer-overflow.md)
