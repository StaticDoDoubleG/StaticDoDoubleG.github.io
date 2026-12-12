---
title: UNIX 시그널 심화: 마스크, sigaction, 대기 메커니즘과 AIO
description: 시그널 생성·Pending·전달 생명주기, kill 4형식·표준 번호·raise·alarm, sigset_t와 sigprocmask(차단 vs 무시), sigaction(signalterminate/average), pause 레이스 vs sigsuspend(잘못된 예·if 전체차단·while 허용)·sigwait(countsignals), Async-signal-safety·errno 보존, sigsetjmp/siglongjmp(sigjmp) 및 POSIX:AIO 6종 API
course: US6B
theme: 07-signals-and-timers
order: 10
tags: [UNIX, Signals, sigaction, sigprocmask, sigsuspend, sigwait, Async-Signal-Safe, sigsetjmp, AIO]
---

# UNIX 시그널 심화: 마스크, `sigaction`, 대기 메커니즘과 AIO

[운영체제 자원 관리, 동시성, 인터럽트와 시그널](../02-os-concurrency-and-safety/os-resources-concurrency-and-interrupts.md)에서 시그널이 무엇인지 대략 훑고 넘어갔다면, 이제는 시그널을 **직접 생성하고, 막아 두고(Mask), 가로채고(Catch), 기다리는(Wait)** API들을 다뤄 볼 차례다. 시그널 관련 함수가 한둘이 아니라 처음엔 정신이 없는데, 결국 **`sigprocmask()`**와 **`sigaction()`** 두 축을 중심으로 묶어 보면 구조가 보인다. 여기에 `pause()`의 레이스 조건을 피하는 `sigsuspend()`/`sigwait()`, 비지역 점프(`sigsetjmp`), 비동기 I/O(`POSIX:AIO`)까지 한데 정리해 보았다.

![시그널 생명주기와 주기 타이머 드리프트 제어](../assets/signal-lifecycle-and-timers.svg)

---

## 1. 차단(Blocking)과 무시(Ignoring)는 다르다

시그널은 **생성(Generation) → 대기(Pending) → 전달(Delivery) 및 포착(Catching)** 단계를 거친다(생성과 전달 사이 구간이 Lifetime이다). 여기서 처음 접할 때 자주 헷갈리는 게 차단과 무시의 차이다.

| 방식 | 설정 API | 시그널 도착 시 동작 |
|---|---|---|
| **차단 (Blocking)** | `sigprocmask(SIG_BLOCK, ...)` | 시그널을 버리지 않고 커널 **Pending 집합에 보류** → 나중에 Unblock되면 전달 |
| **무시 (Ignoring)** | `sigaction` (`sa_handler = SIG_IGN`) | 도착하자마자 **폐기(Discard)** → 나중에 복구해도 지나간 시그널은 돌아오지 않음 |

임계 구역을 돌 때 잠시 시그널을 미뤄 두고 싶다면 무시가 아니라 **차단**을 써야 한다. (물론 `SIGKILL`(9)과 `SIGSTOP`(19)은 차단도 무시도 포착도 안 된다.)

---

## 2. 시그널 보내기: 셸 `kill`, `kill()`, `raise()`, `alarm()`

이름이 `kill`이라서 죽이는 명령어처럼 보이지만, 사실은 지정한 프로세스에 아무 시그널이나 보내는 도구다. 셸에서 이름을 쓸 때는 앞의 `SIG`를 뗀다(예: `USR1`).

```bash
kill -s signal_name pid ...       # 예: kill -s USR1 3423
kill -l [exit_status]             # 시스템이 지원하는 시그널 목록 출력
kill [-signal_name] pid ...       # 예: kill -KILL 6986
kill [-signal_number] pid ...     # 예: kill -9 3423
```

POSIX가 시스템 간 이식성을 보장하는 번호는 **`0`(null signal), `1`(`SIGHUP`), `2`(`SIGINT`), `3`(`SIGQUIT`), `6`(`SIGABRT`), `9`(`SIGKILL`), `14`(`SIGALRM`), `15`(`SIGTERM`)** 8개다.

프로그램 코드에서 시그널을 발생시키는 API는 세 가지다.

| 함수 | 헤더 | 동작 및 반환값 |
|---|---|---|
| `int kill(pid_t pid, int sig)` | `<signal.h>` | `pid > 0`: 해당 PID, `pid == 0`: 호출자 프로세스 그룹, `pid == -1`: 권한 있는 모든 프로세스, `pid < -1`: 그룹 `\|pid\|` 전체 (`0` / `-1` + `errno`) |
| `int raise(int sig)` | `<signal.h>` | 호출한 프로세스 **자기 자신**에게 `sig` 전송 (`0` / 실패 시 비0 + `errno`) |
| `unsigned alarm(unsigned seconds)` | `<unistd.h>` | **비블로킹**: 즉시 반환하고 `seconds`초 뒤 `SIGALRM` 예약 (`0`이면 기존 알람 취소). 이전 알람 잔여 초 반환, **오류를 반환하지 않음** |

```c
/* simplealarm.c: alarm(10)은 바로 반환하고, 10초 뒤 기본 SIGALRM으로 종료된다 */
#include <unistd.h>
int main(void) {
    alarm(10);
    for (;;) ;
}
```

---

## 3. 시그널 집합(`sigset_t`)과 마스크(`sigprocmask`)

POSIX는 시그널 묶음을 `sigset_t` 구조체로 다루며, 비트 연산으로 직접 건드리지 않고 전용 5개 함수로 조작한다.

```c
#include <signal.h>

int sigemptyset(sigset_t *set);                   /* 빈 집합 (0 / -1) */
int sigfillset(sigset_t *set);                    /* 전체 시그널 (0 / -1) */
int sigaddset(sigset_t *set, int signo);          /* 추가 (0 / -1) */
int sigdelset(sigset_t *set, int signo);          /* 제거 (0 / -1) */
int sigismember(const sigset_t *set, int signo);  /* 포함 1, 미포함 0, 오류 -1 */

int sigprocmask(int how, const sigset_t *restrict set, sigset_t *restrict oset);
```

- **`how`**: `SIG_BLOCK`(기존 마스크에 합집합 추가), `SIG_UNBLOCK`(제거), `SIG_SETMASK`(전체 교체). `set == NULL`이면 변경 없이 현재 마스크만 `*oset`에 읽어 온다.
- **멀티스레드 주의**: `sigprocmask()`는 단일 스레드 전용이다. 멀티스레드 프로세스에서는 `pthread_sigmask()`를 써야 한다.

```c
/* SIGINT를 임시 차단했다가 oldmask로 복원하는 관용구 */
sigset_t newsigset, oldmask;
if (sigemptyset(&newsigset) == -1 || sigaddset(&newsigset, SIGINT) == -1)
    perror("Failed to initialize signal set");
else if (sigprocmask(SIG_BLOCK, &newsigset, &oldmask) == -1)
    perror("Failed to block SIGINT");
/* --- 임계 구역 --- */
sigprocmask(SIG_SETMASK, &oldmask, NULL);
```

---

## 4. `sigaction`과 단일 스레드 임계 구역 보호

```c
#include <signal.h>

struct sigaction {
    void (*sa_handler)(int);                         /* SIG_DFL, SIG_IGN, 또는 핸들러 함수 */
    sigset_t sa_mask;                                /* 핸들러 실행 중 추가 차단할 시그널 집합 */
    int sa_flags;                                    /* 0, SA_SIGINFO, SA_RESTART 등 */
    void (*sa_sigaction)(int, siginfo_t *, void *);  /* POSIX:RTS/XSI 실시간 핸들러 (값 전달 가능) */
};

int sigaction(int sig, const struct sigaction *restrict act,
              struct sigaction *restrict oact);
```

기본 POSIX의 `void handler(int)`는 시그널 번호 외에 추가 값을 넘길 수 없다. 값이 필요하면 실시간 확장(`POSIX:RTS` / `POSIX:XSI`)에서 `sa_flags`에 `SA_SIGINFO`를 켜고 `sa_sigaction`을 쓴다. 또 기존에 기본 동작(`SIG_DFL`)으로 되어 있을 때만 `SIG_IGN`으로 바꾸고 싶다면 먼저 `oact`로 조회한 뒤 덮어쓰면 된다.

```c
struct sigaction act;
if (sigaction(SIGINT, NULL, &act) == -1)
    perror("Failed to get old handler for SIGINT");
else if (act.sa_handler == SIG_DFL) {
    act.sa_handler = SIG_IGN;
    if (sigaction(SIGINT, &act, NULL) == -1)
        perror("Failed to ignore SIGINT");
}
```

### 4.1 `signalterminate.c` — 플래그 하나만 공유할 때

스레드가 하나뿐이어도 비동기 핸들러가 `main`과 변수를 공유하면 임계 구역 문제가 생긴다. 종료 플래그 정도라면 `volatile sig_atomic_t`로 선언해 핸들러에서 `1`만 세워 두고, `main`이 루프를 빠져나와 뒷정리를 마친 뒤 종료하면 된다.

```c
static volatile sig_atomic_t doneflag = 0;

static void setdoneflag(int signo) {
    (void)signo;
    doneflag = 1;       /* 원자적 쓰기 + volatile로 컴파일러 레지스터 캐싱 방지 */
}

/* main(): sigaction(SIGINT, ...) 등록 후 while (!doneflag) { sin 평균 계산 } -> 결과 출력 후 종료 */
```

### 4.2 `average.c` — 문자열 버퍼를 공유할 때

문제는 `char buf[BUFSIZE]` 같은 다바이트 버퍼다. 버퍼는 `sig_atomic_t`로 만들 수 없으니, `main`이 `snprintf()`로 버퍼를 고치는 동안만큼은 `sigprocmask()`로 `SIGUSR1`을 막아 두었다가 갱신이 끝난 뒤 풀어 줘야 한다.

```c
static char buf[BUFSIZE];
static int buflen = 0;

static void report_handler(int signo) {
    int saved_errno = errno;                 /* 1) main의 errno 보존 */
    (void)signo;
    write(STDOUT_FILENO, buf, buflen);       /* 2) printf 대신 async-signal-safe write() */
    errno = saved_errno;                     /* 3) errno 복원 */
}

static void update_results(double avg) {
    sigset_t oset;
    sigprocmask(SIG_BLOCK, &usr1set, &oset); /* 버퍼 갱신 중 SIGUSR1 보류(Pending) */
    buflen = snprintf(buf, sizeof buf, "Current average = %f\n", avg);
    sigprocmask(SIG_SETMASK, &oset, NULL);   /* 복원 직후 보류된 SIGUSR1 전달 */
}
```

---

## 5. `pause()`는 왜 위험하고, `sigsuspend()`/`sigwait()`는 왜 나왔을까?

시그널을 기다릴 때 `while (!sigreceived);`처럼 빈 루프를 돌리면 CPU만 100% 태우게 된다. 그래서 잠들어 기다리는 `pause()`를 쓰기 쉬운데, 여기에는 골치 아픈 레이스 조건이 숨어 있다.

### 5.1 `pause()`의 Lost Wakeup
```c
#include <unistd.h>
int pause(void);   /* 핸들러 실행 또는 종료 시그널 전달까지 대기, 항상 -1 (errno == EINTR) */
```
`while (sigreceived == 0) pause();`를 보면 조건 검사와 `pause()` 진입 사이에 미세한 틈이 있다. 하필 그 틈에 시그널이 와서 핸들러가 `sigreceived = 1`을 찍고 돌아온 직후 `pause()`로 들어가 버리면, 다음 시그널이 오지 않는 한 프로세스가 **영원히 깨어나지 못한다**. `pause()` 바로 앞에 `sigprocmask(SIG_UNBLOCK, ...)`를 붙여도 두 시스템 콜 사이 틈이 그대로 남기 때문에 소용없다.

### 5.2 해결책 1: `sigsuspend()` — 마스크 교체와 대기를 한 번에

```c
#include <signal.h>
int sigsuspend(const sigset_t *sigmask);   /* 원자적 마스크 교체+대기, 반환 시 이전 마스크 복원, 항상 -1 */
```

커널이 마스크 교체와 수면 진입을 **원자적 연산 하나로** 묶어 주니 틈이 사라진다. 다만 쓰기 전에 한 가지를 반드시 지켜야 한다. `sigprocmask(SIG_BLOCK, ...)`으로 `signum`을 **미리 막아 두지 않고** 바로 `sigsuspend(&sigmost)`를 호출하면, 들어가기 직전에 온 시그널을 여전히 놓친다.

- **패턴 1 — 다른 시그널을 전부 막고 기다릴 때 (`if`로 충분)**:
  ```c
  sigfillset(&maskall);
  sigfillset(&maskmost);
  sigdelset(&maskmost, signum);
  sigprocmask(SIG_SETMASK, &maskall, &maskold);   /* 1) 전체 차단 */
  if (sigreceived == 0)                           /* 오직 signum만 깨울 수 있으므로 if */
      sigsuspend(&maskmost);                      /* 2) 원자적으로 signum만 해제+대기 */
  sigprocmask(SIG_SETMASK, &maskold, NULL);       /* 3) 원래 마스크 복원 */
  ```
- **패턴 2 — 다른 시그널도 허용하면서 기다릴 때 (`while` 필수)**:
  ```c
  sigprocmask(SIG_SETMASK, NULL, &maskblocked);
  sigprocmask(SIG_SETMASK, NULL, &maskunblocked);
  sigaddset(&maskblocked, signum);
  sigdelset(&maskunblocked, signum);
  sigprocmask(SIG_BLOCK, &maskblocked, &maskold); /* 1) signum만 추가 차단 */
  while (sigreceived == 0)                        /* 다른 시그널에 깰 수 있으므로 while */
      sigsuspend(&maskunblocked);                 /* 2) 원자적 해제+대기 */
  sigprocmask(SIG_SETMASK, &maskold, NULL);       /* 3) 원래 마스크 복원 */
  ```

### 5.3 해결책 2: `sigwait()` — 핸들러 없이 동기적으로 꺼내 쓰기 (`countsignals.c`)

핸들러를 등록하고 비동기 안전성을 일일이 따지는 게 번거롭다면, 아예 시그널을 막아 둔 뒤 동기 함수처럼 꺼내 쓰는 `sigwait()`가 훨씬 편하다.

```c
#include <signal.h>
/* 성공 시 0, 실패 시 POSIX 표준은 양수 오류 번호 직접 반환 (구형 구현에서는 -1 + errno) */
int sigwait(const sigset_t *restrict set, int *restrict signo);
```

| 비교 항목 | `sigsuspend(&mask)` | `sigwait(&set, &signo)` |
|---|---|---|
| **인자 집합 의미** | 대기 중 **차단할** 시그널 | 대기하여 **받을** 시그널 (의미 반대) |
| **마스크 변경** | 임시 교체 후 복원 | 변경 안 함 (호출 전 `SIG_BLOCK` 필수) |
| **핸들러 실행** | 핸들러 호출됨 | Pending 집합에서 직접 소비 (**핸들러 불필요**) |

```c
/* countsignals.c: 핸들러 없이 SIGUSR1 횟수 집계 */
sigset_t sigset;
int signo, signalcount = 0;

sigemptyset(&sigset);
sigaddset(&sigset, SIGUSR1);
sigprocmask(SIG_BLOCK, &sigset, NULL);   /* 먼저 차단해 Pending 상태로 모음 */
for (;;) {
    if (sigwait(&sigset, &signo) == 0) {
        signalcount++;
        fprintf(stderr, "Number of signals so far: %d\n", signalcount);
    }
}
```

---

## 6. 핸들러 4원칙과 비지역 점프 (`sigsetjmp` / `siglongjmp`)

### 6.1 시그널 핸들러를 짤 때 지킬 4가지
1. **`EINTR` 재시작**: 중단 가능한 시스템 콜은 `errno == EINTR` 시 재시도한다(`r_read`, `r_write`).
2. **Async-signal-safe 함수만 호출**: `printf`, `malloc`/`free`, `strerror`는 피하고 `write`, `_exit`, `sem_post` 같은 안전 함수만 쓴다.
3. **공유 상태 보호**: `volatile sig_atomic_t`를 쓰거나 `sigprocmask`로 임계 구역을 막는다.
4. **`errno` 백업·복원**: 핸들러 진입 시 저장, 나가기 직전 복원.

### 6.2 `sigsetjmp()` / `siglongjmp()` (`sigjmp.c`)
함수 호출이 열 단계쯤 깊게 들어간 상태에서 `Ctrl+C`를 맞았을 때, 종료하지 않고 맨 위 메인 루프로 돌아오고 싶다면 어떻게 할까? 모든 함수마다 플래그를 검사해 거슬러 올라오는 간접 방식 대신 `<setjmp.h>`의 비지역 점프로 단번에 복귀할 수 있다. 일반 `setjmp`/`longjmp`와 달리 `savemask != 0`을 주면 **시그널 마스크까지 같이 저장·복원**해 준다.

```c
#include <setjmp.h>
int  sigsetjmp(sigjmp_buf env, int savemask);  /* 직접 호출 시 0, siglongjmp 복귀 시 val(비0) 반환 */
void siglongjmp(sigjmp_buf env, int val);
```

```c
/* sigjmp.c 핵심 구조 */
static sigjmp_buf jmpbuf;
static volatile sig_atomic_t jumpok = 0;

static void jumphand(int signo) {
    (void)signo;
    if (!jumpok) return;        /* jumpbuf 초기화 전 조기 Ctrl+C 방어 */
    siglongjmp(jmpbuf, 1);
}

int main(void) {
    /* 1) sigaction은 sigsetjmp 이전에 한 번만 등록 (점프 복귀 때마다 재등록 방지) */
    struct sigaction act = {0};
    act.sa_handler = jumphand;
    sigemptyset(&act.sa_mask);
    sigaction(SIGINT, &act, NULL);

    if (sigsetjmp(jmpbuf, 1) != 0)
        fprintf(stderr, "Returned to main loop due to ^C\n");
    jumpok = 1;                 /* 2) sigsetjmp 완료 후에만 점프 허용 */
    /* ... 메인 연산 루프 ... */
}
```

---

## 7. 비동기 I/O (`POSIX:AIO`)

동기 `read()`/`write()`는 I/O가 끝날 때까지 프로세스를 묶어 두지만, `<aio.h>`의 POSIX AIO는 커널 큐에 요청만 던져 두고 즉시 돌아와 다른 연산을 계속할 수 있게 해 준다.

```c
#include <aio.h>

/* struct aiocb 핵심 필드:
 * int aio_fildes;             volatile void *aio_buf;       size_t aio_nbytes;
 * off_t aio_offset;           int aio_reqprio; (우선순위 낮춤)
 * int aio_lio_opcode; (lio_listio 다중 요청용)
 * struct sigevent aio_sigevent; (SIGEV_NONE 또는 SIGEV_SIGNAL + sigev_signo)
 */
int     aio_read(struct aiocb *aiocbp);                 /* 비동기 읽기 요청 (0 / -1) */
int     aio_write(struct aiocb *aiocbp);                /* 비동기 쓰기 요청 (0 / -1) */
int     aio_error(const struct aiocb *aiocbp);          /* 0(완료), EINPROGRESS(진행), 오류 코드 */
ssize_t aio_return(struct aiocb *aiocbp);               /* 완료 후 실제 처리 바이트 수 회수 */
int     aio_suspend(const struct aiocb *const list[], int nent,
                    const struct timespec *timeout);    /* ≥1 완료(timeout==NULL) 또는 타임아웃 대기 */
int     aio_cancel(int fildes, struct aiocb *aiocbp);   /* aiocbp==NULL이면 fildes의 모든 요청 취소 */
```

`aio_cancel()`은 `AIO_CANCELED`, `AIO_NOTCANCELED`, `AIO_ALLDONE`, 또는 오류 시 `-1`(+ `errno`)을 반환한다. 완료 확인은 ① `aio_error()` 폴링, ② `aio_suspend()` 블록 대기, ③ `aio_sigevent`에 `SIGEV_SIGNAL`을 걸어 시그널로 통지받는 세 가지 방식 중 고를 수 있다.

---

### 관련 문서
- 이전: [UNIX 특수 파일: Pipe와 FIFO(Named Pipe)](../06-special-files-and-ipc/pipes-fifos-and-filters.md)
- 다음: [시간 표현, 고해상도 클럭과 POSIX 타이머](./times-clocks-and-timers.md)
- 시그널 기초와 번호표: [운영체제 자원 관리, 동시성, 인터럽트와 시그널](../02-os-concurrency-and-safety/os-resources-concurrency-and-interrupts.md)
- 멀티스레드 전용 시그널 스레드(`pthread_sigmask` + `sigwait`): [뮤텍스, 조건 변수와 스레드 동기화](../08-threads-and-synchronization/mutexes-and-condition-variables.md)

[← 이전: Pipe와 FIFO](../06-special-files-and-ipc/pipes-fifos-and-filters.md) · [US6B 목차](../README.md) · [다음: 시간과 타이머 →](./times-clocks-and-timers.md)
