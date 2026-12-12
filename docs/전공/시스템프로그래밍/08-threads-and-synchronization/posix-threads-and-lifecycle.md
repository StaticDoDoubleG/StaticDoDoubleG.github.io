---
title: POSIX Threads(Pthreads) 기초와 생명주기
description: 다중 FD 감시 5가지 접근법 비교, 멀티태스킹·Kernel vs User Thread·생성 비용 벤치마크, pthread 반환값 규약(errno 미사용), create/join/detach/exit, 스레드 취소(PTHREAD_CANCEL_ASYNCHRONOUS/DEFERRED·pthread_testcancel), 인자 전달·반환값 코드(copyfilemalloc vs copyfilepass, badparameters.c), Thread Safety vs Async-Signal Safety
course: US6B
theme: 08-threads-and-synchronization
order: 12
tags: [Pthreads, POSIX-Threads, Concurrency, pthread_create, pthread_join, pthread_cancel, Thread-Safety]
---

# POSIX Threads(Pthreads) 기초와 생명주기

서버가 여러 클라이언트의 파일 디스크립터를 동시에 감시해야 할 때 선택할 수 있는 방식을 비교해 보면 스레드가 왜 널리 쓰이는지 알 수 있다.

| 다중 FD 모니터링 접근법 | 구조적 한계 |
|---|---|
| 1. 다중 프로세스 (`fork`) | 변수를 공유하지 않아 통신에 OS IPC 필요 |
| 2. `select()` / `poll()` | 블로킹 호출이라 대기 중 임의의 다른 작업 수행 제약 |
| 3. 논블로킹 I/O + 폴링 | 각 FD를 확인하는 폴링 주기를 코드에 하드코딩해야 함 |
| 4. `POSIX:AIO` + 시그널 통지 | 시그널 핸들러가 Async-signal-safe 함수로 엄격히 제한됨 |
| **5. FD당 스레드 1개 (`Pthreads`)** | 각 스레드가 일반 블로킹 `read()`를 독립 호출하면서 메모리를 직접 공유 |

프로세스(`fork`)와 달리 메모리를 공유한다는 점 때문에 코드가 간결해지지만, 인자 전달이나 오류 반환 규약은 기존 UNIX 시스템 콜과 다른 부분이 많아 따로 정리해 보았다.

![POSIX 스레드 메모리 공유, 조건 변수 핸드오프와 세마포어 패턴](../assets/thread-sync-primitives.svg)

---

## 1. 스레드 모델, Kernel vs User Thread와 생성 비용

스레드를 쓰는 주된 이유는 두 가지다. ① 비동기 이벤트를 스레드 단위로 나누어 다루기 편하고, ② 공유 메모리 멀티프로세서 환경에서 연산을 병렬화할 수 있다.

- **멀티태스킹 모델**: 단일 CPU에서는 스케줄러가 시분할 다중화(Time-division Multiplexing)로 문맥 전환을 반복해 동시 실행처럼 보이게 하고, 멀티코어에서는 실제로 여러 CPU에서 병렬 실행된다. 모든 프로세스에는 최소 1개의 스레드가 존재하며, OS 스케줄러가 선점형이면 스레드도 선점형으로 동작한다.
- **Kernel Thread vs User Thread**:
  - **커널 스레드(Kernel Thread)**: OS 커널이 직접 관리하고 스케줄링하는 스레드.
  - **사용자 스레드(User Thread)**: 사용자 공간의 스레드 라이브러리가 관리·스케줄링하는 스레드(커널은 개별 사용자 스레드를 인지하지 못함).
- **커널 공간 vs 사용자 공간**: 커널 공간(커널·드라이버)은 I/O 지연을 피하기 위해 디스크로 **스왑 아웃되지 않으며**, 사용자 공간은 필요 시 스왑 아웃될 수 있다.

| 비교 항목 | 프로세스 (`fork`) | 스레드 (`pthread_create`) |
|---|---|---|
| **커널 스케줄링 단위** | 가장 무거운(Heaviest) 단위 | 가장 가벼운(Lightest) 단위 |
| **독립 소유 자원** | 가상 주소 공간 전체, 열린 FD, 소켓, 시그널 핸들러 | **자신의 스택, CPU 레지스터(PC 포함), 시그널 마스크, `errno`/TLS** |
| **공유 자원** | 명시적 IPC/`fork` 상속 외 비공유 | 프로세스의 **Text, 전역/정적 데이터, Heap, 열린 FD, 시그널 핸들러** |
| **50,000회 생성 벤치마크** | **41.07s ~ 104.05s** (Opteron `41.07s`, POWER4 `104.05s`) | **0.66s ~ 2.03s** (약 **25~60배** 빠름) |

---

## 2. Pthreads 오류 규약과 생명주기 API

POSIX 스레드 API(`<pthread.h>`)를 처음 쓸 때 가장 먼저 유의해야 할 점은 기존 UNIX 시스템 콜과 **오류 반환 방식이 다르다**는 것이다.
1. **성공 `0`, 실패 시 양수 오류 번호 직접 반환**: `-1`을 반환하지 않고 `errno`도 설정하지 않으므로 `perror()` 대신 `strerror(error)`를 써야 한다.
2. **`EINTR` 없음**: 어떤 `pthread_*` 함수도 `EINTR`을 반환하지 않는다.
3. **예외 반환값**: `pthread_self()`는 `pthread_t`, `pthread_equal()`은 같으면 **비0**·다르면 **`0`**, `pthread_exit()`/`pthread_testcancel()`은 `void`.
4. **컴파일**: `-lpthread`를 링크하거나, 전처리 매크로와 링크를 함께 처리하는 `gcc -pthread` 옵션을 사용한다.

| 함수 | 시그니처 | 핵심 동작 및 주의점 |
|---|---|---|
| **식별** | `pthread_t pthread_self(void);`<br>`int pthread_equal(pthread_t t1, pthread_t t2);` | `pthread_t`는 OS에 따라 구조체일 수 있으므로 `==` 대신 `pthread_equal()` 사용 |
| **생성** | `int pthread_create(pthread_t *tid, const pthread_attr_t *attr, void *(*start)(void *), void *arg);` | 생성 즉시 Runnable. **`0` 반환이 새 스레드가 이미 시작되어 `*arg`를 읽었다는 보장은 아님** |
| **분리** | `int pthread_detach(pthread_t tid);` | 종료 즉시 OS가 자원 자동 회수. **종료 상태를 보고하지 않으며 `join` 불가** |
| **합류** | `int pthread_join(pthread_t tid, void **value_ptr);` | 비분리(nondetached) 스레드는 `join`되거나 **프로세스 전체가 종료될 때까지** 자원 유지. **`pthread_join(pthread_self(), NULL)`은 자기 데드락** |
| **종료** | `void pthread_exit(void *value_ptr);` | **호출 스레드만** 종료 (`exit()`은 프로세스 전체 종료). `start_routine`의 `return val`과 동치 |

### `monitorfd` 생성·합류 패턴 (`pthread_self()` 센티널)

여러 스레드를 루프로 생성하다 일부가 실패했을 때, 실패한 슬롯에 `pthread_self()`를 기록해 두면 `join` 루프에서 실패 슬롯을 안전하게 건너뛸 수 있다.

```c
pthread_t *tid = (pthread_t *)calloc(numfds, sizeof(pthread_t));
if (tid == NULL) { perror("calloc"); return; }

for (int i = 0; i < numfds; i++) {
    int err = pthread_create(tid + i, NULL, processfd, fd + i);
    if (err != 0) {
        fprintf(stderr, "Failed to create thread %d: %s\n", i, strerror(err));
        tid[i] = pthread_self();   /* 실패 슬롯 센티널 기록 */
    }
}

for (int i = 0; i < numfds; i++) {
    if (pthread_equal(pthread_self(), tid[i]))
        continue;                  /* 실패 슬롯 건너뛰어 자기 데드락 방지 */
    int err = pthread_join(tid[i], NULL);
    if (err != 0)
        fprintf(stderr, "Failed to join thread %d: %s\n", i, strerror(err));
}
free(tid);
```

---

## 3. 스레드 취소 (Thread Cancellation)

한 스레드가 다른 스레드에 종료를 요청할 때는 비블로킹 함수 `pthread_cancel()`을 사용한다. 다만 대상 스레드가 뮤텍스·메모리·열린 FD를 쥔 채 갑자기 중단되면 자원 누수나 데드락이 생길 수 있어, **취소 상태(State)**와 **취소 시점(Type)** 두 속성으로 제어한다.

```c
#include <pthread.h>

int  pthread_cancel(pthread_t thread);                    /* 비블로킹 취소 요청 전송 */
int  pthread_setcancelstate(int state, int *oldstate);    /* ENABLE(기본) / DISABLE */
int  pthread_setcanceltype(int type, int *oldtype);       /* DEFERRED(기본) / ASYNCHRONOUS */
void pthread_testcancel(void);                            /* 명시적 취소 지점(Cancellation Point) 삽입 */
```

- **`PTHREAD_CANCEL_ENABLE` vs `PTHREAD_CANCEL_DISABLE`**: `DISABLE` 상태에서는 취소 요청이 버려지지 않고 **보류(Pending)**되었다가 다시 활성화되면 적용된다.
- **`PTHREAD_CANCEL_DEFERRED` (POSIX 기본) vs `PTHREAD_CANCEL_ASYNCHRONOUS`**:
  - `DEFERRED`: I/O 대기나 `pthread_testcancel()` 같은 지정된 **취소 지점(Cancellation Point)**에서만 취소된다.
  - `ASYNCHRONOUS`: 취소 요청을 받는 즉시 **어느 명령어 지점에서든** 취소될 수 있어 자원 정리가 어렵다.

---

## 4. 인자 전달과 반환값 회수 패턴, 그리고 `badparameters.c`

스레드 진입 함수는 `void *` 인자 하나를 받아 `void *`를 반환한다. 파일 복사 바이트 수를 돌려받는 네 가지 방식을 비교해 보았다.

| 반환 방식 | 결과 | 이유 |
|---|---|---|
| **1. 지역 변수 주소 (`return &bytes;`)** | **오류** | 스레드 종료 시 스택 회수 → Dangling Pointer |
| **2. `static int bytes;` 주소 반환** | **단일 스레드 한정** | 다중 스레드가 같은 정적 변수를 동시에 덮어씀 |
| **3. 스레드 내 `malloc` (`copyfilemalloc.c`)** | 동작하나 비효율 | `int` 하나에 힙 할당 + 호출자가 `free()`를 책임져 소유권 분리 |
| **4. 호출자 제공 버퍼 (`callcopypass` / `copyfilepass`)** | **권장 패턴** | 호출자가 스레드별 입력+출력 배열/구조체 제공 → `malloc`/`free` 없이 안전 |

```c
/* copyfilemalloc.c: 스레드 내 malloc — 호출자가 free()해야 함 */
void *copyfilemalloc(void *arg) {
    int *infd = (int *)arg;
    int *bytesp = (int *)malloc(sizeof(int));
    if (bytesp == NULL) return NULL;
    *bytesp = copyfile(infd[0], infd[1]);
    return bytesp;
}

/* callcopypass.c / copyfilepass.c: 호출자 제공 targs[3] 패턴 */
void *copyfilepass(void *arg) {
    int *argint = (int *)arg;
    argint[2] = copyfile(argint[0], argint[1]);   /* 입력: [0],[1] / 결과: [2] */
    return argint + 2;
}
/* 호출자:
 * int targs[3] = { fromfd, tofd, 0 }, *bytesptr;
 * pthread_create(&tid, NULL, copyfilepass, targs);
 * pthread_join(tid, (void **)&bytesptr);  // *bytesptr 또는 targs[2]로 회수 (free 불필요)
 */
```

### 4.1 루프 변수 공유 레이스 조건 (`badparameters.c`)

```c
/* 잘못된 코드 (badparameters.c): 모든 스레드가 메인 루프의 같은 &i를 공유 */
static void *printarg(void *arg) {
    fprintf(stderr, "Thread received %d\n", *(int *)arg);
    return NULL;
}

for (int i = 0; i < NUMTHREADS; i++) {
    if ((error = pthread_create(tid + i, NULL, printarg, (void *)&i))) {
        fprintf(stderr, "Failed to create thread: %s\n", strerror(error));
        tid[i] = pthread_self();
    }
}
```

`pthread_create()`가 반환될 때 새 스레드가 아직 `*arg`를 읽지 않았을 수 있으므로, 실행할 때마다 값이 누락·중복되거나 루프 종료값인 **`10`**이 찍히는 비결정적 오류가 난다.

스레드가 인자를 다 읽었음이 확실해지기 전에는 그 인자 변수를 재사용하거나 수정해서는 안 된다. 루프에 `sleep(1)`을 끼워 넣는 임시 방편은 부하가 커지면 여전히 깨지므로, 아래처럼 스레드마다 독립된 배열 원소나 구조체를 넘기는 것이 정석이다.

```c
int args[NUMTHREADS];
for (int i = 0; i < NUMTHREADS; i++) {
    args[i] = i;
    pthread_create(&tid[i], NULL, printarg, &args[i]);   /* 스레드별 독립 주소 */
}
```

---

## 5. Thread Safety vs Async-Signal Safety와 멀티스레드 시그널

- **Thread-safe 함수**: 여러 스레드가 동시에 호출해도 간섭이 생기지 않는 함수다. POSIX는 정적 버퍼를 쓰는 일부 예외(`strtok`, `ctime`, `localtime`, `strerror` 등 — `_r` 변형 사용)를 제외한 모든 표준 함수의 스레드 안전성을 요구한다.
- **Async-signal-safe가 더 엄격하다**: 뮤텍스로 보호되어 스레드 안전한 함수라도, 같은 스레드가 락을 잡은 채 시그널 핸들러로 재진입하면 **자기 데드락**에 빠진다.
- **멀티스레드 시그널**: 특정 스레드에 시그널을 보낼 때는 `pthread_kill(tid, sig)`, 스레드별 마스크 변경은 `sigprocmask()`가 아닌 **`pthread_sigmask()`**를 사용한다.

---

### 관련 문서
- 이전: [시간 표현, 고해상도 클럭과 POSIX 타이머](../07-signals-and-timers/times-clocks-and-timers.md)
- 다음: [뮤텍스, 조건 변수와 스레드 동기화](./mutexes-and-condition-variables.md)
- `Program`/`Process`/`Thread` 기초 개념: [Program, Process와 Thread](../03-processes-and-control/programs-processes-and-threads.md)

[← 이전: 시간과 타이머](../07-signals-and-timers/times-clocks-and-timers.md) · [US6B 목차](../README.md) · [다음: 뮤텍스와 조건 변수 →](./mutexes-and-condition-variables.md)
