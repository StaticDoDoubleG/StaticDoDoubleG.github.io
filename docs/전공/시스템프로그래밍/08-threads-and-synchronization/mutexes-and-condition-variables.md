---
title: 뮤텍스, 조건 변수와 스레드 동기화
description: 경쟁 상태(잔액 갱신·count++ S0–S5 인터리빙), pthread_mutex 생명주기·안전 해제, pthread_once vs static 뮤텍스(printinitonce/printinitmutex), 조건 변수 전체 API(init/destroy/wait/timedwait/signal/broadcast)와 while 루프, 멀티스레드 시그널 3전달 방식·pthread_kill·pthread_sigmask·signalthread, Read-Write Lock(Strong Reader/Writer), pthread_sigmask 기반 strerror_r과 데드락·Priority Inversion
course: US6B
theme: 08-threads-and-synchronization
order: 13
tags: [Pthreads, Synchronization, Mutex, Condition-Variable, pthread_once, RWLock, pthread_sigmask, Deadlock, Priority-Inversion]
---

# 뮤텍스, 조건 변수와 스레드 동기화

스레드는 전역 변수와 힙 메모리를 직접 공유해 빠르고 편하지만, 동기화 없이 같은 변수를 동시에 읽고 쓰면 **경쟁 상태(Race Condition)**가 발생한다. 여기서는 공유 자원을 보호하는 **뮤텍스(Mutex)**, 특정 데이터 조건을 CPU 낭비 없이 기다리는 **조건 변수(Condition Variable)**, 멀티스레드 시그널 처리, **Read-Write Lock**, 그리고 자주 마주치는 동기화 장애를 정리해 보았다.

---

## 1. 경쟁 상태(Race Condition)와 임계 구역

고급 언어에서는 한 줄짜리 연산(`count++`, `balance += 200`)도 CPU에서는 **`Load → Add/Sub → Store`** 3단계로 실행되며 그 사이에 문맥 전환이 끼어들 수 있다.

- **은행 입금 손실**: 잔액 `$1000`에 두 스레드가 동시에 `$200`씩 입금할 때 둘 다 `$1000`을 읽고 `$1200`을 계산해 덮어쓰면 최종 잔액이 `$1400`이 아니라 **`$1200`**이 된다.
- **`count++` / `count--` 6단계 인터리빙 (초기 `count = 5`)**:
  ```text
  S0: Producer  reg1 = count      (reg1 = 5)
  S1: Producer  reg1 = reg1 + 1   (reg1 = 6)
  S2: Consumer  reg2 = count      (reg2 = 5)
  S3: Consumer  reg2 = reg2 - 1   (reg2 = 4)
  S4: Producer  count = reg1      (count = 6)
  S5: Consumer  count = reg2      (count = 4)   ← 원래 5여야 하지만 4(S4/S5 바뀌면 6)로 깨짐
  ```

공유 데이터에 접근하는 **임계 구역(Critical Section)**은 반드시 **상호 배제(Mutual Exclusion)**로 보호해야 하며, 모든 스레드가 일관되게 같은 락을 획득·해제하도록 설계하는 책임은 프로그래머에게 있다.

---

## 2. 뮤텍스 (Mutex)와 1회 초기화 (`pthread_once`)

뮤텍스의 생명주기는 생성·초기화 → 잠금 요청 → 1개 스레드만 획득해 임계 구역 실행 → 해제 → 다음 대기 스레드 획득 → 사용 종료 후 파괴 순으로 흘러간다. 모든 `pthread_mutex_*` 함수는 성공 시 `0`, 실패 시 양수 오류 코드를 직접 반환한다.

| 단계 | API / 매크로 | 주의사항 |
|---|---|---|
| **정적 초기화** | `pthread_mutex_t m = PTHREAD_MUTEX_INITIALIZER;` | 기본 속성 정적 할당 시 사용 |
| **동적 초기화** | `int pthread_mutex_init(pthread_mutex_t *restrict m, const pthread_mutexattr_t *restrict attr);` | `attr = NULL` 기본 속성. **이미 초기화된 뮤텍스 재초기화는 UB** |
| **잠금 / 시도** | `int pthread_mutex_lock(pthread_mutex_t *m);`<br>`int pthread_mutex_trylock(pthread_mutex_t *m);` | `lock`은 대기 큐에서 블록; `trylock`은 이미 잠겨 있으면 즉시 **`EBUSY`** 반환 |
| **해제 / 파괴** | `int pthread_mutex_unlock(pthread_mutex_t *m);`<br>`int pthread_mutex_destroy(pthread_mutex_t *m);` | **안전 해제 규칙**: 다른 스레드가 잠근 채 파괴하거나 파괴 후 참조하면 UB |

### 2.1 정확히 1회 초기화 (`printinitonce` / `printinitmutex`)

초기화 루틴이 여러 스레드에서 호출될 때 "최소 1회이면서 최대 1회" 실행되도록 보장하는 방법은 세 가지다.

```c
#include <pthread.h>

/* int pthread_once(pthread_once_t *once_control, void (*init_routine)(void)); */
/* printinitonce.c: 매개변수 없는 1회 초기화 */
static pthread_once_t initonce = PTHREAD_ONCE_INIT;
static int var = 0;

static void initialization(void) {
    var = 1;            /* 어떤 호출자도 printinitonce 반환 전에 완료되므로 var에 별도 락 불필요 */
}
int printinitonce(void) {
    return pthread_once(&initonce, initialization);
}

/* printinitmutex.c: 매개변수가 필요한 1회 초기화 */
int printinitmutex(int *varp, int value) {
    static int done = 0;
    static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER; /* 호출 간 동일 객체 유지 */
    int err = pthread_mutex_lock(&lock);
    if (err != 0) return err;
    if (!done) {
        *varp = value;
        done = 1;
    }
    return pthread_mutex_unlock(&lock);
}
```

구조가 허락한다면 메인 스레드가 `pthread_create()`를 호출하기 전에 모든 초기화를 끝내 두는 것이 가장 단순하다.

---

## 3. 조건 변수 (Condition Variable)

뮤텍스가 **접근 권한**을 통제한다면, **조건 변수(`pthread_cond_t`)**는 **공유 데이터의 값 조건(`x == y` 등)**이 충족될 때까지 Busy Waiting(`while (x != y);`) 없이 잠들어 기다리게 해 준다. **반드시 하나의 뮤텍스와 쌍으로 임계 구역 안에서 사용**한다.

```c
#include <pthread.h>

pthread_cond_t cond = PTHREAD_COND_INITIALIZER;   /* 정적 초기화 */
int pthread_cond_init(pthread_cond_t *restrict cond, const pthread_condattr_t *restrict attr);
int pthread_cond_destroy(pthread_cond_t *cond);   /* 대기 중 스레드가 있거나 파괴 후 참조 시 UB */

int pthread_cond_wait(pthread_cond_t *restrict cond, pthread_mutex_t *restrict mutex);
int pthread_cond_timedwait(pthread_cond_t *restrict cond, pthread_mutex_t *restrict mutex,
                           const struct timespec *restrict abstime); /* 만료 시 ETIMEDOUT */
int pthread_cond_signal(pthread_cond_t *cond);    /* 대기 스레드 최소 1개 깨움 */
int pthread_cond_broadcast(pthread_cond_t *cond); /* 대기 스레드 모두 깨움 */
```

![조건 변수와 뮤텍스 대기 큐 핸드오프](../assets/thread-sync-primitives.svg)

```c
/* Waiter 스레드 */                             /* Notifier 스레드 */
pthread_mutex_lock(&m);                         pthread_mutex_lock(&m);
while (x != y)                                  x++;
    pthread_cond_wait(&v, &m);                  pthread_cond_signal(&v);
/* 깨어나면 m 재획득 완료 & x == y 보장 */        pthread_mutex_unlock(&m);
pthread_mutex_unlock(&m);
```

- **원자적 핸드오프**: `pthread_cond_wait(&v, &m)`은 호출 시 보유한 `m`을 **원자적으로 해제하면서 `v` 대기 큐에서 잠들고**, 통지를 받으면 `v` 대기 큐 → `m` 대기 큐로 이동해 **`m`을 재획득한 뒤 반환**한다. 같은 조건 변수에 서로 다른 뮤텍스를 넘겨 동시 대기하면 UB다.
- **왜 `if`가 아니라 `while (!cond)`로 감싸야 하는가?**
  1. **Spurious Wakeup (허위 기상)**: 시그널 전달 등의 이유로 아무도 `signal`하지 않았는데 `0`을 반환할 수 있다.
  2. **조건 미충족 통지**: `x++`할 때마다 통지하면 아직 `x != y`인 상태에서도 깨어날 수 있다.
  3. **Stolen Condition**: `v` 큐에서 `m` 큐로 옮겨지는 사이 다른 스레드가 먼저 `m`을 차지해 조건을 다시 거짓으로 바꿀 수 있다.

---

## 4. 멀티스레드 시그널 처리 (`pthread_kill`, `pthread_sigmask`, `signalthread`)

멀티스레드 프로세스에서는 **시그널 핸들러는 프로세스 전체가 공유**하고, **시그널 마스크는 스레드마다 독립**으로 갖는다.

- **3가지 시그널 전달 방식**:
  1. **Asynchronous (비동기)**: 해당 시그널을 차단하지 않은 임의의 스레드 1개에 전달.
  2. **Synchronous (동기)**: 예외(`SIGSEGV`, `SIGFPE` 등)를 직접 일으킨 바로 그 스레드에 전달.
  3. **Directed (지정)**: `pthread_kill(thread, sig)`로 명시한 특정 스레드에 전달.

```c
#include <pthread.h>
#include <signal.h>

int pthread_kill(pthread_t thread, int sig);
int pthread_sigmask(int how, const sigset_t *restrict set, sigset_t *restrict oset);
/* how: SIG_SETMASK, SIG_BLOCK, SIG_UNBLOCK (성공 0, 실패 시 오류 번호 직접 반환) */
```

비동기 시그널이 아무 스레드에나 떨어지면 디버깅이 어렵기 때문에, 실전에서는 **전용 시그널 스레드 아키텍처(`signalthread.c`)**를 주로 쓴다. 메인 스레드가 워커를 띄우기 전에 대상 시그널을 `pthread_sigmask(SIG_BLOCK, ...)`으로 막아 두면 모든 워커가 그 마스크를 물려받고, 전용 스레드 하나만 `sigwait(&set, &signo)`로 동기 대기(또는 그 스레드만 `SIG_UNBLOCK`)하며 종료 플래그 등을 처리한다.

```c
/* signalthread.c 핵심 구조 */
static void *signalthread(void *arg) {
    int signo, err;
    sigset_t set;
    sigemptyset(&set);
    sigaddset(&set, *(int *)arg);
    if ((err = sigwait(&set, &signo)) == 0)
        setdone();              /* SIGUSR1 등 수신 시 전체 워커 안전 종료 플래그 설정 */
    return NULL;
}
```

---

## 5. Read-Write Lock과 Thread-Safe·Async-Signal-Safe `strerror_r`

### 5.1 Read-Write Lock (`pthread_rwlock_t`)
읽기는 다수 스레드의 동시 접근을 허용하고 쓰기만 배타적으로 잠근다.
- **Strong Reader Synchronization**: 현재 쓰는 스레드가 없는 한 읽는 스레드에 우선권 부여.
- **Strong Writer Synchronization**: 대기 중이거나 실행 중인 쓰기 스레드가 모두 끝날 때까지 새 읽기 스레드를 지연. *(POSIX는 기본 우선순위를 구현에 맡긴다.)*

```c
#include <pthread.h>

int pthread_rwlock_init(pthread_rwlock_t *restrict rwlock, const pthread_rwlockattr_t *restrict attr);
int pthread_rwlock_destroy(pthread_rwlock_t *rwlock);   /* 파괴된 rwlock은 init으로 재초기화 가능 */
int pthread_rwlock_rdlock(pthread_rwlock_t *rwlock);
int pthread_rwlock_tryrdlock(pthread_rwlock_t *rwlock); /* 점유 시 EBUSY */
int pthread_rwlock_wrlock(pthread_rwlock_t *rwlock);
int pthread_rwlock_trywrlock(pthread_rwlock_t *rwlock); /* 점유 시 EBUSY */
int pthread_rwlock_unlock(pthread_rwlock_t *rwlock);
```

뮤텍스보다 내부 오버헤드가 크므로 읽기 작업 시간이 길고 읽기 비중이 높은 구조(`listlib_rw.c`처럼 `pthread_once`로 rwlock을 초기화하고 읽기=`rdlock`·수정=`wrlock`으로 분리하는 경우)에서 효과가 크다. 이미 `wrlock`을 보유한 스레드가 `rdlock`을 다시 부르거나 반대 순서로 중첩하면 데드락 위험이 있다.

### 5.2 `strerror_r` / `perror_r` — 시그널 차단 + 뮤텍스
`strerror()`와 `perror()`를 하나의 `static` 뮤텍스로 감싸더라도, 락을 쥔 채 시그널 핸들러가 끼어들어 다시 `perror_r()`을 호출하면 **자기 데드락**에 빠진다. 따라서 멀티스레드 안전 함수인 **`pthread_sigmask()`**로 모든 시그널을 막은 뒤 락을 잡고, 언락 직후 원래 마스크를 복원한다.

```c
/* 멀티스레드 환경에서는 sigprocmask가 아니라 pthread_sigmask 사용 */
sigset_t maskall, maskold;
sigfillset(&maskall);
pthread_sigmask(SIG_SETMASK, &maskall, &maskold);  /* 1) 모든 시그널 차단 */
pthread_mutex_lock(&lock);                         /* 2) 뮤텍스 획득 */
/* ... strerror(errnum) 결과를 호출자 버퍼에 복사 또는 perror() 수행 ... */
pthread_mutex_unlock(&lock);                       /* 3) 뮤텍스 해제 */
pthread_sigmask(SIG_SETMASK, &maskold, NULL);      /* 4) 원래 시그널 마스크 복원 */
```

---

## 6. 자주 겪는 동기화 장애 3가지

1. **자기 데드락 (Self-Deadlock)**: 기본 뮤텍스를 보유한 스레드가 같은 뮤텍스를 다시 `lock`하면 영구 대기한다(표준 기본 뮤텍스는 `EDEADLK` 반환을 보장하지 않는다).
2. **오류 경로의 언락 누락 (Lock Leak)**: 임계 구역 내부 오류 분기에서 `unlock` 없이 조기 `return`하면 이후 대기하는 모든 스레드가 영원히 멈춘다.
3. **우선순위 역전 (Priority Inversion — 1997 Mars Pathfinder 사례)**: 낮은 우선순위 스레드가 뮤텍스를 쥔 채 중간 우선순위 스레드에 선점당하면, 그 뮤텍스를 기다리는 **높은 우선순위 스레드**까지 무기한 지연된다.

---

### 관련 문서
- 이전: [POSIX Threads(Pthreads) 기초와 생명주기](./posix-threads-and-lifecycle.md)
- 다음: [임계 구역과 세마포어 (POSIX Unnamed & Named Semaphores)](./semaphores-and-critical-sections.md)
- `sigwait`의 원리: [UNIX 시그널 심화: 마스크, sigaction, 대기 메커니즘과 AIO](../07-signals-and-timers/signals-masks-and-async-handling.md)

[← 이전: POSIX Threads](./posix-threads-and-lifecycle.md) · [US6B 목차](../README.md) · [다음: 임계 구역과 세마포어 →](./semaphores-and-critical-sections.md)
